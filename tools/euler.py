#!/usr/bin/env python3
"""Generate or independently replay the fixed Lander–Parkin computation."""

import argparse
from collections import defaultdict
from hashlib import sha256
from itertools import combinations_with_replacement
import json
from pathlib import Path
import sys

BOUND = 144
INPUT = {"exponent": 5, "terms": 4, "bound": BOUND}
PUBLISHED = (27, 84, 110, 133, 144)
PROBLEM = "EulerSumOfPowers.eulers_sum_of_powers_conjecture"
LEAN = ("https://github.com/google-deepmind/formal-conjectures/blob/"
        "9097e2f90e66d2f6244209cb1c07f7120d17ec53/"
        "FormalConjectures/Wikipedia/EulerSumOfPowers.lean")
SOURCE = {
    "authors": ["L. J. Lander", "T. R. Parkin"],
    "year": 1966,
    "title": "Counterexample to Euler's conjecture on sums of like powers",
    "url": "https://doi.org/10.1090/S0002-9904-1966-11654-3",
    "catalog": LEAN + "#L39-L41",
    "formal": LEAN + "#L53-L61",
}


def digest(obj):
    raw = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return sha256(raw.encode("ascii")).hexdigest()


def document(witness, coverage):
    """Shared publication format. The two searches construct their own evidence."""
    data = {
        "schema": 1,
        "method": "certified-computation",
        "problem": PROBLEM,
        "title": "Four fifth powers equal a fifth power",
        "statement": "Among positive integers a ≤ b ≤ c ≤ d < t ≤ 144, "
                     "a^5 + b^5 + c^5 + d^5 = t^5 has exactly one solution.",
        "scope": "The linked catalog question requires k ≥ 6. This example only treats k = 5. "
                 "Uniqueness is up to permutation and only through target 144.",
        "source": SOURCE,
        "input": INPUT,
        "witness": witness,
        "coverage": coverage,
        "input_sha256": digest(INPUT),
        "checker_sha256": sha256(Path(__file__).read_bytes()).hexdigest(),
    }
    data["certificate_sha256"] = digest(data)
    return (json.dumps(data, sort_keys=True, indent=2, ensure_ascii=True) + "\n").encode("ascii")


def generate():
    """Index a^5 + b^5, then look up t^5 - d^5 - c^5 for every c <= d < t."""
    powers = [x**5 for x in range(BOUND + 1)]
    sums = defaultdict(list)
    for b in range(1, BOUND):
        for a in range(1, b + 1):
            sums[powers[a] + powers[b]].append((a, b))

    found = []
    for t in range(1, BOUND + 1):
        for d in range(1, t):
            rest = powers[t] - powers[d]
            for c in range(1, d + 1):
                for a, b in sums.get(rest - powers[c], ()):
                    if b <= c:
                        found.append((a, b, c, d, t))

    if found != [PUBLISHED]:
        raise ValueError("pair search disagrees with the published example")
    *bases, target = found[0]
    terms = [powers[x] for x in bases]
    witness = dict(bases=bases, target=target, powers=terms, total=sum(terms))
    coverage = dict(targets=BOUND, pairs=sum(map(len, sums.values())), solutions=len(found))
    return document(witness, coverage)


def replay():
    """Instead index t^5 - d^5, then enumerate every sorted triple a, b, c."""
    fifth = {x: x * x * x * x * x for x in range(1, 145)}
    differences = defaultdict(list)
    count = 0
    for t in fifth:
        for d in range(1, t):
            differences[fifth[t] - fifth[d]].append((d, t))
            count += 1

    matches = []
    triples = 0
    for a, b, c in combinations_with_replacement(range(1, 144), 3):
        triples += 1
        subtotal = fifth[a] + fifth[b] + fifth[c]
        for d, t in differences.get(subtotal, ()):
            if c <= d:
                matches.append((a, b, c, d, t))

    if count != 10_296 or triples != 497_640:
        raise ValueError("incomplete coverage")
    if len(matches) != 1:
        raise ValueError("unexpected solution count")
    a, b, c, d, t = matches[0]
    if not (1 <= a <= b <= c <= d < t <= 144 and
            fifth[a] + fifth[b] + fifth[c] + fifth[d] == fifth[t]):
        raise ValueError("invalid witness")
    witness = dict(bases=[a, b, c, d], target=t, powers=[fifth[a], fifth[b], fifth[c], fifth[d]],
                   total=fifth[t])
    coverage = dict(targets=len(fifth), pairs=count, solutions=len(matches))
    return document(witness, coverage)


def check(path):
    # A fixed, deterministic file permits exact comparison without interpreting input.
    expected = replay()
    with path.open("rb") as stream:
        if stream.read(len(expected) + 1) != expected:
            raise ValueError("certificate differs from independent replay, source or encoding")
    return sha256(expected).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--generate", action="store_true", help="write the generated JSON to stdout")
    mode.add_argument("--check", type=Path, metavar="FILE", help="replay and compare exact bytes")
    args = parser.parse_args()
    if args.generate:
        sys.stdout.buffer.write(generate())
    else:
        file_hash = check(args.check)
        print("One solution up to permutation for 1 <= t <= 144. File SHA-256", file_hash)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit(f"Certificate: {error}")
