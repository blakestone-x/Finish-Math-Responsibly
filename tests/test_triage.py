"""Exercise reproducible conflict groups without touching the distribution."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from urllib.parse import unquote

from tools import sync, triage


class TriageTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dist = Path(folder.name)
        self.queue = self.dist / "triage.json"
        self.revision = "a" * 40
        self.origin = "content/open_review.json"

    def row(self, key, tags=(), proof=True):
        url = f"{sync.UP}/blob/{self.revision}/{self.origin}"
        return [key, "Test", "Source", [], sync.select_status({"kind": "open"}, tags, proof),
                "https://example.org", [], "", proof, False, [[tag, self.origin] for tag in tags],
                ["https://example.org/review"], "", self.origin, url, "open", "",
                sync.conflicts_for(set(tags), proof), False, [], self.revision, []]

    def build(self, rows):
        meta = dict(inputs={"test": len(rows)}, duplicates=0, upstreamFiles={self.origin: "c"*64})
        with redirect_stdout(StringIO()):
            sync.build_index(rows, meta, self.revision, self.dist, "2026-01-01T00:00:00Z")

    def test_multiple_reasons_preserve_identity_and_pins(self):
        key = "A.β+&?#"
        self.build([self.row(key, ["confirmed", "flagged", "elsewhere"], False),
                    self.row("other", ["checked", "flagged"]), self.row("plain")])
        result = triage.export(self.dist)
        self.assertEqual(result["total"], 2)
        self.assertEqual(len(result["groups"]), 3)
        self.assertEqual(sum(group["count"] for group in result["groups"]), 4)
        for group in result["groups"]:
            self.assertTrue(group["checks"])
            self.assertEqual(group["ids"], sorted(group["ids"]))
            for pid in group["ids"]:
                self.assertIn(group["reason"], result["items"][pid]["conflicts"])
        item = result["items"][key]
        self.assertEqual(item["status"], "flagged")
        self.assertIsNone(item["proofUrl"])
        self.assertEqual(unquote(item["detailUrl"]), "index.html#p/" + key)
        self.assertIn("%3F%23", item["detailUrl"])
        self.assertIn(f"/{self.revision}/proofs/other.lean", result["items"]["other"]["proofUrl"])
        self.assertEqual(item["evidence"][0]["url"], f"{sync.UP}/blob/{self.revision}/{self.origin}")

    def test_archived_conflict_excluded(self):
        self.build([self.row("removed", ["claimed", "solved"])])
        self.assertEqual(triage.run(self.dist), 1)
        self.build([])
        result = triage.export(self.dist)
        self.assertEqual(result["total"], 0)
        self.assertEqual(result["groups"], [])
        self.assertEqual(result["items"], {})
        with self.assertRaisesRegex(ValueError, "differs"):
            triage.run(self.dist, check=True)

    def test_invalid_evidence_never_replaces_last_export(self):
        row = self.row("P", ["open", "known"])
        self.build([row])
        triage.run(self.dist)
        original = self.queue.read_bytes()
        for index, bad in ((20, "f"*40), (11, ["javascript:alert(1)"]), (17, []),
                           (10, [["open", self.origin], ["known", "data/unknown.json"]])):
            invalid = row.copy()
            invalid[index] = bad
            self.build([invalid])
            with self.assertRaises(ValueError):
                triage.run(self.dist)
            self.assertEqual(self.queue.read_bytes(), original)

    def test_cli_check_is_read_only(self):
        self.build([self.row("P", ["confirmed", "known"])])
        cmd = [sys.executable, "-IB", triage.__file__, "--dist", str(self.dist)]
        subprocess.run(cmd, check=True, capture_output=True)
        subprocess.run(cmd + ["--check"], check=True, capture_output=True)
        self.queue.write_bytes(b"{}")
        bad = subprocess.run(cmd + ["--check"], capture_output=True)
        self.assertNotEqual(bad.returncode, 0)
        self.assertEqual(self.queue.read_bytes(), b"{}")
