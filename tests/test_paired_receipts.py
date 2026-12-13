"""Offline receipt checks with only the two trusted scripts used on pull requests."""
import gzip
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools import review

if __package__:
    from .test_research import event, registry
    from .test_review import accepted, submit
else:
    from test_research import event, registry
    from test_review import accepted, submit


class PairedReceiptTests(unittest.TestCase):
    def check_pair(self, ledger, research, *, base=None, error=None):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            for script in ("review.py", "research.py"):
                shutil.copyfile(Path(review.__file__).with_name(script), work / script)
            catalog = dict(columns=["title", "id"], rows=[["One", "test"], ["Two", "x"]])
            (work / "catalog.json.gz").write_bytes(gzip.compress(review.encode(catalog).encode()))
            (work / "events.jsonl").write_text("".join(review.encode(e) + "\n" for e in ledger))
            (work / "research.json").write_text(review.encode(research))
            cmd = [sys.executable, "-I", "research.py", "--catalog", "catalog.json.gz",
                   "--registry", "research.json", "--review-ledger", "events.jsonl"]
            if base is not None:
                (work / "earlier.json").write_text(review.encode(base))
                cmd += ["--base", "earlier.json"]
            result = subprocess.run(cmd, cwd=work, capture_output=True, text=True)
            if error is None:
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("offline", result.stdout)
            else:
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)

    def test_consistent_accounts_across_problems_and_appended_research(self):
        first = event(10, actor="AUTHOR", actor_id=100)
        research = registry(first, event(11, actor="b", actor_id=102),
                            event(12, actor="Helper", actor_id=201),
                            event(13, actor="LabMate", actor_id=202))
        self.check_pair(accepted(submit()), research, base=registry(first))

    def test_reused_login_or_renamed_account_including_exclusions(self):
        for name, account in (("AUTHOR", 100), ("b", 102), ("HELPER", 201), ("LabMate", 202)):
            for actor, user in ((name, 999), ("Renamed", account)):
                with self.subTest(actor=actor, user=user):
                    research = registry(event(10, actor=actor, actor_id=user))
                    self.check_pair(accepted(submit()), research,
                                    error="inconsistent GitHub identity")

    def test_new_review_rechecks_unchanged_research_prefix(self):
        research = registry(event(10, actor="B", actor_id=999))
        reviews = accepted(submit())
        self.check_pair(reviews[:-1], research)
        self.check_pair(reviews, research, base=research, error="inconsistent GitHub identity")

    def test_full_ledger_replayed_even_without_research(self):
        events = accepted(submit())
        events[-1]["submission"] = "f" * 64
        self.check_pair(events, registry(), error="event 3: different submission digest")
        self.check_pair([submit(problem="unknown")], registry(), error="unknown problem")

    def test_earlier_registry_cannot_be_rewritten(self):
        first = event(10, actor_id=100)
        changed = dict(first, summary="Inspect an entirely different edition")
        self.check_pair([submit()], registry(changed), base=registry(first), error="append-only")
