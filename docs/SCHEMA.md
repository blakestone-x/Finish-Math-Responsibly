# Catalog schema 2

Read [catalog.json.gz](../dist/catalog.json.gz) as gzip-compressed UTF-8 JSON. Verify its compressed SHA-256 against the [manifest](../dist/manifest.json). The object contains `meta`, `columns` and `rows`. Zip column names with each row as shown in the [reader example](AGENTS.md). Schema 2 keeps the first 13 columns of schema 1 in order.

| Index | Column | Meaning |
| --- | --- | --- |
| 0 | id | Stable, case-sensitive record key |
| 1 | title | Source title with normalized whitespace |
| 2 | source | Normalized collection name |
| 3 | fields | List of distinct subject labels |
| 4 | status | Imported assessment below, retained on archive |
| 5 | url | Original source URL or empty string |
| 6 | authors | Names supplied by the source, possibly empty |
| 7 | formal | Pinned Lean statement link or empty string |
| 8 | proof | True or false for an exact proof filename match, null if no listing was supplied |
| 9 | variant | Whether the ID contains a variant marker |
| 10 | evidence | List of pairs containing a signal and its upstream path |
| 11 | references | Further URLs including issues, proposals and cited evidence |
| 12 | date | Latest available review or report date in YYYY-MM-DD form, otherwise empty |
| 13 | origin | Relative input file path |
| 14 | metadataUrl | Pinned upstream input file or local submission issue. Locate the ID inside large files. |
| 15 | kind | Input kind before reconciliation |
| 16 | parent | Inferred base ID or empty string. Verify the ID exists before linking. |
| 17 | conflicts | List of detected conflicts that require inspection |
| 18 | archived | True if absent from the latest inputs |
| 19 | duplicateOrigins | Additional input paths for repeated source IDs |
| 20 | sourceRevision | Upstream commit at last inclusion. Resolve relative evidence paths at this commit. |
| 21 | relations | Reviewed triples of relationship, other ID and evidence URL. Reverse of variant-of is has-variant. |

For records first archived during migration from schema 1, the old file path and kind are unknown. Their metadata link points to the old tree. Local additions are identified by issue and the manifest's registry hash. An issue can change. Use the repository history for the exact local file.

## Status precedence

Read `archived` first. All assessments come from imported data. Check [local receipts](../dist/reviews.json) separately. Even a reported solution needs statement, proof, attribution and novelty checks.

1. **flagged** records a statement concern. **claimed** records an announced or disputed result when no flag takes priority.
2. **exercise** covers non-textbook warmups. **known** covers known results, textbook entries or a known-result review.
3. **reported** requires upstream confirmation. It becomes **pending** if a supplied proof listing lacks the file or if an independent settlement scan overlaps. A null proof value leaves file presence unknown.
4. Remaining settlement or solved reports yield **known**. A community check or proof filename alone yields **pending**.
5. **open** requires an explicit open kind, open override or applicable Erdős open label. **unassessed** is the fallback. A catalog entry or the absence of a proof cannot establish openness.

Conflicts include a flag alongside approval, confirmation overlapping a prior result or missing file, claims alongside settlement, and contradictory explicit overrides. A historical open classification can predate a later report. Inspect the underlying evidence and timestamps. An empty conflict list gives no guarantee of agreement.

## Manifest and change history

The header carries schema, upstream revision, UTC sync time, total and per-status counts including archived records, active and archived counts, and active conflict and variant counts. The manifest repeats it and adds input lengths, declared totals, file hashes, the formal source revision, registry hashes, proof inventory counts and unmatched IDs. The proof hash covers the compact UTF-8 JSON array of sorted unique proof basenames without the Lean extension. It is null when the inventory was unavailable.

Each collection in `sources` has the same total, active, archived and status count conventions. Its other metrics count active records with conflicts, variant IDs, additional duplicate paths, or missing parent, original URL, formal link, authors, subject fields or evidence tags. A missing field can be expected for a collection.

[changes.json](../dist/changes.json) gives the latest revision and changes as triples of ID, prior status and new status. A null prior value means added or restored. A null new value means archived. Equal statuses indicate a metadata change. Pin rotation alone and newly appended schema columns do not generate individual events. The history array preserves nonempty batches, with UTC sync time and the previous compressed snapshot hash from schema 2 onward. Git history retains the full published versions. The manifest's `changesHash` covers the exact journal bytes.

Refreshes reject unexpected loss of more than the larger of five IDs or one percent of previously active IDs. Smaller removals retain their last rows as archives. Receipt validation includes archived IDs. Keep the previous snapshot, manifest and journal together when rebuilding an existing index.

## Review account IDs

The separate [review ledger](../ledger/events.jsonl) stores the submitter’s GitHub ID in the submission’s `actor_id`. For a `submit` event, combine `participants` and `conflicts`, lowercase the logins, remove the submitter and deduplicate. If any remain, `excluded_ids` must map exactly those logins to distinct GitHub user IDs from 1 through 9,007,199,254,740,991, excluding the submitter’s ID. Each value must be an integer. Omit the field for an empty set and all other event types.

`excluded_ids` is [intake metadata](REVIEWS.md#record-a-submission) outside the posted receipt and its digest. In [reviews.json](../dist/reviews.json) it appears only on the claim’s first event, `claims[i].events[0]`. Online replay checks the current login bindings. The map cannot establish historical ownership or personal identity.

## Offline replay

Use a trusted local copy of the upstream inputs at the specified commit. Supply a matching file listing with one Lean proof filename per line, or use `--without-proofs` for a bootstrap with unknown file presence. The command below writes to a separate directory. Use identical inputs, toolchain, timestamp and starting snapshots for byte comparisons.

```sh
python3 tools/sync.py --upstream /tmp/upstream --revision "$UPSTREAM_REVISION" \
  --proofs /tmp/proofnames.txt --synced 2026-12-12T00:00:00Z --out /tmp/catalog-replay
```

A fresh output directory has no earlier history. An unchanged rerun preserves the prior sync timestamp. The default workflow writes catalog files under `dist` and the validation list to `build/ids.txt`. With `--out`, all four importer outputs go to that directory. The receipt validator generates reviews separately.
