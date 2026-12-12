# Replaying a Lean proof

For every type and every finite list over it, reversing the list twice gives the original list. This is a known result, also available as [List.reverse_reverse in Lean core](https://github.com/leanprover/lean4/blob/6caaee842e9495688c1567e78c0e68dbb96942aa/src/Init/Data/List/Lemmas.lean). The example demonstrates a reproducible check. It earns no discovery credit and changes no review or problem status.

[Target.lean](../formal/Target.lean) defines the required proposition separately from [Proof.lean](../formal/Proof.lean). The proof generalizes to a second list serving as the accumulator. Moving one head onto that list reduces the goal to the induction hypothesis on the tail. Starting with an empty accumulator gives the result. [Check.lean](../formal/Check.lean) requires a proof of the exact target and asks Lean for all axioms used by that declaration. The target and proof were prepared in the same AI-assisted project. Independent human statement review remains necessary for any submission.

## Reproduce the run

The [first successful job](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/runs/49029679069/job/150810429103) used [this project commit](https://github.com/blakestone-x/Finish-Math-Responsibly/commit/f80ff0c81f2f1ea7b9341771b8c672dc361de1ef). The [saved receipt](../formal/receipt.json) is the JSON after `FMR_LEAN_RECEIPT` in that job. Its complete proof output was

```text
'fmrChecked' does not depend on any axioms
```

Use a trusted checkout and Python 3.10+. To check the receipt against the pinned inputs and expected output without running Lean, run this from the project root.

```sh
python3 -I tools/formal.py --check formal/receipt.json
```

Anyone can construct matching JSON. Check the run URL, repository, source commit, workflow and conclusion independently, or repeat the computation. On x86-64 Linux with curl, GNU tar and zstd, run the following in a fresh shell from the project root. The archive checksum was observed on the first download from Lean's official release in the linked job. It pins subsequent downloads and relies on the authenticity of that initial release.

```sh
set -eu
work=$(mktemp -d)
curl -fLsS --proto '=https' https://github.com/leanprover/lean4/releases/download/v4.19.0/lean-4.19.0-linux.tar.zst -o "$work/lean.tar.zst"
echo "6fe3ce97a58f44e2b3567d455b994eacec5bfe9ae7774f2a573444480ba813fe  $work/lean.tar.zst" | sha256sum --check
tar --zstd -xf "$work/lean.tar.zst" -C "$work"
export PATH="$work/lean-4.19.0-linux/bin:$PATH"
python3 -I tools/formal.py --replay
python3 -I tools/formal.py --check build/lean/receipt.json
cmp formal/receipt.json build/lean/receipt.json
```

An existing installation of the same release with its real `lean` binary on PATH also works. The harness checks the short version and full compiler Git revision. It reads only the pinned [manifest](../formal/manifest.json) and its fixed inputs, joining Target, Proof and Check in that order with one extra newline between files in a fresh directory. It runs `lean Replay.lean` with a 90-second limit. Any changed input, unexpected diagnostic, nonzero exit or additional axiom fails the run. There are no extra hypotheses, external packages, permitted axioms or placeholders. Trust still includes the Lean kernel, elaborator, bundled Init, compiler distribution, host and harness.

The [workflow](../.github/workflows/lean.yml) runs on relevant main branch pushes and manual dispatch on main. It retains the receipt as the `lean-replay` artifact for up to 30 days. Checkouts have read-only permissions and do not retain credentials. Maintainers must review any change to the pins or workflow before merging. Run offline harness tests with `python3 -m unittest discover -s tests -p test_formal.py`. Tests use simulated Lean output. The schema test additionally requires the Python jsonschema package with Draft 2020-12 support.

## Evidence for other proofs

The [manifest schema](../formal/manifest.schema.json) describes data for reviewers. Automated replay accepts only the fixed list example, [Euler counterexample](EULER-LEAN.md) and [Mathlib prime theorem](MATHLIB.md). The schema cannot certify proofs. For external work publish immutable source links, the manifest, the full transcript and its hash, the observed axiom list, compiler identity, exit status and reviewer instructions. Bind the statement and artifact hashes to the exact bytes under [review](REVIEWS.md). Hash the independent checking harness separately. Record the allowed axioms up front, describe the trust boundary and reconcile every observed assumption. Reject placeholders.

| Method | Additional evidence |
| --- | --- |
| Lean core | Give the release, full Git revision, target and axiom report. Check that all imports come from the pinned distribution. |
| Lean with Mathlib | Include the exact mathlib revision, transitive dependencies and SHA-256 of the Lake manifest. Audit build hooks, imported binaries and additional axioms. |
| Certified computation | Bind the input, certificate and checker by hash. Provide the checker soundness argument and explain exhaustive coverage, arithmetic bounds and rounding where applicable. Recheck the certificate independently. |
| Other proof assistant | Name the system, release, revision, dependency graph, kernel checking command, trusted extensions and the equivalent assumption and incomplete-proof reports. |

Never paste commands from an external manifest into a privileged environment. Lean files and build scripts can execute code. Review external submissions in a disposable isolated environment with no credentials, network or host mounts and with resource limits. Prepare trusted dependencies separately. Compare with an independently prepared target and use an independent kernel checker where available. See [Lean's proof validation guidance](https://lean-lang.org/doc/reference/latest/ValidatingProofs/). The temporary directory in this demonstration provides no security isolation.
