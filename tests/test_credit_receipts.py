"""Offline credit and review receipt checks with only the trusted script pair."""
import gzip
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from tools import credit, review

if __package__:
    from .test_credit import IDS, contested, decision, event, vote
    from .test_review import accepted, follow, submit
else:
    from test_credit import IDS, contested, decision, event, vote
    from test_review import accepted, follow, submit


def write_inputs(work, ledger, events):
    catalog = dict(columns=["title", "id"], rows=[["One", "test"], ["Two", "example:x"]])
    (work / "catalog.json.gz").write_bytes(gzip.compress(review.encode(catalog).encode()))
    (work / "events.jsonl").write_text("".join(review.encode(e) + "\n" for e in ledger))
    registry = work / "credit.json"
    registry.write_text(review.encode(credit.rebuild(events, IDS)))
    return registry


class CreditReceiptTests(unittest.TestCase):
    def check_pair(self, ledger, events, *, base=None, append=None, error=None):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            (work / "tools").mkdir()
            for script in ("review.py", "credit.py"):
                shutil.copyfile(Path(review.__file__).with_name(script), work / "tools" / script)
            registry = write_inputs(work, ledger, events)
            original = registry.read_bytes()
            cmd = [sys.executable, "-I", "tools/credit.py", "--review-ledger", "events.jsonl",
                   "--registry", "credit.json", "--catalog", "catalog.json.gz"]
            if base is not None:
                (work / "earlier.json").write_text(review.encode(credit.rebuild(base, IDS)))
                cmd += ["--base", "earlier.json"]
            if append is not None:
                (work / "new.json").write_text(review.encode(append))
                cmd += ["--append", "new.json"]
            result = subprocess.run(cmd, cwd=work, capture_output=True, text=True)
            if error is None:
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("Offline structure check only", result.stdout)
            else:
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)
                self.assertEqual(registry.read_bytes(), original)

    def test_distinct_comments_on_same_issue_are_allowed(self):
        proposal = dict(decision(), approvals=[vote(100, issue=1), vote(101, issue=1)])
        self.check_pair(accepted(submit()), [*contested(), proposal])

    def test_ordinary_evidence_can_cite_a_review_receipt(self):
        ledger = accepted(submit())
        self.check_pair(ledger, [event(evidence=ledger[-1]["url"])])

    @patch.object(credit, "write", wraps=credit.write)
    @patch.object(review, "fetch_comment")
    def test_append_rejects_new_decision_reusing_submission_before_write(self, fetch, write):
        history = contested()
        proposal = decision(numbers=(9, 10))
        first = proposal["approvals"][0]
        stamp = "2020-02-02T00:00:00Z"
        fetch.return_value = dict(html_url=first["url"], created_at=stamp, updated_at=stamp,
                                  user=dict(type="User", id=first["actor_id"]),
                                  body=credit.heading(proposal, history) + first["reasons"])
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            registry = write_inputs(work, [submit()], history)
            original = registry.read_bytes()
            source = work / "decision.json"
            source.write_text(review.encode(proposal))
            cmd = ["credit.py", "--online", "--append", str(source), "--registry", str(registry),
                   "--catalog", str(work / "catalog.json.gz"),
                   "--review-ledger", str(work / "events.jsonl")]
            with patch.object(sys, "argv", cmd), self.assertRaisesRegex(
                    ValueError, "credit event 3: invalid or reused approval link"):
                credit.main()
            fetch.assert_called_once_with("9")
            write.assert_not_called()
            self.assertEqual(registry.read_bytes(), original)

    def test_new_credit_decision_cannot_reuse_review_comments(self):
        ledger = accepted(submit())
        for receipt in ledger[1:]:
            with self.subTest(role=receipt["type"]):
                reused = dict(vote(1), url=receipt["url"])
                proposal = dict(decision(), approvals=[reused, vote(2, issue=1)])
                self.check_pair(ledger, [*contested(), proposal], base=contested(),
                                error="credit event 3: invalid or reused approval link")

    def test_submission_receipt_cannot_be_reused_in_an_earlier_decision(self):
        first = submit()
        proposal = dict(decision(), approvals=[vote(1, issue=1), dict(vote(2), url=first["url"])])
        events = [*contested(), proposal, event("appeal", "dispute", "decision"),
                  event("resolution", "withdraw", "appeal", approvals=[vote(3), vote(4)])]
        self.check_pair([], events)
        self.check_pair([first], events, base=events, append=event("new"),
                        error="credit event 3: invalid or reused approval link")

    def test_late_challenge_conflicts_with_third_vote_even_on_another_issue(self):
        second = submit(2)
        ledger = accepted(submit()) + accepted(second)
        challenge = follow(second, "challenge", 3, "Reader")
        number = int(challenge["url"].split("#issuecomment-")[1])
        events = [*contested(), decision(), event("appeal", "dispute", "decision"),
                  event("resolution", "uphold", "appeal", approvals=[vote(3), vote(4), vote(number)])]
        self.check_pair(ledger, events)
        self.check_pair([*ledger, challenge], events, base=events,
                        error="credit event 5: invalid or reused approval link")

    def test_empty_credit_register_still_requires_full_review_replay(self):
        ledger = accepted(submit())
        ledger[-1]["submission"] = "f" * 64
        self.check_pair(ledger, [], error="event 3: different submission digest")
        self.check_pair([submit(problem="unknown")], [], error="event 1: unknown problem")
