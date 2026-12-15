# Compare a manuscript with a problem statement

Read the original statement and manuscript side by side. The [offline checker](../tools/scope.py) links your assessment to those exact bytes. **Even an `exact` finding grants no approval.**

## Prepare and check a report

Open **Compare statements** under **Review and credit** on a file page. **Copy edit JSON** provides the path, edit commit, digest and size to compare with the generated `edit` field. Use [File history](MATH-ARCHIVE.md#verify-an-earlier-version) to find the exact path and full edit commit. Replace the example values below with your catalog ID, local copies, edit details and the statement's permanent HTTPS URL. Run these Bash commands from a trusted checkout with both catalog and archive in `dist`.

```bash
common=(--dist dist --problem 'YOUR-PROBLEM-ID' --path 'folder/file.md'
        --statement statement.txt --source 'https://example.org/v1/statement.txt')
edit='FULL-EDIT-COMMIT'
python3 -I tools/scope.py prepare "${common[@]}" --commit "$edit" \
  --artifact manuscript-1.md > report-1.json
```

Check the parent and variant in `target`. When `sourceMismatch` is true, `--source` rejects the known incorrect catalog URL. Consult `recommendedReference` and verify the source yourself.

Keep the generated fields, including `edit`, `statement_sha256` and `previous` (initially `null`). Complete the JSON template with one printable line per value. Explain any uncertainty in words. Placeholders such as `TBD` fail the check. Each explanation needs a letter or number, with at least 40 characters across the four explanations. These checks cannot judge the quality of the reasoning.

- Enter your GitHub login without `@` in `reviewer`. Describe any AI assistance in `ai` or write `none`.
- In `domains`, compare the objects, definitions and quantifiers. In `hypotheses`, identify assumptions, exclusions and boundary cases.
- In `conclusion`, explain what each statement asserts and which implications hold. Record gaps and unchecked cases in `limitations`.
- Set `finding` to `exact` for equivalent statements, `partial` for part of the target, `mismatch` for a different question or `uncertain` if you cannot tell.

```bash
python3 -I tools/scope.py check "${common[@]}" --commit "$edit" \
  --entry report-1.json manuscript-1.md
```

## Update a comparison

Keep each report and manuscript unchanged. For a later edit, pass every earlier pair to `prepare`, oldest first. For a correction to the same edit, reuse its commit and manuscript. Complete the new report before running `check`.

```bash
next='FULL-LATER-EDIT-COMMIT'
python3 -I tools/scope.py prepare "${common[@]}" --commit "$next" \
  --entry report-1.json manuscript-1.md --artifact manuscript-2.md > report-2.json
# Fill in report-2.json before continuing.
python3 -I tools/scope.py check "${common[@]}" --commit "$next" \
  --entry report-1.json manuscript-1.md --entry report-2.json manuscript-2.md
```

`prepare` sets `previous` to the SHA-256 of the preceding report, including whitespace. Keep the same reviewer, problem formulation, statement, source and archive path throughout. Never go back to an earlier edit or repeat an identical report. The final entry must match the requested commit. Supply nonempty regular files of up to 256 KiB per report and 110 MiB per statement or manuscript.

## Interpret the check

Read `history` for each commit, finding and `report_sha256`. A local history can be rewritten. Only `check` accepts these options for the final entry.

- Use `--expect-report "$REPORT_SHA256"` with a trusted digest saved independently of the reports.
- Supply `--ledger ledger/events.jsonl --claim FMR-42 --round 1 --submission "$SUBMISSION_SHA256"` together, substituting the issue, current round and original submission digest. Offline replay checks the problem ID and both file hashes against that claim. Read `binding` for the ledger digest and claim status. Receipts remain unauthenticated. Identical bytes can occur in multiple edits. This check does not establish which URL or edit the claim cites.

The summary records the compressed catalog and feed hashes used at replay. Its `matches_recommended_url` field compares URL strings only. An independently chosen source can differ from the recommendation. A changed target requires a new comparison. Keep the original edition so the old chain remains reproducible.

A successful check returns `"approval": false`. You supply the archive path and local files. The checker never follows paths from a report, fetches URLs, executes submissions, posts a review or changes status. It cannot authenticate the index, source or reviewer, or establish authorship, independence, novelty, mathematical equivalence or proof validity. Follow the [review process](REVIEWS.md) for an independent assessment.
