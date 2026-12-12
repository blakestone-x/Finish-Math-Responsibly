# A finite certificate for R(3,3) = 6

Choose six people. Color every pair red or blue. Some three people have all three pairs the same color. Five people can avoid that outcome. This [known theorem](../formal/ramsey/statement.txt) demonstrates how to check an exhaustive argument offline. It earns no discovery credit and leaves the review ledger unchanged.

## Replay

From a trusted checkout with Python 3.10 or later, use the standard library alone.

```sh
python3 -I tools/certificate.py
python3 -m unittest discover -s tests -p test_certificate.py
```

The first command checks the [certificate](../formal/ramsey/certificate.txt) and prints the [summary](../dist/computation.json). Its fingerprint is the SHA-256 of the exact certificate bytes. The count of 32,768 refers to the upper bound. The lower bound is checked separately. The [manifest](../formal/ramsey/manifest.json) pins the input statement, certificate and checker and records the [CPython reference release](https://github.com/python/cpython/commit/2c2462afc5d978d31f3d073001fc202d269917ff). The theorem's parameters are fixed in the checker.

To regenerate the same bytes independently of the checking step, use the bundled [generator](../formal/ramsey/generate.py).

```sh
work=$(mktemp -d)
python3 -I formal/ramsey/generate.py > "$work/rebuilt.txt"
python3 -I tools/certificate.py "$work/rebuilt.txt"
cmp "$work/rebuilt.txt" formal/ramsey/certificate.txt
```

The generator uses bit masks to select the first valid witness. The [checker](../tools/certificate.py) only reads data. It enumerates color tuples directly and accepts any valid witness. No generator code runs during checking. Maintainers can refresh the summary with `python3 -I tools/certificate.py --publish` after checking the bundled example.

## How to audit the argument

Label vertices from zero. List unordered pairs in lexicographic order, always smaller vertex first. Use one bit per pair. The first pair is the leftmost bit.

**Lower bound.** The first line, `1001100101`, colors the ten edges of the complete graph on five vertices. The edges of color 1 form the cycle 0–1–2–3–4–0. The remaining edges form another five-cycle. Neither contains a triangle. The checker examines all ten triples explicitly. Restricting the coloring to fewer vertices cannot create a triangle, so the least forcing size must be at least six.

**Upper bound.** The 15 pairs on six vertices give exactly 2¹⁵ binary colorings. The remaining 256 lines each contain 128 letters. Read them in row order, starting at offset zero. Offset *k* corresponds to the 15-bit binary expansion of *k* padded with leading zeros. Letters A through T name the 20 increasing vertex triples in lexicographic order. For example, A names (0,1,2) and T names (3,4,5). At offset 512 only edge (1,2) has color 1, so A fails while B, the triple (0,1,3), works.

The checker requires exactly one letter for every coloring and verifies equality of all three edge colors on its specified triple. Each tuple occurs once by construction. There is no symmetry reduction, random sampling or floating-point arithmetic. Together the bounds force equality.

This is a computational proof with a small auditable checker. Its soundness depends on the mapping from the statement to the code, the Python runtime and the host. The checker itself has no proof of correctness in a proof assistant. AI assisted with the code and explanation. A reviewer can independently implement the format above or check the upper bound by hand. At any vertex at least three of its five incident edges share a color. If any pair among those three neighbors has that color it completes a triangle with the chosen vertex. Otherwise the three neighbors form a triangle of the opposite color.
