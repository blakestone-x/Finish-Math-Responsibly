"""Drive the shipped form handlers through downloads, receipt recording and offline replay.

Only the DOM, snapshot requests and GitHub response are test doubles. The JS
runs unchanged, with no network access or writes to any ledger.
"""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import unittest
from unittest.mock import patch

from tools import review


ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
PROBLEM = "fixture:counterexample"
STATEMENT = "For all integers n ≥ 1, n² > n.\r\n".encode()
ARTIFACT = "At n = 1, n² = n, contradicting strict inequality.\n".encode()

# This small DOM double exposes the controls declared by submit.html and
# registers dynamic controls when the form creates them. Capture the blobs
# delivered to the download anchors, rather than calling the encoder directly.
RUNNER = r"""
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createHash, webcrypto} = require('node:crypto');
const {gzipSync} = require('node:zlib');
const {runInNewContext} = require('node:vm');
const data = JSON.parse(readFileSync(0, 'utf8'));
const fields = new Map(), blobs = new Map(), downloads = new Map();
const field = id => fields.get(id);
class Element {
  constructor() {
    this.value = this.textContent = '';
    this.dataset = {};
    this.isConnected = true;
    this.classList = {add(){}, remove(){}, toggle(){}};
  }
  set id(value) { this.key = value; fields.set(value, this); }
  get id() { return this.key; }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  addEventListener(key, fn) { this[key] = fn; }
  querySelectorAll() { return [...fields.values()].filter(el => el['aria-invalid']); }
  remove() { fields.delete(this.id); }
  matches() { return false; }
  closest() { return null; }
  append() {} after() {} focus() {} replaceChildren() {}
  click() { downloads.set(this.download, blobs.get(this.href)); }
}
const html = readFileSync('dist/submit.html', 'utf8');
for (const [,id] of html.matchAll(/\bid="([^"]+)"/g)) new Element().id = id;
field('type').value = 'submit';
const document = {body:new Element(), documentElement:new Element(), getElementById:field,
  createElement:()=>new Element(), querySelector:()=>new Element()};
class LocalURL extends URL {
  static createObjectURL(blob) { const id = 'blob:' + blobs.size; blobs.set(id, blob); return id; }
  static revokeObjectURL(id) { blobs.delete(id); }
}
const revision = 'a'.repeat(40);
const catalog = gzipSync(JSON.stringify({
  meta:{schema:2,revision}, columns:['id','title','source'], rows:[[data.problem,'Fixture','Offline test']]
}));
const assets = new Map([
  ['catalog.json.gz', catalog],
  ['manifest.json', JSON.stringify({revision,total:1,sha256:createHash('sha256').update(catalog).digest('hex')})],
  ['reviews.json', JSON.stringify({claims:[],verified:[]})]
]);
const requests = [];
const remote = 'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/main/dist/';
const context = {
  document, location:{search:'?problem=' + encodeURIComponent(data.problem)}, crypto:webcrypto,
  Blob, Response, URL:LocalURL, URLSearchParams, TextEncoder, AbortSignal, DecompressionStream,
  matchMedia:()=>({matches:false}), setTimeout:fn=>fn(),
  fetch:async path=>{
    // Exercise the offline fallback. Nothing is delegated to the host fetch.
    if ([remote + 'manifest.json', remote + 'reviews.json'].includes(path)) {
      return new Response(null, {status:503});
    }
    requests.push(path);
    assert(assets.has(path));
    return new Response(assets.get(path));
  }
};
async function waitFor(fn, errorID) {
  const end = Date.now() + 5000;
  while (!fn()) {
    if (Date.now() > end) throw Error(field(errorID).textContent || 'Form did not become ready');
    await new Promise(resolve => setImmediate(resolve));
  }
}
function enter(values) {
  for (const [key, value] of Object.entries(values)) {
    const target = field(key);
    target.value = value;
    target.oninput?.();
    field('editor').input({target});
    if (key === 'type') target.onchange();
  }
}
async function selectFile(id, bytes) {
  field(id).files = [new Blob([Uint8Array.from(bytes)])];
  await field(id).onchange();
}
async function generate() {
  field('fixed').checked = field('human').checked = field('independent').checked = true;
  await field('editor').onsubmit({preventDefault(){}});
}
async function exportReceipt() {
  await generate();
  assert.equal(field('result').hidden, false, field('error').textContent);
  downloads.clear();
  field('saveEvent').onclick();
  field('saveComment').onclick();
  const event = await downloads.get('event.json').text();
  const comment = await downloads.get('receipt.md').text();
  assert.equal(comment, field('preview').textContent);
  return {event, comment, issue:field('post').href};
}
(async () => {
  runInNewContext(readFileSync('dist/submit.js','utf8'), context);
  await waitFor(() => field('build').disabled === false, 'snapshot');
  assert.equal(field('problem').value, data.problem);
  enter({actor:'FixtureAuthor', kind:'disproof', title:'Counterexample at n = 1',
    statement:'https://fixture.invalid/v1/statement', artifact:'https://fixture.invalid/v1/argument',
    participants:'FixtureAuthor, Helper', conflicts:'LabMate', ai:'Synthetic test only',
    credits:'FixtureAuthor — counterexample. Helper — exposition.', id:'900000009'});
  await selectFile('statement-file', data.statement);
  await selectFile('artifact-file', data.artifact);
  const first = await exportReceipt();
  enter({type:'statement', actor:'FixtureReader', rawReceipt:first.comment,
    evidence:'https://fixture.invalid/v1/review', notes:'Synthetic domain check',
    novelty:'known', prior_work:'Elementary example, no novelty claimed.'});
  assert.equal(field('preview').textContent, '');
  field('loadReceipt').onclick();
  await waitFor(() => field('binding').hidden === false, 'importError');
  await selectFile('review-statement', data.statement);
  const statement = await exportReceipt();
  enter({type:'proof', actor:'FixtureChecker', method:'manuscript',
    evidence:'https://fixture.invalid/v1/check', notes:'Synthetic equality check'});
  await selectFile('review-artifact', [...data.artifact, 0]);
  await generate();
  assert.equal(field('result').hidden, true);
  assert.match(field('error').textContent, /mismatch/i);
  await selectFile('review-artifact', data.artifact);
  const proof = await exportReceipt();
  assert.deepEqual(requests.sort(), [...assets.keys()].sort());
  process.stdout.write(JSON.stringify([first, statement, proof]));
})().catch(err=>{ console.error(err); process.exitCode=1; });
"""


@unittest.skipUnless(NODE, "Node.js 18+ required to exercise the shipped form")
class SubmissionRoundTrip(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        data = dict(problem=PROBLEM, statement=list(STATEMENT), artifact=list(ARTIFACT))
        run = subprocess.run([NODE, "-e", RUNNER], input=json.dumps(data), cwd=ROOT,
                             capture_output=True, encoding="utf-8", timeout=20)
        if run.returncode:
            raise AssertionError(run.stderr)
        cls.exports = json.loads(run.stdout)

    def record(self, draft, number):
        event = review.parse(draft["event"])
        url = draft["issue"] + f"#issuecomment-{number}"
        stamp = f"2020-01-01T00:00:0{number}Z"
        comment = dict(html_url=url, body=draft["comment"], created_at=stamp, updated_at=stamp,
                       user=dict(type="User", login=event["actor"], id=number))
        with patch.object(review, "fetch_comment", return_value=comment):
            return review.record(url)

    def test_export_record_and_replay(self):
        recorded = []
        for i, draft in enumerate(self.exports, 1):
            event = review.parse(draft["event"])
            self.assertEqual(draft["comment"], review.receipt(event))
            self.assertEqual(event["statement_sha256"], hashlib.sha256(STATEMENT).hexdigest())
            self.assertEqual(event["artifact_sha256"], hashlib.sha256(ARTIFACT).hexdigest())
            recorded.append(self.record(draft, i))
            self.assertEqual(review.payload(recorded[-1]), event)
            summary = review.replay(recorded, {PROBLEM}, online=False)
            claim, = summary["claims"]
            self.assertEqual(claim["status"], ["submitted", "in_review", "reviewed"][i-1])
            self.assertEqual(summary["verified"], [])
        self.assertEqual(claim["kind"], "disproof")
        self.assertEqual(claim["participants"], ["FixtureAuthor", "Helper"])
        self.assertEqual(claim["approvals"], {"statement": "fixturereader", "proof": "fixturechecker"})
        for event in recorded[1:]:
            self.assertEqual(event["submission"], review.digest(recorded[0]))

    def test_altered_download_is_not_recordable(self):
        original = self.exports[0]
        changed = original["comment"].replace("Counterexample at n = 1", "Counterexample at n = 2")
        self.assertNotEqual(changed, original["comment"])
        with self.assertRaisesRegex(ValueError, "comment differs"):
            self.record(dict(original, comment=changed), 1)
