#!/usr/bin/env python3
"""Verify the fixed R(3,3) certificate as data using only the Python standard library."""
import argparse
import hashlib
from itertools import combinations, product
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "formal/ramsey"
CERTIFICATE = EXAMPLE / "certificate.txt"
SUMMARY = ROOT / "dist/computation.json"
SIZE = 11 + 256 * 129


def check(data):
    """Return the number of upper-bound colorings verified, or raise ValueError."""
    if len(data) != SIZE or not data.endswith(b"\n"):
        raise ValueError("incorrect certificate size or missing final newline")
    lower, *rows = data[:-1].split(b"\n")
    if len(lower) != 10 or set(lower) - set(b"01"):
        raise ValueError("expected ten binary edge colors on five vertices")
    if len(rows) != 256 or any(len(row) != 128 for row in rows):
        raise ValueError("expected 256 rows of 128 witnesses")
    colors = dict(zip(combinations(range(5), 2), lower, strict=True))
    for vertices in combinations(range(5), 3):
        if len({colors[edge] for edge in combinations(vertices, 2)}) == 1:
            raise ValueError(f"monochromatic triangle {vertices} invalidates lower bound")

    edges = list(combinations(range(6), 2))
    triples = dict(zip(b"ABCDEFGHIJKLMNOPQRST", combinations(range(6), 3), strict=True))
    checked = 0
    for coloring, witness in zip(product((0, 1), repeat=15), b"".join(rows), strict=True):
        if witness not in triples:
            raise ValueError(f"unknown triangle at coloring {checked}")
        colors = dict(zip(edges, coloring, strict=True))
        i, j, k = triples[witness]
        if not colors[i, j] == colors[i, k] == colors[j, k]:
            raise ValueError(f"invalid triangle {(i, j, k)} at coloring {checked}")
        checked += 1
    return checked


def summary(path=CERTIFICATE):
    with path.open("rb") as stream:
        data = stream.read(SIZE + 1)
    checked = check(data)
    return {
        "theorem": "R(3,3) = 6",
        "method": "Exhaustive certificate check for a known theorem",
        "scope": "Every two-coloring of the 15 edges on six vertices, plus a five-vertex counterexample.",
        "assumptions": "Trust the checker, Python runtime and host. Only exact integer operations are used.",
        "checked": checked,
        "fingerprint": hashlib.sha256(data).hexdigest(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("certificate", nargs="?", type=Path, default=CERTIFICATE)
    parser.add_argument("--publish", action="store_true", help="refresh the bundled example summary")
    args = parser.parse_args()
    if args.publish and args.certificate != CERTIFICATE:
        parser.error("only the bundled example can update the summary")
    output = json.dumps(summary(args.certificate), indent=2) + "\n"
    if args.publish:
        SUMMARY.write_bytes(output.encode())
    print(output, end="")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        sys.exit(f"Certificate rejected: {error}")
