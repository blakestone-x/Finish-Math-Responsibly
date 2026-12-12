"""Independent checks of the finite tensor examples, without any n-square array."""
from fractions import Fraction
from itertools import permutations, product
import json
from math import prod
from pathlib import Path
import subprocess
import sys
import unittest

from tools import cube


class CubeTests(unittest.TestCase):
    def test_base_permutations(self):
        rows = cube.block(1)
        self.assertEqual(rows, [[-1 if i == j else 1 for j in range(4)] for i in range(4)])
        values = {prod(Fraction(rows[i][j], 2) for i, j in enumerate(cols))
                  for cols in permutations(range(4))}
        self.assertEqual(values, {Fraction(-1, 16), Fraction(1, 16)})
        # The identity tail additionally allows zero via a transposition.
        self.assertGreaterEqual(int(cube.check(1)["n"]) - len(rows), 2)

    def test_direct_sign_enumeration(self):
        for k, expected in ((1, 8), (2, 896)):
            rows = cube.block(k)
            q = 2**k
            # Direct integer dot products, independently of the bit representation.
            hits = total = 0
            for signs in product((-1, 1), repeat=len(rows)):
                outputs = [sum(a*x for a, x in zip(row, signs)) for row in rows]
                hits += all(y in (-q, q) for y in outputs)
                total += abs(prod(outputs))
            self.assertEqual(hits, expected)
            case = cube.check(k)
            self.assertEqual(case["blockHits"], hits)
            hit_fraction = Fraction(hits, 2**len(rows))
            score = Fraction(total, (2*q)**len(rows))
            self.assertEqual(Fraction(case["hitFraction"]), hit_fraction)
            self.assertEqual(Fraction(case["score"]), score)
            self.assertGreaterEqual(score, hit_fraction)
            self.assertEqual(score, Fraction(1, 2) if k == 1 else Fraction(17479, 1048576))
            if k == 2:
                self.assertGreater(score, hit_fraction)

    def test_scaled_columns_and_product(self):
        for k in (1, 2, 3):
            rows = cube.block(k)
            case = cube.check(k)
            n, q = int(case["n"]), case["scale"]
            self.assertEqual(n, 2**(4**k))
            self.assertEqual(Fraction(case["scoreLowerBound"]), Fraction(1, n))
            self.assertEqual(len(rows), 4**k)
            columns = list(zip(*rows))
            for i, column in enumerate(columns):
                self.assertEqual(sum(column), q)
                for j, other in enumerate(columns):
                    self.assertEqual(sum(a*b for a, b in zip(column, other)), q*q if i == j else 0)
            diagonal = prod(Fraction(row[i], q) for i, row in enumerate(rows))
            self.assertEqual(abs(diagonal), Fraction(1, n**k))
            self.assertEqual(abs(diagonal), Fraction(case["maxAbsPermutationProduct"]))

    def test_enumeration_limits(self):
        case = cube.check(3)
        self.assertIsNone(case["score"])
        self.assertIsNone(case["blockHits"])
        self.assertIsNone(case["hitFraction"])
        self.assertEqual(case["blockInputsChecked"], 0)
        with self.assertRaises(ValueError):
            cube.enumerate_block(cube.block(3), 8)
        for invalid in (True, 0, -1, 4, 1.0, 100000):
            with self.subTest(k=invalid), self.assertRaises(ValueError):
                cube.check(invalid)

    def test_corrupt_tensor(self):
        rows = cube.block(2)
        with self.assertRaisesRegex(ValueError, "dimensions"):
            cube.verify_block(rows[:-1], 2)
        # Swapping rows preserves orthogonality and row sums but alters the tensor.
        rows[1], rows[2] = rows[2], rows[1]
        with self.assertRaisesRegex(ValueError, "tensor factor"):
            cube.verify_block(rows, 2)

    def test_cli(self):
        output = subprocess.check_output([sys.executable, "-I", str(Path(cube.__file__))])
        report = json.loads(output)
        self.assertEqual(report["problem"], "mo-172723")
        self.assertEqual(report["cases"], [cube.check(k) for k in (1, 2, 3)])
