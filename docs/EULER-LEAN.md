# A Lean proof of the fifth-power counterexample

L. J. Lander and T. R. Parkin [published this equality in 1966](https://doi.org/10.1090/S0002-9904-1966-11654-3).

$$
27^5 + 84^5 + 110^5 + 133^5 = 144^5.
$$

Euler’s assertion at exponent five says that if a sum of more than one positive integer fifth power equals a positive integer fifth power, then there must be at least five summands. The restriction to more than one summand excludes the trivial identity $t^5=t^5$. The displayed example has exactly four summands, so it refutes the assertion.

**Scope.** The [catalog declaration](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/Wikipedia/EulerSumOfPowers.lean#L39-L41) assumes $5 < k$. This proof gives no conclusion for those exponents. Minimality of 144 and uniqueness through 144 are separate [bounded search results](CERTIFICATE.md). This AI-assisted formalization of a known example confers no discovery credit or independent human review.

## What Lean checked

The [successful job](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/runs/49032633349/job/150820006256) checked out [commit aa5a075a75d947917c655cd9d2958c17e35a8196](https://github.com/blakestone-x/Finish-Math-Responsibly/commit/aa5a075a75d947917c655cd9d2958c17e35a8196). The [workflow](https://github.com/blakestone-x/Finish-Math-Responsibly/blob/aa5a075a75d947917c655cd9d2958c17e35a8196/.github/workflows/lean.yml) used Lean 4.19.0 from [compiler revision 6caaee842e9495688c1567e78c0e68dbb96942aa](https://github.com/leanprover/lean4/commit/6caaee842e9495688c1567e78c0e68dbb96942aa).

1. [Target.lean](https://github.com/blakestone-x/Finish-Math-Responsibly/blob/aa5a075a75d947917c655cd9d2958c17e35a8196/formal/euler/Target.lean) defines the universal assertion over lists of natural numbers. It requires every entry and the target to be positive. A left fold computes the sum. The required proposition combines the numerical identity and the negation of the assertion.
2. [Proof.lean](https://github.com/blakestone-x/Finish-Math-Responsibly/blob/aa5a075a75d947917c655cd9d2958c17e35a8196/formal/euler/Proof.lean) proves the identity by reduction with `rfl`. Applying the assertion to the four entries and 144 would imply $5 \le 4$, which Lean refutes by decidable arithmetic.
3. [Check.lean](https://github.com/blakestone-x/Finish-Math-Responsibly/blob/aa5a075a75d947917c655cd9d2958c17e35a8196/formal/euler/Check.lean) requires the combined proposition and asks for its axiom dependencies. The complete proof output was

```text
'eulerChecked' does not depend on any axioms
```

The [saved receipt](../dist/euler-lean.json) is the JSON following `FMR_EULER_RECEIPT` in the job log, with one final LF. Its SHA-256 is `6ef8f7667c965a74ffc7e5328ae8c9e9f48eeffc683f1a6d7502921095583644`. The job’s downloadable artifact covers the list theorem. The Euler receipt came from the log.

## Repeat the check

Use a trusted checkout containing the saved receipt, Python 3.10 or later and the pinned Lean binary on PATH. The [compiler setup](FORMAL.md#reproduce-the-run) gives the download and SHA-256 check for x86-64 Linux. Follow those steps through the PATH export. From the repository root, run these commands in Bash.

```bash
set -euo pipefail
work=$(mktemp -d)
python3 -I tools/euler_lean.py --replay | tee "$work/run.log"
sed -n 's/^FMR_EULER_RECEIPT //p' "$work/run.log" > "$work/receipt.json"
cmp dist/euler-lean.json "$work/receipt.json"
```

The [replay harness](https://github.com/blakestone-x/Finish-Math-Responsibly/blob/aa5a075a75d947917c655cd9d2958c17e35a8196/tools/euler_lean.py) verifies all three source hashes and concatenates the files in the order above, with one extra newline between them. In a fresh directory it checks the compiler version and full revision and runs `lean Euler.lean`. It rejects extra diagnostics, unexpected output and nonzero exits. Without `--replay` it checks source hashes only. The [offline tests](../tests/test_euler_lean.py) use simulated compiler responses.

The proof uses Lean core without additional packages, proof placeholders or native evaluation shortcuts. The trust boundary includes the compiler distribution, elaborator, kernel, bundled definitions, replay harness and host. A digest identifies bytes. To assess provenance inspect the job and pinned source, and to assess statement correspondence read the target independently.
