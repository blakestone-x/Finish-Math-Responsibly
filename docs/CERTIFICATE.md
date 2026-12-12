# Four fifth powers equal a fifth power

L. J. Lander and T. R. Parkin [published this example in 1966](https://doi.org/10.1090/S0002-9904-1966-11654-3), in the *Bulletin of the American Mathematical Society* **72**, p. 1079. Their [one-page note](https://marktomforde.com/academic/miscellaneous/images/ShortestPaper.pdf) reports a search on a CDC 6600. The computation below reproduces the result.

$$
27^5+84^5+110^5+133^5=144^5=61\,917\,364\,224.
$$

For $k>2$, Euler conjectured that a sum of $n>1$ positive $k$-th powers can equal a $k$-th power only if $n\ge k$. The equality alone refutes that assertion since $4<5$.

**The catalog asks a different question.** The [source snapshot from 12 December 2026](https://github.com/lefttosolve2/open-math-agents/blob/7bb8aa927f952f2e33dafa3729f22798822c14e9/data/catalog.json) links to a [pinned declaration](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/Wikipedia/EulerSumOfPowers.lean#L39-L41) indexed as `EulerSumOfPowers.eulers_sum_of_powers_conjecture`. It assumes $5<k$. The same file has a [separate proof for exponent five](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/Wikipedia/EulerSumOfPowers.lean#L53-L61). These links document the distinction. This replay runs neither Lean declaration, makes no claim for $k\ge6$ and changes no review or catalog status.

## What the search proves

The only positive integer solution with $a\le b\le c\le d<t\le144$ to

$$
a^5+b^5+c^5+d^5=t^5
$$

is $(27,84,110,133,144)$. Thus **144 is the least possible target** for four positive fifth powers, and its representation is unique up to permutation. Repeated bases are allowed. Sorting loses no solution, since addition is commutative. Each summand is strictly less than the total, so monotonicity gives $d<t$. The displayed witness makes every smaller target part of a finite search. There is no global uniqueness claim. Doubling every base and the target already gives a solution at 288.

## Reproduce offline

Use Python 3.10 or later from a trusted checkout with LF line endings. No third-party packages or network access are needed.

```sh
python3 -I tools/euler.py --check dist/certificate.json
python3 -I tools/euler.py --generate | cmp - dist/certificate.json
python3 -m unittest discover -s tests -p test_euler.py
```

The [checker](../tools/euler.py) reconstructs the [certificate](../dist/certificate.json) without calling the generator or using its published tuple as a search input. It compares the entire file byte for byte, then prints the file's SHA-256. The second command regenerates the file by a different method. The [tests](../tests/test_euler.py) cover incomplete enumeration, changed claims with freshly computed hashes, duplicate keys and extra or truncated bytes.

## Audit the search

- **Generator.** Store all pairs $1\le a\le b\le143$ by the value of $a^5+b^5$. For each $1\le c\le d<t\le144$, retrieve all pairs at $t^5-d^5-c^5$ and keep those with $b\le c$.
- **Checker.** Store all pairs $1\le d<t\le144$ by the difference $t^5-d^5$. Enumerate all $\binom{145}{3}=497\,640$ nondecreasing triples from 1 through 143. Retrieve every pair at $a^5+b^5+c^5$ and keep those with $c\le d$. The checker uses repeated multiplication for fifth powers and checks the resulting equality directly.

Both tables hold $\binom{144}{2}=10\,296$ pairs. Each key stores a list so equal sums or differences cannot discard a candidate. In each search the lookup equation is equivalent to the target equality. Every sorted solution supplies exactly one split into the enumerated parts, and the boundary comparison excludes out-of-order joins. Python integers are exact throughout.

### Check by direct enumeration in a second language

This standalone JavaScript program runs in Node.js with BigInt support. It tests all $\binom{146}{4}=18\,163\,860$ sorted quadruples directly against the set of possible targets. It reads no project files.

```sh
node <<'JS'
const p = Array.from({length: 145}, (_, i) => BigInt(i) ** 5n)
const targets = new Map(p.slice(1).map((value, i) => [value, i + 1]))
const solutions = []
let cases = 0
for (let a = 1; a < 144; a++)
  for (let b = a; b < 144; b++)
    for (let c = b; c < 144; c++)
      for (let d = c; d < 144; d++) {
        cases++
        const t = targets.get(p[a] + p[b] + p[c] + p[d])
        if (t !== undefined) solutions.push([a, b, c, d, t])
      }
console.log(cases, JSON.stringify(solutions))
JS
```

The expected output is `18163860 [[27,84,110,133,144]]`.

## Integrity and trust

In schema 1, `input_sha256` hashes the `input` object. The `checker_sha256` field hashes the exact bytes of `tools/euler.py`, including the generator. The `certificate_sha256` field hashes the whole object with only that field removed. Object hashes use Python's ASCII JSON serialization with sorted keys, separators `(",", ":")` and no final newline. The distributed file uses two-space indentation and one final LF, so its file hash differs from the embedded digest.

The certificate is a fixed witness and a reproducible summary. Minimality and bounded uniqueness depend on exhaustive replay. The hashes identify content. Anyone can recompute them. Trust includes the correspondence of the code to the mathematical statement, the runtime and the host. The Python searches share the format and metadata. AI assisted with the implementations and exposition. There is no independent human sign-off, formal verification of the search algorithms or claim to a new discovery.

[Lean example](FORMAL.md) · [Ramsey certificate](COMPUTATION.md) · [Attribution](ATTRIBUTION.md)
