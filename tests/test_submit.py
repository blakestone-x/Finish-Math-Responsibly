"""Cross-language checks on synthetic local drafts. Never fetch or record a comment."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import unittest

from tools import review


ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
SCRIPT = """
const {webcrypto} = require('node:crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const fmr = require('./dist/submit.js');
const data = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
async function tryEach(rows, fn) {
  return Promise.all(rows.map(async row => {
    try { await fn(row); return true; } catch (err) { return false; }
  }));
}
(async () => {
  const result = await (async () => { %s })();
  process.stdout.write(JSON.stringify(result));
})().catch(error => { console.error(error); process.exitCode = 1; });
"""


def browser(code, data):
    result = subprocess.run([NODE, "-e", SCRIPT % code], cwd=ROOT, input=json.dumps(data),
                            capture_output=True, text=True, timeout=30)
    if result.returncode:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


def submission(**overrides):
    event = dict(type="submit", id="FMR-73", actor="Author", round=1, problem="fixture",
                 kind="proof", title='∀ n ≥ 1, "α" \\ β ↦ 𝕂', participants=["Author", "Helper"],
                 credits="E\u0301va — original question. 王 — formalization.", conflicts=["Colleague"],
                 ai="none", artifact="https://example.org/archive/v1/proof.pdf",
                 statement="https://example.org/archive/v1/target.txt",
                 artifact_sha256="a" * 64, statement_sha256="b" * 64)
    return {**event, **overrides}


def follow(kind, actor="Reviewer", **overrides):
    first = submission()
    event = {k: first[k] for k in ("id", "round", "ai", "artifact_sha256", "statement_sha256")}
    event.update(type=kind, actor=actor, submission=review.digest(first),
                 notes="Offline test only", evidence="https://example.org/report/1")
    if kind in ("statement", "proof"):
        event.update(independent=True, human=True)
    if kind == "statement":
        event.update(novelty="uncertain", prior_work="Synthetic dated search")
    if kind == "proof":
        event.update(method="manuscript")
    return {**event, **overrides}


@unittest.skipUnless(NODE, "Install Node.js 18+ to run client interoperability checks")
class BrowserReceipts(unittest.TestCase):
    def test_byte_exact_github_comments(self):
        cases = [submission(kind=k) for k in ("proof", "disproof", "formalization", "partial")]
        cases += [follow(k) for k in ("statement", "proof", "challenge", "reopen", "withdraw", "retract")]
        cases += [follow("proof", method="formal"), follow("proof", method="computational"),
                  follow("proof", round=2), follow("statement", novelty="new"),
                  follow("statement", novelty="known")]
        outputs = browser("return Promise.all(data.map(fmr.encode));", cases)
        for event, output in zip(cases, outputs, strict=True):
            with self.subTest(event=event["type"], method=event.get("method")):
                review.validate(event)
                self.assertEqual(output["json"], review.encode(event))
                self.assertEqual(output["digest"], review.digest(event))
                self.assertEqual(output["comment"], review.receipt(event))
                self.assertEqual(len(output["comment"].splitlines()), 5)

    def test_reject_bad_payloads(self):
        cases = [submission(actor="@Author"), submission(actor="é"),
                 submission(id="FMR-0"), submission(round=True), submission(round=2),
                 submission(participants=["Helper"]), submission(participants=["Author", "AUTHOR"]),
                 submission(conflicts=["bad--name"]), submission(actor_id=1), submission(kind="verified"),
                 submission(title="line\nbreak"), submission(title="Invisible\u200bcharacter"),
                 submission(credits=" "), submission(ai="𝕂" * 8001), submission(statement_sha256="A" * 64),
                 submission(artifact="https://user@host/file"), submission(artifact="https://host:/file"),
                 submission(statement="https://host:65536/v1/t"), submission(statement="http://example.org"),
                 follow("proof", human=1), follow("statement", independent=False),
                 follow("statement", novelty="unknown"), follow("challenge", submission="abc"),
                 follow("proof", method="AI"), follow("challenge", round=0),
                 follow("challenge", evidence="javascript:alert(1)"), follow("reopen", status="verified")]
        for event in cases:
            with self.assertRaises(ValueError):
                review.validate(event)
        self.assertEqual(browser("return tryEach(data, fmr.encode);", cases), [False] * len(cases))

    def test_received_comment_requires_original_body_and_digest(self):
        source = review.receipt(submission())
        cases = [source, source.replace("\n", "\r\n") + "\r\n", source.replace("Author", "Someone"),
                 source.replace('{"actor"', '{"actor":"Author","actor"'), source + "\nextra text",
                 source.replace("FMR v1", "FMR v2"), review.receipt(follow("proof"))]
        accepted = browser("return tryEach(data, fmr.readSubmission);", cases)
        self.assertEqual(accepted, [True, True, False, False, False, False, False])
        imported = browser("return fmr.readSubmission(data);", source)
        self.assertEqual(imported["submission"], review.digest(submission()))
        self.assertEqual(imported["approvals"], {})
        self.assertEqual(imported["round"], 1)

    def test_inspect_comments_without_assuming_publication(self):
        events = [submission()] + [follow(k) for k in review.FIELDS if k != "submit"]
        inspected = browser("return Promise.all(data.map(fmr.readComment));",
                            [review.receipt(event) for event in events])
        self.assertEqual(inspected, [dict(event=event, digest=review.digest(event)) for event in events])

    def test_context_matches_ledger_transitions(self):
        claim = dict(submission(), status="submitted", approvals={}, author="Author",
                     submission=review.digest(submission()), updated="2000-01-01T00:00:00Z", events=[])
        pending = dict(claim, status="in_review", approvals={"statement": "reviewer"}, novelty="new")
        accepted = dict(pending, status="verified", approvals={"statement": "reviewer", "proof": "checker"})
        disputed = dict(accepted, status="challenged")
        reopened = dict(claim, round=2)
        terminal = dict(claim, status="withdrawn")
        pairs = [
            (claim, follow("statement")), (claim, follow("statement", "author")),
            (claim, follow("statement", "Helper")), (claim, follow("proof", "COLLEAGUE")),
            (claim, follow("proof", submission="c" * 64)), (claim, follow("proof", artifact_sha256="d" * 64)),
            (pending, follow("statement", "Checker")), (pending, follow("proof", "Reviewer")),
            (pending, follow("proof", "Checker")), (pending, follow("withdraw", "Author")),
            (accepted, follow("challenge")), (accepted, follow("retract", "Checker")),
            (accepted, follow("withdraw", "Author")), (accepted, follow("retract", "Other")),
            (disputed, follow("reopen", "Author")), (disputed, follow("reopen", "Other")),
            (disputed, follow("statement", "New")), (disputed, follow("retract", "Author")),
            (reopened, follow("proof", "Checker")), (reopened, follow("proof", "Checker", round=2)),
            (terminal, follow("challenge")), (terminal, follow("reopen", "Author"))
        ]
        actual = browser("return tryEach(data, ([c, e]) => fmr.checkContext(e, c));", pairs)
        for (context, event), result in zip(pairs, actual, strict=True):
            with self.subTest(state=context["status"], actor=event["actor"], kind=event["type"]):
                try:
                    review.transition(json.loads(json.dumps(context)), dict(event, at="2001-01-01T00:00:00Z"))
                except ValueError:
                    self.assertFalse(result)
                else:
                    self.assertTrue(result)

    def test_binary_hash_and_stable_links(self):
        raw = bytes(range(256)) + b"\r\n\x00"
        digest = browser("return fmr.sha256(Uint8Array.from(data));", list(raw))
        self.assertEqual(digest, hashlib.sha256(raw).hexdigest())
        sha = "f" * 40
        valid = [f"https://github.com/a/b/blob/{sha}/target.lean#L10",
                 f"https://raw.githubusercontent.com/a/b/{sha}/file",
                 f"https://github.com/a/b/archive/{sha}.tar.gz",
                 f"https://gist.githubusercontent.com/a/b/raw/{sha}/file",
                 "https://arxiv.org/pdf/2024.00001v2.pdf", "https://example.org/archive/1"]
        invalid = ["https://github.com/a/b/blob/main/file", "https://github.com/a/b/releases/latest",
                   "https://github.com/a/b/archive/refs/heads/main.zip",
                   "https://gist.githubusercontent.com/a/b/raw/file",
                   "https://raw.githubusercontent.com/a/b/stable/file", "https://arxiv.org/abs/2024.00001"]
        outcomes = browser("return tryEach(data, url => fmr.fixedVersion(url, 'artifact'));", valid + invalid)
        self.assertEqual(outcomes, [True] * len(valid) + [False] * len(invalid))

    def test_record_command_rejects_wrong_claim_and_shell_text(self):
        url = f"https://github.com/{review.REPO}/issues/73#issuecomment-1"
        cases = [url, url.replace("/73", "/72"), url + "'; exit 2", url + "\nmore",
                 url.replace("github.com", "github.com.example.org")]
        self.assertEqual(browser("return tryEach(data, u => fmr.recordCommand(u, 'FMR-73'));", cases),
                         [True, False, False, False, False])
        command = browser("return fmr.recordCommand(data, 'FMR-73');", url)
        self.assertIn(f"--record '{url}' >> ledger/events.jsonl", command)

    def test_credit_file_is_bound_to_artifact(self):
        schema = json.loads((ROOT / "schemas/credit.json").read_text())
        roles = schema["properties"]["contributions"]["items"]["properties"]["role"]["enum"]
        self.assertEqual(set(browser("return fmr.roles;", None)), set(roles))
        rows = [dict(name="P", role=role, contribution="Illustrative example", source="Citation") for role in roles]
        companion = browser("return fmr.credit('fixture', 'a'.repeat(64), data);", rows)
        self.assertEqual(companion, dict(version=1, problem="fixture", artifact_sha256="a" * 64,
                                         contributions=rows))
        repeated = browser("return tryEach(data, rows => fmr.credit('fixture', 'a'.repeat(64), rows));",
                           [[rows[0], rows[0]], [], [dict(rows[0], role="unsupported")]])
        self.assertEqual(repeated, [False, False, False])
        if (ROOT / "tools/credit.py").exists():
            from tools import credit
            credit.check_contributions(companion["contributions"])
