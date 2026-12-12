"""Replay and corruption tests for the finite Ramsey certificate."""
from hashlib import sha256
import json
import unittest

from formal.ramsey.generate import generate
from tools import certificate as c


class RamseyCertificateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = c.CERTIFICATE.read_bytes()

    def test_regenerate_and_replay(self):
        self.assertEqual(generate(), self.raw)
        summary = c.summary()
        self.assertEqual(summary["checked"], 2 ** 15)
        self.assertEqual(summary["fingerprint"], sha256(self.raw).hexdigest())
        self.assertEqual(summary, json.loads(c.SUMMARY.read_bytes()))

    def test_manifest(self):
        manifest = json.loads((c.EXAMPLE / "manifest.json").read_bytes())
        for key, nested, path in (
            ("statement", "input", c.EXAMPLE / "statement.txt"),
            ("artifact", "certificate", c.CERTIFICATE),
            ("check", "checker", c.ROOT / "tools/certificate.py"),
        ):
            digest = sha256(path.read_bytes()).hexdigest()
            self.assertEqual(manifest[key + "_sha256"], digest)
            self.assertEqual(manifest["computation"][nested + "_sha256"], digest)

    def test_counterexample(self):
        with self.assertRaisesRegex(ValueError, "lower bound"):
            c.check(b"0000000000" + self.raw[10:])
        with self.assertRaisesRegex(ValueError, "binary"):
            c.check(b"x" + self.raw[1:])

    def test_coverage(self):
        for bad in (self.raw[:-1], self.raw + b"A", self.raw[:-129], self.raw[:-2] + b"X\n",
                    self.raw[:139] + b"x" + self.raw[140:]):
            with self.assertRaises(ValueError):
                c.check(bad)

    def test_false_upper_witness(self):
        # Coloring 512 sets only edge (1,2). Triangle A = (0,1,2) fails there.
        index = 11 + 4 * 129
        with self.assertRaisesRegex(ValueError, "at coloring 512$"):
            c.check(self.raw[:index] + b"A" + self.raw[index + 1:])

    def test_different_valid_witness(self):
        # The checker tests the mathematics, independent of generator tie-breaking.
        self.assertEqual(c.check(self.raw[:11] + b"T" + self.raw[12:]), 32768)
