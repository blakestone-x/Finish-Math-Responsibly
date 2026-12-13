# Inspecting Lean and Mathlib evidence

[The offline checker](../tools/attestation.py) answers a limited question. Do the supplied files, dependency pins, target comparison, axiom disclosures and reported outcome agree? Its only successful result is `"result": "structure-only"`, with `"executed": false` and `"verified": false`. It never runs Lean, Lake or submitted commands, imports submitted code, follows links, downloads dependencies, or writes to the ledger.

A complete packet can still be fabricated. The checker cannot establish source equivalence, reviewer independence, dependency provenance, transcript authenticity or proof validity. Use the [review process](REVIEWS.md) and [Lean's validation guidance](https://lean-lang.org/doc/reference/latest/ValidatingProofs/) for those decisions.

## Use a trusted checkout

Use Python 3.10+ on Linux or macOS with a separate, static directory of evidence files. Set `EVIDENCE` to that directory. Only the Python standard library is needed.

```sh
python3 -I tools/attestation.py --check "$EVIDENCE"
```

The default local policy permits **no axioms**. A reviewer who has independently considered an axiom may add `--allow-axiom` for it. The only supported names are `propext`, `Classical.choice` and `Quot.sound`. For example, when the reviewer accepts propositional extensionality and has the two exact SHA-256 values from the original submission, run

```sh
python3 -I tools/attestation.py --check "$EVIDENCE" \
  --allow-axiom propext \
  --statement-sha256 "$STATEMENT_SHA256" \
  --artifact-sha256 "$ARTIFACT_SHA256"
```

Obtain both digests independently of this packet. Supplying just one, or a different pair, fails. Without manual pins or a ledger comparison, `submission_hashes_compared` is false. The output includes separate digests of the manifest, evidence, target and proof. A nonzero exit requests investigation. Unsupported formats can also cause rejection.

## Match a recorded claim

Use this mode when the submission itself pins the exact bytes of `Target.lean` and `Proof.lean`. A manuscript PDF or a different formalization needs its own comparison. Get the original submission digest from the public receipt, the claim ID in `FMR-N` form from its issue and the current round from the history. Use a trusted ledger from outside the packet. Keep the manual hash options separate.

```sh
python3 -I tools/attestation.py --check "$EVIDENCE" \
  --ledger ledger/events.jsonl --claim "$CLAIM" \
  --round "$ROUND" --submission "$SUBMISSION_SHA256"
```

The checker reads one regular ledger file up to 4 MiB and replays the entire history offline. It checks the exact problem ID, statement digest and artifact digest against the **same claim**. A reopened claim retains its submission digest and requires the new round. An invalid later event, even for another claim, stops the comparison.

Keep the `binding` object with the packet digests. It records the ledger SHA-256, issue ID, problem, round, submission digest and replayed claim status. A successful comparison can describe a challenged or retracted claim. It only tells you which record the files match. The checker leaves `receipts_authenticated`, `executed` and `verified` false. Check the ledger's origin and freshness, catalog membership, original source and mathematical correspondence separately. Neither the transcript nor reviewer identities can be authenticated from local files alone.

## Prepare the packet

The checker reads eight fixed regular files. Use UTF-8 text, LF endings and at most 4 MiB per file. No submitted file paths are interpreted. Keep the checker and its interpreter outside the evidence directory.

| File | Required content |
| --- | --- |
| `manifest.json` | The [version 1 manifest](../formal/manifest.schema.json) with `method` set to `lean-mathlib` and the restrictions below. |
| `evidence.json` | The [version 1 evidence record](../formal/evidence.schema.json) with the recorded outcome, correspondence and axiom disclosures. |
| `lean-toolchain` | The manifest's exact `leanprover/lean4:v4.MINOR.PATCH` release and one final LF. |
| `lake-manifest.json` | A [Lake](https://lean-lang.org/doc/reference/latest/Build-Tools-and-Distribution/Lake/) version 1 lockfile. Include every resolved Git package, including transitive packages. |
| `Target.lean` | Independently prepared target. Declare `def TargetName : Prop :=` at the start of a line. Place imports here. |
| `Proof.lean` | Proof with `theorem ProofName` or `lemma ProofName` at the start of a line. |
| `Check.lean` | Exactly the two lines below, with the actual declaration names and a final LF. |
| `transcript.txt` | The complete, unedited Lean output for this check. This narrow format expects just the axiom report and a final LF. |

```lean
theorem CheckedName : TargetName := ProofName
#print axioms CheckedName
```

Use three distinct simple identifiers of up to 128 ASCII characters. The wrapper requires a proof of the independently named proposition. The checker compares this syntax literally. Only an actual proof assistant run can type-check it. The format supports a single closed proposition with explicit quantification. Namespaces in the wrapper, universe annotations and custom comparison programs require separate review.

### Manifest checks

- Record `CheckedName` as `theorem`. Set `command` to the literal text `lake env lean Replay.lean`. This describes the claimed run. Never execute a command merely because it appears in a packet.
- Use SHA-256 of the exact bytes of `Target.lean`, `Proof.lean`, `Check.lean` and `lake-manifest.json` for `statement_sha256`, `artifact_sha256`, `check_sha256` and `lockfile_sha256`, respectively. Hashes use lowercase hexadecimal.
- Record the compiler's full Git revision. List each locked package exactly once with its name and full revision. The checker compares the entire set with the lockfile's `packages` array. Each entry must have `type` equal to `git`, an HTTPS origin and a resolved `rev` of 40 or 64 lowercase hex digits. The all-zero object ID is invalid. The `mathlib` entry must point to [Mathlib](https://github.com/leanprover-community/mathlib4). Lake's `inputRev` may describe the original request. Only the resolved `rev` counts as a pin. Review the package graph independently for omitted dependencies and overrides.
- Set `assumptions` and `placeholders` to empty arrays. Put mathematical hypotheses in the target. List actual trust dependencies in `trust`, including the kernel, elaborator, imports, build tools and host. Give each permitted axiom once in `allowed_axioms`. This format requires exact agreement with reported usage.

### Evidence checks

- Record `schema` as 1, an integer `exit_code` of 0, an empty `placeholders` array and the same `theorem`, `toolchain` and `revision` as the manifest. Hash the exact manifest and transcript as `manifest_sha256` and `transcript_sha256`. Compute `replay_sha256` over the exact bytes of Target, Proof and Check in that order, with **one additional LF** between adjacent files. Preserve existing final newlines.
- In `correspondence` give the catalog `problem` ID, original `source` URL, independent comparison `report` URL, `target` and `proof` names, and the two matching statement and artifact digests. Record `independently_prepared` as true only when justified. Use at least 40 characters in `analysis` to explain how the domains, definitions, quantifiers, hypotheses and conclusion correspond. The checker cannot determine whether that explanation is correct.
- In `axioms` give an array of entries in report order. Each entry needs `name`, `reason` of at least 20 characters explaining its acceptance and an HTTPS `report` link. The names must match the declared set, the transcript and the operator's local permissions. For an axiom-free report use an empty array.
- The two supported transcript forms are `'CheckedName' does not depend on any axioms` and `'CheckedName' depends on axioms: [name1, name2]` with the actual names. Any additional output, including warnings, fails this format. Preserve the original logs for investigation.

The checker rejects duplicate JSON keys, unexpected manifest or evidence fields, common placeholder tokens such as `sorry`, `admit` and `sorryAx`, explicit axiom declarations and certain extra trust mechanisms such as `native_decide`. Its conservative text scan includes comments. Macros, imports, aliases and fabricated data can defeat text checks. Keep untrusted proof replay in a separate disposable environment following the [formal review guidance](FORMAL.md).

Run `python3 -m unittest discover -s tests -p test_attestation.py` for the [offline tests](../tests/test_attestation.py). They build synthetic parser inputs in temporary directories and never run Lean. Schema tests additionally use the optional `jsonschema` package. AI assisted with this checker, its tests and documentation.
