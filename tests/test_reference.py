"""Check editorial references without depending on a particular live edition."""
from collections import Counter
import unittest
from tools import api, brief


class ReferenceTests(unittest.TestCase):
    def test_targeted_corrections_preserve_imported_links(self):
        anchor = "https://en.wikipedia.org/wiki/Landau%27s_problems#Twin_prime_conjecture"
        expected = {
            "GoldbachConjecture.goldbach": "https://arxiv.org/abs/1312.7748v1",
            "TernaryGoldbachConjecture.ternaryGoldbach": "https://arxiv.org/abs/1312.7748v1",
            "LegendreConjecture.legendre_conjecture": "https://en.wikipedia.org/wiki/Legendre%27s_conjecture",
            "LegendreConjecture.legendre_conjecture.ferreira_large_n": "https://arxiv.org/abs/2307.08725",
            "TwinPrimes.twin_primes": anchor,
            "GoldbachConjecture.goldbach.variants.other": anchor,
        }
        rev = "a" * 40
        row = dict(id="", title="Title", source="Wikipedia", authors=[], fields=[], url=anchor,
                   formal="", proof=False, status="open", evidence=[], references=[], origin="data/catalog.json",
                   parent="", variant=False, sourceRevision=rev, archived=False)
        catalog = dict(meta=dict(revision=rev), columns=list(row),
                       rows=[list(dict(row, id=pid).values()) for pid in expected])
        index = api.Index(catalog, dict(verified=[], claims=[]), {}, dict(schema=1, events=[]))
        pin = dict(schema=2, revision=rev, synced="2026-12-12T22:01:32Z",
                   sha256={name: "f" * 64 for name in brief.INPUTS})
        counts = Counter({anchor: len(expected)})
        for pid, link in expected.items():
            with self.subTest(pid=pid):
                path = "/v1/problems/" + pid
                self.assertEqual(index.query(path)["problem"]["url"], anchor)
                evidence = index.query(path + "/evidence")["evidence"]
                self.assertEqual(evidence["source"], anchor)
                self.assertEqual(evidence["recommendedReference"], link)
                self.assertIs(evidence["sourceMismatch"], link != anchor)
                self.assertEqual(index.query(path + "/assignment")["evidence"], evidence)
                item = brief.assignment(index, pin, counts, pid)
                self.assertEqual(brief.check(item), 1)
                self.assertEqual(item["brief"]["evidence"]["recommendedReference"], link)
                self.assertIs(item["brief"]["flags"]["sourceMismatch"], link != anchor)

    def test_corrected_source_takes_precedence_and_missing_source_falls_back(self):
        row = dict(id="GoldbachConjecture.goldbach", url="https://example.org/new",
                   formal="https://example.org/formal", metadataUrl="https://example.org/metadata")
        for field in ("url", "formal", "metadataUrl"):
            self.assertEqual(api.reference(row), dict(recommendedReference=row[field], sourceMismatch=False))
            row[field] = ""
