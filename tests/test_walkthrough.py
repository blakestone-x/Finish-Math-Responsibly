"""Offline acceptance and regression checks. Never post synthetic receipts."""
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import review, walkthrough as w


class WalkthroughTests(unittest.TestCase):
    @unittest.skipUnless(w.OUTPUT.is_file(), "no walkthrough export yet")
    def test_simulated_cli_matches_public_example(self):
        live = [w.ROOT / name for name in ("ledger/events.jsonl", "dist/reviews.json")]
        before = [p.read_bytes() if p.exists() else None for p in live]
        with patch.object(review, "build_opener", side_effect=AssertionError("network forbidden")):
            result = w.walkthrough()
        self.assertEqual(before, [p.read_bytes() if p.exists() else None for p in live])
        self.assertEqual(result, json.loads(w.OUTPUT.read_bytes()))
        self.assertIs(result["fixture"], True)
        self.assertIn("Synthetic", result["label"])
        self.assertNotIn("github.com", w.OUTPUT.read_text(encoding="utf-8"))
        steps = result["steps"]
        self.assertEqual([s["event"]["type"] for s in steps],
                         ["submit", "statement", "proof", "challenge", "reopen"])
        self.assertEqual([s["status"] for s in steps],
                         ["submitted", "in_review", "verified", "challenged", "submitted"])
        self.assertEqual([s["verified"] for s in steps], [False, False, True, False, False])
        self.assertEqual([s["round"] for s in steps], [1, 1, 1, 1, 2])
        self.assertEqual([s["novelty"] for s in steps], [None, "new", "new", "new", None])
        self.assertEqual([len(s["approvals"]) for s in steps], [0, 1, 2, 2, 0])
        for step in steps:
            event = step["event"]
            self.assertFalse(review.METADATA & event.keys())
            with self.assertRaisesRegex(ValueError, "missing receipt metadata"):
                review.replay([event])

    def test_nonempty_publication_requires_online_and_ids(self):
        with TemporaryDirectory() as tmp:
            candidate, ids, output = (Path(tmp) / name for name in ("events", "ids", "output"))
            ids.write_text(w.PROBLEM + "\n")
            candidate.write_text(review.encode(w.payloads()[0]) + "\n")
            for options in [[], ["--ids", ids], ["--online"]]:
                with self.assertRaisesRegex(ValueError, "publishing requires"):
                    w.cli("--ledger", candidate, "--output", output, *options)
                self.assertFalse(output.exists())

    def test_simulated_edited_receipt_blocks_export(self):
        record = review.record

        def changed(url):
            event = record(url)
            if event["type"] == "proof":
                event["notes"] += " Changed after signing."
            return event

        # Change the recorded line only, so the next check against the comment must fail.
        def altered_cli(*args):
            if args[0] == "--record":
                return review.encode(changed(args[1])) + "\n"
            return original_cli(*args)

        original_cli = w.cli
        with patch.object(w, "cli", side_effect=altered_cli):
            with self.assertRaisesRegex(ValueError, "receipt mismatch"):
                w.walkthrough()


@unittest.skipUnless(all((w.ROOT / path).is_file() for path in
                         ("dist/catalog.json.gz", "dist/manifest.json", "dist/changes.json",
                          "dist/reviews.json", "ledger/events.jsonl")), "partial bootstrap")
class SnapshotTests(unittest.TestCase):
    def test_manifest_and_separation(self):
        dist = w.ROOT / "dist"
        manifest = json.loads((dist / "manifest.json").read_bytes())
        raw = (dist / "catalog.json.gz").read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), manifest["sha256"])
        catalog = json.loads(gzip.decompress(raw))
        for key, value in catalog["meta"].items():
            self.assertEqual(manifest[key], value)
        rows = catalog["rows"]
        self.assertEqual(len(rows), manifest["total"])
        active = sum(manifest["inputs"].values()) - manifest["duplicates"]
        self.assertEqual(len(rows), active + manifest.get("archived", 0))
        if manifest["schema"] == 2:
            archived = catalog["columns"].index("archived")
            self.assertEqual(sum(not row[archived] for row in rows), active)
            self.assertEqual(manifest["active"], active)
            history = (dist / "changes.json").read_bytes()
            self.assertEqual(sha256(history).hexdigest(), manifest["changesHash"])
        col = catalog["columns"]
        self.assertTrue(all(len(row) == len(col) for row in rows))
        ids = {row[col.index("id")] for row in rows}
        self.assertEqual(len(ids), len(rows))
        self.assertNotIn(w.PROBLEM, ids)
        counts = Counter(row[col.index("status")] for row in rows)
        self.assertEqual(dict(counts), manifest["counts"])
        self.assertNotIn("verified", counts)
        self.assertTrue(all(row[col.index("url")] or row[col.index("formal")] for row in rows))
        for path in [w.ROOT / "ledger/events.jsonl", dist / "reviews.json"]:
            text = path.read_text(encoding="utf-8")
            self.assertNotIn(w.PROBLEM, text)
            self.assertNotIn(w.SOURCE, text)


if __name__ == "__main__":
    unittest.main()
