"""Independent replay, digest checks and negative cases for the fifth-power example."""
from hashlib import sha256
import json
from math import comb
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import euler

ROOT = Path(__file__).resolve().parents[1]
CERTIFICATE = ROOT / "dist/certificate.json"


def canonical_hash(data):
    return sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class EulerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = CERTIFICATE.read_bytes()

    def test_regenerate_and_replay_separately(self):
        with patch.object(euler, "replay", side_effect=AssertionError):
            self.assertEqual(euler.generate(), self.raw)
        with patch.object(euler, "generate", side_effect=AssertionError), \
                patch.object(euler, "PUBLISHED", None):
            self.assertEqual(euler.check(CERTIFICATE), sha256(self.raw).hexdigest())

    def test_exact_claim_and_coverage(self):
        doc = json.loads(self.raw)
        self.assertEqual(doc["input"], dict(bound=144, exponent=5, terms=4))
        self.assertEqual(doc["coverage"], dict(pairs=comb(144, 2), targets=144, solutions=1))
        self.assertEqual(doc["problem"], "EulerSumOfPowers.eulers_sum_of_powers_conjecture")
        self.assertIn("k ≥ 6", doc["scope"])
        self.assertTrue(doc["source"]["catalog"].endswith("EulerSumOfPowers.lean#L39-L41"))
        self.assertTrue(doc["source"]["formal"].endswith("EulerSumOfPowers.lean#L53-L61"))
        w = doc["witness"]
        self.assertEqual(w["bases"], [27, 84, 110, 133])
        self.assertEqual(w["target"], 144)
        self.assertEqual(w["powers"], [x**5 for x in w["bases"]])
        self.assertEqual(sum(w["powers"]), w["total"])
        self.assertEqual(w["total"], w["target"]**5)
        self.assertEqual(w["total"], 61_917_364_224)

    def test_hashes(self):
        doc = json.loads(self.raw)
        self.assertEqual(doc.pop("certificate_sha256"), canonical_hash(doc))
        self.assertEqual(doc["input_sha256"], canonical_hash(doc["input"]))
        self.assertEqual(doc["checker_sha256"], sha256((ROOT / "tools/euler.py").read_bytes()).hexdigest())

    def test_incomplete_triple_iteration(self):
        with patch.object(euler, "combinations_with_replacement", return_value=[(27, 84, 110)]):
            with self.assertRaisesRegex(ValueError, "incomplete coverage"):
                euler.replay()

    def test_rehashed_false_claims_and_invalid_bytes(self):
        def rehash(group, key, value):
            doc = json.loads(self.raw)
            del doc["certificate_sha256"]
            doc[group][key] = value
            doc["input_sha256"] = canonical_hash(doc["input"])
            doc["certificate_sha256"] = canonical_hash(doc)
            return (json.dumps(doc, sort_keys=True, indent=2) + "\n").encode()

        bad = [
            rehash("witness", "bases", [0, 84, 110, 133]),
            rehash("witness", "target", 143),
            rehash("witness", "total", 61_917_364_225),
            rehash("input", "exponent", 6),
            rehash("coverage", "solutions", True),
            rehash("source", "year", 2026),
            self.raw.replace(b'"schema": 1', b'"schema": 1, "schema": 1'),
            self.raw[:-1], self.raw + b" ", b"",
        ]
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "candidate.json"
            for index, data in enumerate(bad):
                path.write_bytes(data)
                with self.subTest(index=index), self.assertRaisesRegex(ValueError, "differs"):
                    euler.check(path)
