# Reconcile conflicting assessments

The [conflict queue](../dist/triage.json) groups active catalog records by conflicting signals in the imported data. It preserves each source assessment. Inclusion carries no ranking, mathematical verdict or local approval. An empty queue means none of the configured signal combinations occurred.

## Review one record

1. Select a reason in `groups` and look up an exact ID in `items`. Use its `detailUrl` relative to the site root. Check the variant and source revision before comparing claims.
2. Open each pinned evidence file and locate the ID. Read the original statement and cited references. Distinguish a statement review, a proof of a formalization and a prior result. Check dates and corrections.
3. Use the group's `checks` as prompts. Record the exact statement version, evidence and remaining uncertainty. Follow the [contribution guide](../CONTRIBUTING.md) to propose a correction. Editing the generated JSON cannot resolve a conflict.

At upstream revision `cb02f5fb46dc1799a1afac6f54209eb081f33004`, 52 active IDs matched. Of those, 45 had claim and settlement reports, six had confirmation overlapping a prior result and one had a statement flag alongside approval. Future editions may have overlapping groups. The importer also checks for confirmation without a matching proof file and explicit open overrides alongside result reports.

## Static JSON API

Fetch `triage.json` relative to the same site root as `manifest.json`. Use the files from one project commit when citing a result. Compare `catalogSha256` with the manifest's `sha256` before joining records. If they differ, obtain a matching edition. An upstream revision alone does not identify local changes.

| Field | Meaning |
| --- | --- |
| `schema`, `revision`, `synced`, `catalogSha256` | Queue schema 1, upstream commit, catalog UTC timestamp and SHA-256 of the compressed schema 2 catalog |
| `total`, `items` | Unique count and object keyed by exact active ID. Archived conflicts remain in the catalog. |
| `groups[]` | Reason, count, suggested checks and sorted IDs. Each ID appears once per applicable reason. |
| `items[id]` | ID, title, source, unchanged status, sourceRevision, date, variant, parent, conflicts and links |
| `detailUrl`, `url`, `metadataUrl`, `formal`, `proofUrl` | Relative problem page, original URL, imported metadata, formal statement and optional pinned proof file. An empty string means no original or formal URL. A null proof link means no positive filename match. |
| `evidence[]`, `references[]` | Each signal includes its tag, input path and pinned file URL. Additional reference URLs can point to mutable pages. |

The optional [HTTP service](API.md) exposes per-ID evidence separately. Read the queue directly from the static distribution for the full grouping.

## Offline replay

Run from the project root. The first command checks the published bytes without writing. The remaining commands create a candidate in a temporary directory from the three required snapshot files.

```sh
python3 -I tools/triage.py --dist dist --check
queue=$(mktemp -d)
cp dist/catalog.json.gz dist/manifest.json dist/changes.json "$queue/"
python3 -I tools/triage.py --dist "$queue"
python3 -I tools/triage.py --dist "$queue" --check
```

Replay fails on a digest or count mismatch, inconsistent conflict signals, missing evidence files in the manifest, incorrect source pins or changed queue bytes. It checks local consistency only. Use the [audit](AUDIT.md) with the upstream tree to verify the underlying input bytes. The [refresh workflow](AUTOMATION.md) rebuilds the queue after the catalog audit and publishes it with the same edition. Earlier published queues remain available in Git history.
