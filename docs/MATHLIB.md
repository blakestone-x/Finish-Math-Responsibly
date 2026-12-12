# Replaying the infinitude of primes with Mathlib

The [target](../formal/mathlib/Target.lean) quantifies over every natural bound. The [proof](../formal/mathlib/Proof.lean) applies Mathlib’s theorem directly. A [third file](../formal/mathlib/Check.lean) checks the target and prints its dependencies. See the [mathematics and credit](PRIMES.md) before transferring any conclusion to a different conjecture.

[Run one](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/runs/49032633253/job/150820005875) and [run two](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/runs/49032633253/job/150820005635) used fresh GitHub runners at [project commit aa5a075](https://github.com/blakestone-x/Finish-Math-Responsibly/tree/aa5a075a75d947917c655cd9d2958c17e35a8196). Both checked the same Mathlib module from source against cached dependencies. Both produced the [same receipt](../dist/prime-lean.json), including the following Lean report.

```text
'primeChecked' depends on axioms: [propext, Classical.choice, Quot.sound]
```

These are propositional extensionality, classical choice and quotient soundness. They are admitted explicitly by this replay policy. The recorded proof contains no reported placeholder axiom. A shared compiler, build pipeline and cache limit what two identical runs can establish. A separate organization should check the dependencies and repeat the work independently.

## Reproduce the check

Use a trusted checkout and an expendable x86-64 Linux environment with no private credentials. Follow the [Lean installation instructions](FORMAL.md#reproduce-the-run) through the PATH export for Lean 4.19.0. The following steps fetch [Mathlib at its pinned revision](https://github.com/leanprover-community/mathlib4/tree/c44e0c8ee63ca166450922a373c7409c5d26b00b), use its Lake configuration and download compiled dependencies. Audit those inputs before execution. Start at the project root.

```sh
set -euo pipefail
work=$(mktemp -d)
git init -q "$work/mathlib"
(
  cd "$work/mathlib"
  git fetch --no-tags --depth=1 https://github.com/leanprover-community/mathlib4.git c44e0c8ee63ca166450922a373c7409c5d26b00b
  git checkout --detach FETCH_HEAD
  echo '5c6421b650bc87a2427a892a39e5522dc44543ca4ac1bd6e9f08d536c044a752  lake-manifest.json' | sha256sum --check
  echo '71b16dbbeb8d3d459ee906003f5404eef62a5435e3cd1b154824ecc08155a321  lakefile.lean' | sha256sum --check
  lake exe cache get Mathlib/Data/Nat/Prime/Infinite.lean
)
python3 -I tools/mathlib_replay.py --replay "$work/mathlib" | tee "$work/primes.log"
sed -n 's/^FMR_MATHLIB_RECEIPT //p' "$work/primes.log" > "$work/observed.json"
cmp "$work/observed.json" dist/prime-lean.json
```

The [harness](../tools/mathlib_replay.py) verifies file pins, compiler revision and eight package revisions. It removes the cached target module, recompiles the original file and typechecks the combined project files. The current harness also requires a newly created, regular, nonempty module. Inspect the [workflow](../.github/workflows/mathlib.yml) and original commit for the exact code used by each job. If the cache or a dependency is unavailable, the run is incomplete. Never silently change the compiler or dependency versions.

This is a fixed educational replay. It depends on Lean, the imported environment, the Mathlib cache, Lake, the developer tools, the host and the checking script. A Git revision check cannot detect every modification to a build directory. The browser compares the receipt bytes to a published digest. No human review, credit decision or catalog resolution follows automatically.
