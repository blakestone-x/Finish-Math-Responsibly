"""Offline comparison boundaries. No live claims or actual reviewer accounts."""
from argparse import Namespace
from hashlib import sha256
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import api, review, scope

if __package__:
    from .test_review import submit, follow
else:
    from test_review import submit, follow


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        paper, statement = root / "paper", root / "statement"
        self.report, self.ledger = root / "report", root / "ledger"
        paper.write_bytes(b"x")
        statement.write_bytes(b"Statement\n")
        self.claim = submit(statement_sha256=sha256(statement.read_bytes()).hexdigest(),
                            artifact_sha256=sha256(paper.read_bytes()).hexdigest())
        self.args = Namespace(mode="prepare", problem="test", path="doc.md", dist=root,
                              statement=statement, source=self.claim["statement"], commit="d" * 40,
                              artifact=paper, entry=[], expect_report=None, ledger=None,
                              claim=None, submission=None, round=None)
        patcher = patch.object(scope.scope_pins, "Pins")
        pins = patcher.start().return_value
        self.addCleanup(patcher.stop)
        pins.target = dict(problem="test", sourceMismatch=False, recommendedReference=self.args.source)
        pins.catalog_sha256, pins.feed_sha256 = "1" * 64, "2" * 64
        pins.edit.return_value = dict(path=self.args.path, size=1, commit=self.args.commit,
                                      sha256=self.claim["artifact_sha256"])
        pins.order.return_value = 0
        self.data = scope.run(self.args)
        self.data.update(finding="exact", reviewer="Fixture", ai="none", domains="All integers",
                         hypotheses="No extra assumptions", conclusion="Same quantified predicate",
                         limitations="Synthetic comparison only")
        self.save()
        self.args.mode, self.args.artifact = "check", None
        self.args.entry = [(self.report, paper)]

    def save(self, **updates):
        self.report.write_text(review.encode(dict(self.data, **updates)) + "\n")

    def bind(self, first, *events):
        self.ledger.write_bytes(b"".join((review.encode(e) + "\n").encode() for e in (first, *events)))
        self.args.ledger, self.args.claim = self.ledger, first["id"]
        self.args.round, self.args.submission = 1, review.digest(first)

    def test_ledger_replay_is_separate_from_the_comparison(self):
        self.bind(self.claim, follow(self.claim, "challenge", 1, "A"))
        result = scope.run(self.args)
        self.assertEqual(result["binding"]["status"], "challenged")
        self.assertEqual(result["binding"]["ledger_sha256"], sha256(self.ledger.read_bytes()).hexdigest())
        for key in ("approval", "executed", "verified", "reviewer_authenticated",
                    "statement_equivalence_checked"):
            self.assertIs(result[key], False)
        for key in ("receipts_authenticated", "archive_edit_authenticated"):
            self.assertIs(result["binding"][key], False)
        self.assertEqual(result["history"][-1]["finding"], "exact")
        self.assertIs(result["matches_recommended_url"], True)
        self.args.submission = None
        with self.assertRaises(ValueError):
            scope.run(self.args)

    def test_no_claim_substitution_or_stale_round(self):
        for field in ("problem", "statement_sha256", "artifact_sha256"):
            self.bind(dict(self.claim, **{field: "e" * 64}))
            with self.subTest(field=field), self.assertRaises(ValueError):
                scope.run(self.args)
        self.bind(self.claim, follow(self.claim, "challenge", 1, "A"),
                  follow(self.claim, "reopen", 2, "Author"))
        with self.assertRaisesRegex(ValueError, "round"):
            scope.run(self.args)

    def test_report_fields_are_closed_and_typed(self):
        for change in (dict(schema=True), dict(edit=dict(self.data["edit"], size=True)),
                       dict(approval=True), dict(finding="verified"), dict(ai=""),
                       dict(domains="."), dict.fromkeys(scope.DETAILS, "x")):
            self.save(**change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                scope.run(self.args)
        self.save()
        self.report.write_bytes(b'{"schema":1,' + self.report.read_bytes()[1:])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            scope.run(self.args)

    def test_same_edit_needs_a_substantive_change_from_same_reviewer(self):
        previous = sha256(self.report.read_bytes()).hexdigest()
        second = self.report.with_name("second")
        self.args.entry.append((second, self.args.entry[0][1]))
        for change in ({}, dict(reviewer="Different", finding="partial")):
            second.write_text(review.encode(dict(self.data, previous=previous, **change)))
            with self.assertRaises(ValueError):
                scope.run(self.args)

    def test_no_symlinks_pipes_empty_or_oversized_reports(self):
        self.report.unlink()
        self.report.symlink_to(self.args.statement)
        with self.assertRaises(OSError):
            scope.run(self.args)
        self.report.unlink()
        os.mkfifo(self.report)
        with self.assertRaises(ValueError):
            scope.run(self.args)
        self.report.unlink()
        for size in (0, scope.REPORT_LIMIT + 1):
            self.report.write_bytes(b"x" * size)
            with self.assertRaisesRegex(ValueError, "regular file"):
                scope.run(self.args)

    def test_known_misdirection_and_equivalent_spellings(self):
        target = dict(sourceMismatch=True, url=api.TWIN_ANCHOR)
        for source in (api.TWIN_ANCHOR, api.TWIN_ANCHOR.replace("org/", "ORG:443/"),
                       api.TWIN_ANCHOR.replace("%27", "'")):
            with self.assertRaisesRegex(ValueError, "incorrect catalog"):
                scope.check_source(target, source)
        scope.check_source(target, self.args.source)
