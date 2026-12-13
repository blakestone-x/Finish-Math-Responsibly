"""Offline tests for the gap between ledger intake and publication."""
import gzip
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

if __package__:
    from .test_credit import contested, decision
    from .test_research import event, registry
    from .test_review import accepted, follow, submit
else:
    from test_credit import contested, decision
    from test_research import event, registry
    from test_review import accepted, follow, submit
from tools import credit, review, review_status


class ReviewStatusTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.dist = self.root / "dist"
        self.dist.mkdir()
        self.ledger = self.root / "ledger/events.jsonl"
        self.ledger.parent.mkdir()
        self.export = self.dist / "reviews.json"
        self.catalog = self.dist / "catalog.json.gz"
        self.credits = self.dist / "credit.json"
        self.credits.write_text(review.encode(credit.rebuild([], set())))
        self.research = self.dist / "research.json"
        self.research.write_text(review.encode(registry()))
        self.write_catalog("test", "other")

    def write_catalog(self, *ids):
        data = dict(columns=["title", "id"], rows=[["Example", key] for key in ids])
        self.catalog.write_bytes(gzip.compress(review.encode(data).encode()))

    def write(self, published, pending=()):
        self.export.write_text(review.encode(review.replay(published)), encoding="utf-8")
        self.ledger.write_text("".join(review.encode(e) + "\n" for e in [*published, *pending]),
                               encoding="utf-8")

    def status(self, problem=None):
        with patch.object(review, "github_json", side_effect=AssertionError("network access")):
            return review_status.status(self.dist, self.ledger, problem=problem)

    def cli(self, *args):
        return subprocess.run([sys.executable, "-I", review_status.__file__, *args],
                              cwd=self.root, capture_output=True, text=True)

    def test_pending_account_bindings_checked_before_filter_or_summary(self):
        self.write([], [submit()])
        entry = event(17, problem="other", actor="HELPER", actor_id=201)
        self.research.write_text(review.encode(registry(entry)))
        self.assertEqual(self.status("other")["state"], "current")
        for change in (dict(actor="Renamed"), dict(actor_id=2020)):
            self.research.write_text(review.encode(registry(dict(entry, **change))))
            with self.assertRaisesRegex(ValueError, "inconsistent GitHub identity"):
                self.status("other")
            destination = self.root / "summary"
            result = self.cli("--github-summary", destination)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, "")
            self.assertFalse(destination.exists())

    def test_status_requires_research_and_protects_it_from_summary_writes(self):
        self.write([])
        before = self.research.read_bytes()
        result = self.cli("--github-summary", self.research)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.research.read_bytes(), before)
        self.research.unlink()
        result = self.cli()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")

    def test_credit_vote_conflicting_with_pending_challenge_blocks_reports(self):
        history = accepted(submit())
        votes = [dict(e, problem="other") for e in [*contested(), decision(numbers=(13, 14))]]
        votes[-1]["approvals"][0]["url"] = votes[-1]["approvals"][0]["url"].upper()
        saved = review.encode(credit.rebuild(votes, {"other"}))
        self.credits.write_text(saved)
        self.write(history)
        self.assertEqual(self.status()["published_verified"], 1)
        self.assertNotEqual(self.cli("--github-summary", self.credits).returncode, 0)
        self.assertEqual(self.credits.read_text(), saved)
        self.write(history, [follow(history[0], "challenge", 3, "Reader")])
        with self.assertRaisesRegex(ValueError, "reused approval"):
            self.status("other")
        destination = self.root / "summary"
        result = self.cli("--github-summary", destination)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        self.assertFalse(destination.exists())

    def test_empty_and_interleaved_current(self):
        self.write([])
        self.assertEqual(self.status(), dict(state="current", published_events=0,
                                             published_claims=0, published_verified=0,
                                             pending_events=0, pending_claims=0,
                                             pending_challenges=0, verification_removed=[]))
        a, b = accepted(submit(2)), accepted(submit(1, problem="other"))
        events = [a[0], b[0], b[1], a[1], a[2], b[2]]
        self.write(events)
        result = self.status()
        self.assertEqual(result["state"], "current")
        self.assertEqual(result["published_events"], 6)
        self.assertEqual(result["published_claims"], 2)
        self.assertEqual(result["published_verified"], 2)

    def test_interleaved_prefix_and_pending_challenges(self):
        a, b = accepted(submit()), accepted(submit(2, problem="other"))
        prefix = [a[0], b[0], b[1], a[1], a[2]]
        self.write(prefix, [b[2], follow(a[0], "challenge", 3, "Reader"),
                            follow(a[0], "challenge", 4, "Reader")])
        self.assertEqual(self.status(), dict(state="pending", published_events=5,
                                             published_claims=2, published_verified=1,
                                             pending_events=3, pending_claims=2,
                                             pending_challenges=2, verification_removed=["test"]))

    def test_problem_reports_affected_claims_in_submission_order(self):
        first, second = accepted(submit(9)), accepted(submit(2))
        other = accepted(submit(3, problem="other"))
        self.write([first[0], *other, *second, *first[1:], *accepted(submit(4))],
                   [follow(second[0], "challenge", 3, "Reader"),
                    follow(other[0], "challenge", 3, "Reader"), submit(1),
                    follow(first[0], "challenge", 3, "Reader"),
                    follow(first[0], "reopen", 4, "Author")])
        # The unaffected fourth claim keeps this problem verified.
        self.assertEqual(self.status("test"), dict(
            state="pending", published_events=9, published_claims=3, published_verified=1,
            pending_events=4, pending_claims=3, pending_challenges=2, verification_removed=[],
            affected=[dict(id="FMR-9", pending=2, challenges=1),
                      dict(id="FMR-2", pending=1, challenges=1),
                      dict(id="FMR-1", pending=1, challenges=0)]))
        result = self.cli("--problem", "other")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), dict(
            state="pending", published_events=3, published_claims=1, published_verified=1,
            pending_events=1, pending_claims=1, pending_challenges=1,
            verification_removed=["other"], affected=[dict(id="FMR-3", pending=1, challenges=1)]))

    def test_problem_with_no_claims_and_unrelated_pending_events(self):
        self.write([], accepted(submit()))
        self.assertEqual(self.status("other"), dict(
            state="current", published_events=0, published_claims=0, published_verified=0,
            pending_events=0, pending_claims=0, pending_challenges=0,
            verification_removed=[], affected=[]))
        result = self.status("test")
        self.assertEqual(result["published_verified"], 0)
        self.assertEqual(result["affected"], [dict(id="FMR-1", pending=3, challenges=0)])

    def test_problem_still_checks_unrelated_tail_and_omitted_events(self):
        other = submit(2, problem="other")
        self.write([submit(), other], [follow(other, "proof", 1, "Author")])
        with self.assertRaisesRegex(ValueError, "conflicted reviewer"):
            self.status("test")
        # Skipping an unrelated challenge or submission breaks the global prefix.
        for skipped in (follow(other, "challenge", 1, "Reader"), submit(3, problem="other")):
            self.write([other, submit()])
            events = [other, skipped, submit()]
            self.ledger.write_text("".join(review.encode(e) + "\n" for e in events))
            with self.assertRaisesRegex(ValueError, "differs from replay"):
                self.status("test")

    def test_problem_requires_exact_catalog_id_and_excludes_summary(self):
        self.write([])
        for key in ("missing", "TEST", ""):
            with self.assertRaisesRegex(ValueError, "unknown problem"):
                self.status(key)
        result = self.cli("--problem", "missing")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unknown problem", result.stderr)
        self.assertEqual(result.stdout, "")
        destination = self.root / "summary"
        result = self.cli("--problem", "test", "--github-summary", destination)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertFalse(destination.exists())

    def test_pending_approval_does_not_promote_or_write(self):
        self.write([], accepted(submit()))
        before = [p.read_bytes() for p in (self.export, self.ledger, self.catalog)]
        report = self.status()
        self.assertEqual(report["published_verified"], 0)
        self.assertEqual(report["pending_events"], 3)
        self.assertEqual(report["verification_removed"], [])
        self.assertEqual(before, [p.read_bytes() for p in (self.export, self.ledger, self.catalog)])

    def test_verification_loss_is_by_problem_after_conflict_resolution(self):
        proof = accepted(submit())
        self.write(proof, accepted(submit(2, kind="disproof")))
        self.assertEqual(self.status()["verification_removed"], ["test"])
        retract = follow(proof[0], "retract", 3, "Author")
        self.write(proof, [retract])
        self.assertEqual(self.status()["verification_removed"], ["test"])
        self.write(proof + accepted(submit(2)), [retract])
        self.assertEqual(self.status()["verification_removed"], [])

    def test_non_prefix_and_shorter_ledger_fail(self):
        a, b = accepted(submit()), submit(2)
        self.write(a)
        # The standalone export is internally valid, but omits an earlier submission.
        for events in ([a[0], b, *a[1:]], a[:-1]):
            self.ledger.write_text("".join(review.encode(e) + "\n" for e in events))
            with self.assertRaises(ValueError):
                self.status()

    def test_invalid_tail_and_unknown_problem_fail(self):
        first = submit()
        for pending in ([first], [submit(2, problem="missing")],
                        [follow(first, "proof", 1, "Author")]):
            self.write([first], pending)
            with self.assertRaises(ValueError):
                self.status()
        self.write([first])
        self.write_catalog()
        with self.assertRaisesRegex(ValueError, "unknown problem"):
            self.status()

    def test_tampered_export_and_truncated_ledger_fail(self):
        self.write([submit()])
        data = review.parse(self.export.read_bytes())
        data["claims"][0]["round"] = True
        self.export.write_text(review.encode(data))
        with self.assertRaisesRegex(ValueError, "differs from replay"):
            self.status()
        self.write([submit()])
        self.ledger.write_bytes(self.ledger.read_bytes().rstrip())
        with self.assertRaisesRegex(ValueError, "newline"):
            self.status()

    def test_duplicate_keys_and_malformed_inputs_fail_closed(self):
        self.write([])
        for raw in ('{"claims":[],"claims":[],"verified":[]}', '{"claims":[null],"verified":[]}'):
            self.export.write_text(raw)
            with self.assertRaises(ValueError):
                self.status()
        self.write([])
        self.write_catalog("test", "test")
        with self.assertRaisesRegex(ValueError, "duplicate catalog ID"):
            self.status()

    def test_cli_summary_contains_only_counts_and_fixed_text(self):
        key = "[untrusted](https://example.org)"
        self.write_catalog(key)
        proof = accepted(submit(problem=key, title="TITLE_MARKER"))
        self.write(proof, [follow(proof[0], "challenge", 3, "Reader", notes="NOTE_MARKER")])
        destination = self.root / "summary"
        destination.write_text("Existing section\n\n")
        result = self.cli("--github-summary", destination)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["verification_removed"], [key])
        summary = destination.read_text()
        self.assertTrue(summary.startswith("Existing section\n\n"))
        self.assertIn("Pending challenges: 1", summary)
        self.assertIn("Problems that would lose verification: 1", summary)
        for value in (key, "TITLE_MARKER", "NOTE_MARKER", "Reader"):
            self.assertNotIn(value, summary)
        self.ledger.write_bytes(b"")
        failed = self.cli("--github-summary", destination)
        self.assertNotEqual(failed.returncode, 0)
        self.assertEqual(failed.stdout, "")
        self.assertEqual(destination.read_text(), summary)

    def test_summary_cannot_overwrite_inputs(self):
        self.write([submit()])
        alias = self.root / "summary"
        alias.symlink_to(self.ledger)
        before = self.ledger.read_bytes()
        failed = self.cli("--github-summary", alias)
        self.assertNotEqual(failed.returncode, 0)
        self.assertEqual(self.ledger.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
