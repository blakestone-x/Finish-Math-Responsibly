#!/usr/bin/env python3
"""Exact finite checks for the tensor-block example associated with MO 172723.

The score s is the expected absolute product of output coordinates under
uniform sign inputs. The fraction s0 sent to sign vectors is a lower bound:
each hit contributes one, and all other contributions are nonnegative.
The identity tail contributes absolute product one. Each block input has
the same number of extensions to n coordinates, so averaging over the
active block suffices for both statistics.

For a nonzero permutation product every identity row must use its own
column. This forces the remaining b choices into the dense block. Their
absolute values are all 1/q. The diagonal attains q^(-b), and swapping
two identity columns attains zero. These deductions use the block structure,
without enumerating n! permutations. No general conjecture is adjudicated.
"""

import json
from fractions import Fraction
from math import prod

CASES = (1, 2, 3)


def block(k):
    """Return A = 2^k H as integer rows, starting with the scalar unit."""
    if type(k) is not int or k not in CASES:
        raise ValueError("only k = 1, 2, 3 are supported")
    rows = [[1]]
    for _ in range(k):
        rows = [[-x if i == j else x for j in range(4) for x in row]
                for i in range(4) for row in rows]
    return rows


def verify_block(rows, k):
    """Cross-check the tensor entries by base-four digits and verify A Aᵀ."""
    if type(k) is not int or k not in CASES:
        raise ValueError("only k = 1, 2, 3 are supported")
    b, q = 4**k, 2**k
    if len(rows) != b or any(len(row) != b for row in rows):
        raise ValueError("incorrect block dimensions")
    for i, row in enumerate(rows):
        for j, x in enumerate(row):
            # Each equal pair of base-four digits contributes one minus sign.
            matches = sum((i // 4**r) % 4 == (j // 4**r) % 4 for r in range(k))
            if type(x) is not int or x != (-1)**matches:
                raise ValueError(f"wrong tensor factor at ({i}, {j})")
        if sum(row) != q:
            raise ValueError(f"all-positive witness fails at row {i}")
        for j in range(i + 1):
            dot = sum(x * y for x, y in zip(row, rows[j]))
            if dot != (q*q if i == j else 0):
                raise ValueError(f"scaled orthogonality fails at ({i}, {j})")


def enumerate_block(rows, q):
    """Check the smaller cubes by counting disagreements with each row."""
    b = len(rows)
    if b not in (4, 16):
        raise ValueError("enumeration is limited to 4 or 16 active coordinates")
    masks = [sum(1 << j for j, x in enumerate(row) if x < 0) for row in rows]
    # The dot product of two sign vectors is b minus twice their distance.
    hits = total = 0
    for signs in range(1 << b):
        values = [abs(b - 2 * (mask ^ signs).bit_count()) for mask in masks]
        hits += all(x == q for x in values)
        total += prod(values)
    return hits, total


def check(k):
    rows = block(k)
    verify_block(rows, k)
    b, q = len(rows), 2**k
    n = 1 << b
    hits = score = hit_fraction = None
    if b <= 16:
        hits, total = enumerate_block(rows, q)
        hit_fraction = Fraction(hits, n)
        score = Fraction(total, n * q**b)
        if not Fraction(1, n) <= hit_fraction <= score <= 1:
            raise ValueError("expected 1/n ≤ s0 ≤ s ≤ 1 for this orthogonal block")
    if n - b < 2 or q**b != n**k:
        raise ValueError("permutation product factors disagree")
    return {
        "k": k,
        "b": b,
        "n": str(n),
        "scale": q,
        "orthogonal": True,
        "rowSum": 1,
        "scoreLowerBound": str(Fraction(1, n)),
        "blockInputsChecked": n if hits is not None else 0,
        "blockHits": hits,
        "hitFraction": str(hit_fraction) if hits is not None else None,
        "score": str(score) if score is not None else None,
        "maxAbsPermutationProduct": str(Fraction(1, q**b)),
    }


if __name__ == "__main__":
    print(json.dumps({
        "problem": "mo-172723",
        "scope": "Finite checks. score = expected absolute product, hitFraction = exact sign hits / inputs. Null means not enumerated.",
        "cases": [check(k) for k in CASES],
    }, indent=2))
