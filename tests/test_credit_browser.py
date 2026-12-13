"""Compare shipped browser replay with Python's offline attribution register."""
import json
from pathlib import Path
import shutil
import subprocess
import unittest

from tools import credit

if __package__:
    from .test_credit import IDS, contested, decision, entry, event, vote
else:
    from test_credit import IDS, contested, decision, entry, event, vote


ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
RUNNER = """
const assert = require('node:assert/strict');
global.window = {};
require('./dist/continuity.js');
const {ids, cases} = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const results = cases.map(credit => {
  const original = structuredClone(credit);
  let comments;
  try { comments = window.FmrContinuity.creditComments(credit, new Set(ids)); }
  catch (error) {
    assert.match(error.message, /^Invalid activity snapshot:/);
    return {error: error.message};
  }
  finally { assert.deepEqual(credit, original); }
  assert.ok(comments instanceof Set);
  return [...comments].sort();
});
process.stdout.write(JSON.stringify(results));
"""


@unittest.skipUnless(NODE, "Node.js 18+ required for browser replay")
class BrowserCreditTests(unittest.TestCase):
    def compare(self, cases, *, valid=False, ids=IDS):
        data = dict(ids=sorted(ids), cases=list(cases.values()))
        run = subprocess.run([NODE, "-e", RUNNER], cwd=ROOT, input=json.dumps(data),
                             capture_output=True, encoding="utf-8", timeout=20)
        self.assertEqual(run.returncode, 0, run.stderr)
        for (name, register), result in zip(cases.items(), json.loads(run.stdout), strict=True):
            with self.subTest(case=name):
                if valid:
                    credit.check(register, ids)
                    comments = sorted(credit.review.RECEIPT.fullmatch(v["url"])[2]
                                      for e in register["events"] for v in e.get("approvals", []))
                    self.assertEqual(result, comments)
                else:
                    with self.assertRaises(ValueError):
                        credit.check(register, ids)
                    self.assertIn("error", result)

    def test_each_prefix_including_appeal_and_restoration(self):
        digest = "a" * 64
        ids = IDS | {"__proto__"}
        events = [
            event("constructor", artifact_sha256=digest, evidence=vote(99)["url"], date="2000-02-29",
                  contributions=[entry("__proto__"), entry("UnKnOwN"), entry("toString")]),
            event("second", problem="__proto__", date="unknown",
                  contributions=[entry("__proto__", role=r) for r in sorted(credit.ROLES)]),
            event("rename", "correct", "constructor", artifact_sha256=digest,
                  contributions=[entry("李 · 𝕂"), entry("constructor")], date="2020-02"),
            event("question", "dispute", "rename"),
            event("remove", "withdraw", "question", approvals=[vote(1), vote(2), vote(3)]),
            event("appeal", "dispute", "remove"),
            event("affirm", "uphold", "appeal", approvals=[vote(4, 8), vote(5, 8)]),
            event("restore", "correct", "affirm", artifact_sha256=digest, approvals=[vote(6), vote(7)]),
            event("other", "dispute", "second", problem="__proto__"),
            event("resolve", "correct", "other", problem="__proto__",
                  approvals=[dict(vote(8), actor_id=1), vote(9)]),
        ]
        cases = {i: credit.rebuild(events[:i], ids) for i in range(len(events) + 1)}
        limits = event(note="𝕂" * 8000, date="0001", evidence="https://[::1]:65535/?q=@source:")
        cases["limits"] = credit.rebuild([limits], ids)
        self.compare(cases, valid=True, ids=ids)
        published = credit.review.parse((ROOT / "dist/credit.json").read_bytes())
        self.compare({"published": published}, valid=True, ids=set(published["byProblem"]))

    def test_indexes_must_include_historical_names_and_exact_order_and_types(self):
        data = credit.rebuild([event(), event("rename", "correct", "example", contributions=[entry("New")]),
                               event("second", contributions=[entry("New")])], IDS)
        cases = {
            "schema": dict(data, schema=True), "extra": dict(data, hidden=True),
            "lost name": dict(data, byContributor={"New": ["example", "second"]}),
            "added name": dict(data, byContributor={**data["byContributor"], "__proto__": ["example"]}),
            "order": dict(data, byProblem={"example:x": ["second", "example"]}),
            "duplicate": dict(data, byContributor={**data["byContributor"], "New": ["example", "example"]}),
        }
        for key, value in (("current", True), ("current", 0), ("history", [0, 0]), ("status", "disputed")):
            record = dict(data["records"]["example"], **{key: value})
            cases[key, str(value)] = dict(data, records=dict(data["records"], example=record))
        self.compare(cases)

    def test_invalid_events_even_when_indexes_still_match(self):
        data = credit.rebuild([*contested(), decision()], IDS)
        first, dispute, last = data["events"]
        changes = [
            dict(date="2019-02-29"), dict(date="2020-03"), dict(recorded="2999-01-01"),
            dict(basis="rumor"), dict(extra=True), dict(note="a\u200bb"), dict(note="𝕂" * 8001),
            dict(evidence="HTTPS://fixture.invalid"), dict(evidence="https://user@fixture.invalid"),
            dict(evidence="https://fixture.invalid:0"), dict(evidence="https://fixture.invalid:/"),
            dict(contributions=[entry(role="winner")]), dict(contributions=[entry(source=" ")]),
            dict(contributions=[entry(), dict(reversed(entry().items()))]),
            dict(approvals=[vote(5), vote(6)]), dict(artifact_sha256="a" * 64),
        ]
        cases = {i: dict(data, events=[dict(first, **change), dispute, last])
                 for i, change in enumerate(changes)}
        cases["unknown problem"] = credit.rebuild([event(problem="outside")], {"outside"})
        cases["withdrawal without dispute"] = dict(
            data, events=[first, event("close", "withdraw", "example")],
            records={"example": dict(status="withdrawn", current=None, history=[0, 1])})
        for change in (dict(id="challenge"), dict(previous="example"), dict(problem="example:y"),
                       dict(recorded="2019-01-01"), dict(artifact_sha256="bad")):
            cases[str(change)] = dict(data, events=[first, dispute, dict(last, **change)])
        self.compare(cases)

    def test_decisions_require_fresh_accounts_and_unique_comment_ids(self):
        history = [*contested(), decision("withdraw"), event("appeal", "dispute", "decision"),
                   event("affirm", "uphold", "appeal", approvals=[vote(3), vote(4)])]
        restore = event("restore", "correct", "affirm")
        data = credit.rebuild([*history, dict(restore, approvals=[vote(5), vote(6)])], IDS)
        cases = {"missing approvals after appeal": dict(data, events=[*history, restore])}
        for change in (dict(actor_id=1), dict(actor_id=5), dict(actor_id=True), dict(actor_id=2**53),
                       dict(url=vote(5)["url"]), dict(url=vote(6, 8)["url"]), dict(url="https://invalid"),
                       dict(reasons=""), dict(reasons="untrimmed "), dict(extra=True)):
            votes = [vote(5), dict(vote(6), **change)]
            cases[str(change)] = dict(data, events=[*history, dict(restore, approvals=votes)])
        for votes in ([vote(5)], [vote(5, 8), dict(vote(1, 8), actor_id=6)]):
            cases[str(votes)] = dict(data, events=[*history, dict(restore, approvals=votes)])
        self.compare(cases)
