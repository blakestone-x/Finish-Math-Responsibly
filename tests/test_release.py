"""Offline consistency checks for the shipped files, including bootstrap snapshots."""
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path
import unittest

from tools import review, sync

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
LEDGER = ROOT / "ledger/events.jsonl"


def available(*names):
    return all((DIST / name).is_file() for name in names)


@unittest.skipUnless(available("catalog.json.gz", "manifest.json"), "no catalog snapshot yet")
class ReleaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = sync.load(DIST / "manifest.json")
        with gzip.open(DIST / "catalog.json.gz") as stream:
            catalog = json.load(stream, object_pairs_hook=review.unique_keys)
        cls.columns = catalog["columns"]
        cls.rows = catalog["rows"]
        cls.ids = {row[cls.columns.index("id")] for row in cls.rows}

    def records(self):
        for row in self.rows:
            yield dict(zip(self.columns, row, strict=True))

    def test_provenance_and_source_links(self):
        m = self.manifest
        self.assertIn(m["schema"], (1, 2))
        self.assertEqual(len(self.columns), len(set(self.columns)))
        self.assertEqual(len(self.ids), len(self.rows))
        self.assertRegex(m["revision"], r"^[0-9a-f]{40}$")
        for path, digest in m["upstreamFiles"].items():
            self.assertRegex(digest, r"^[0-9a-f]{64}$", path)
        for record in self.records():
            pid = record["id"]
            self.assertIn(record["status"], sync.STATUS, pid)
            self.assertTrue(pid.strip() and record["title"].strip() and record["source"].strip(), pid)
            for link in (record["url"], record["formal"], record.get("metadataUrl"), *record["references"]):
                if link:
                    self.assertTrue(sync.valid_url(link), (pid, link))
            if not record.get("archived"):
                if "sourceRevision" in record:
                    self.assertEqual(record["sourceRevision"], m["revision"], pid)
                for tag, path in record["evidence"]:
                    self.assertIn(path, m["upstreamFiles"], (pid, tag))

    def test_imported_proofs_and_overlaps(self):
        # Proof presence may be unknown on bootstrap. An archive keeps its own older state.
        m = self.manifest
        matched, duplicate_count, by_source = set(), 0, Counter()
        for record in self.records():
            if record.get("archived"):
                continue
            by_source[record["source"]] += 1
            if m["proofFiles"] is None:
                self.assertIsNone(record["proof"], record["id"])
            else:
                self.assertIs(type(record["proof"]), bool)
                if record["proof"]:
                    matched.add(record["id"])
            duplicate_count += len(record.get("duplicateOrigins", []))
        if m["proofFiles"] is not None:
            self.assertEqual(len(matched), m["matchedProofs"])
            if "proofHash" in m:
                unmatched = set(m["unmatchedProofs"])
                self.assertTrue(matched.isdisjoint(unmatched))
                self.assertEqual(len(matched | unmatched), m["proofFiles"])
                self.assertEqual(sha256(sync.encode(sorted(matched | unmatched))).hexdigest(), m["proofHash"])
        if m["schema"] == 2:
            self.assertEqual(duplicate_count, m["duplicates"])
            self.assertEqual(by_source, Counter({k: v["active"] for k, v in m["sources"].items()}))

    @unittest.skipUnless(available("dossiers.json"), "no dossiers yet")
    def test_dossier_references(self):
        for pid, dossier in sync.load(DIST / "dossiers.json").items():
            self.assertIn(pid, self.ids)
            for item in dossier.get("related", []):
                self.assertIn(item["id"], self.ids, pid)
            for entry in dossier.get("timeline", []):
                self.assertTrue(sync.valid_url(entry["url"]), pid)
                self.assertTrue(entry["credit"].strip(), pid)

    @unittest.skipUnless(available("research.json") and (ROOT / "tools/research.py").is_file(),
                         "no research registry yet")
    def test_research_registry(self):
        from tools import research
        research.check(sync.load(DIST / "research.json"), self.ids, online=False)

    @unittest.skipUnless(available("reviews.json") and LEDGER.is_file(), "no published reviews yet")
    def test_published_reviews_derive_from_ledger_prefix(self):
        # A pull request may append receipts before the publication job runs.
        published = sync.load(DIST / "reviews.json")
        event_count = sum(len(claim["events"]) for claim in published["claims"])
        ledger = review.ledger(LEDGER)
        self.assertLessEqual(event_count, len(ledger))
        expected = review.replay(ledger[:event_count], self.ids, online=False)
        self.assertEqual(review.encode(published), review.encode(expected))
        review.replay(ledger, self.ids, online=False)
