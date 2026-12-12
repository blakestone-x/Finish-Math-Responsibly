"""Offline checks for the manually curated external source index."""

import gzip
import json
import unittest
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

DIST = Path(__file__).resolve().parents[1] / "dist"


class CollectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sources = json.loads((DIST / "collections.json").read_text(encoding="utf-8"))

    def check_url(self, url):
        parsed = urlsplit(url)
        self.assertEqual(parsed.scheme, "https")
        self.assertTrue(parsed.hostname)
        self.assertEqual(parsed.netloc, parsed.hostname)
        self.assertNotRegex(url, r"[\s\\]")
        return parsed

    def test_sources_and_versions(self):
        self.assertIsInstance(self.sources, list)
        self.assertTrue(self.sources)
        seen = set()
        for source in self.sources:
            with self.subTest(source=source["name"]):
                self.assertEqual(set(source), {"name", "url", "scope", "license", "checked", "records"})
                self.assertEqual(date.fromisoformat(source["checked"]).isoformat(), source["checked"])
                for key in ("name", "scope", "license"):
                    self.assertTrue(source[key].strip())
                origin = self.check_url(source["url"])
                self.assertIsInstance(source["records"], list)
                self.assertTrue(source["records"])
                for item in source["records"]:
                    self.assertEqual(set(item), {"id", "title", "url", "note"})
                    self.assertIsInstance(item["id"], str)
                    self.assertTrue(item["title"].strip() and item["note"].strip())
                    identity = (item["title"], item["url"])
                    self.assertNotIn(identity, seen)
                    seen.add(identity)
                    target = self.check_url(item["url"])
                    self.assertEqual(target.hostname, origin.hostname)
                    if origin.path == "/leanprover-community/mathlib4":
                        self.assertRegex(target.path, r"^/leanprover-community/mathlib4/blob/[a-f0-9]{40}/.+\.lean$")

    def test_catalog_links(self):
        with gzip.open(DIST / "catalog.json.gz", "rt", encoding="utf-8") as stream:
            catalog = json.load(stream)
        index = catalog["columns"].index("id")
        ids = {row[index] for row in catalog["rows"]}
        linked = {r["id"] for group in self.sources for r in group["records"] if r["id"]}
        self.assertTrue(linked)
        self.assertEqual(linked - ids, set())
