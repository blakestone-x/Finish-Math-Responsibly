# How the index works

The public site serves [dist/](../dist) over HTTPS. The browser builds its search index in memory and stores saved IDs and display preferences in local storage. Reading and searching require no account, database or application server. Contributions go through public GitHub issues and reviewed repository changes.

## Follow a record

1. [sync.py](../tools/sync.py) reconciles a pinned upstream Git tree with local registry entries. It reads selected JSON files and lists proof filenames without running upstream code. The [catalog](SCHEMA.md) preserves canonical IDs, distinguishes variants and keeps removed records as archives in schema 2.
2. [review.py](../tools/review.py) replays the append-only ledger against public GitHub comment receipts. Only this [review process](REVIEWS.md) determines local verification. Imported statuses and proof filenames remain separate evidence.
3. [research.py](../tools/research.py) imports moderated GitHub issues into the research history. Interests, requests, offers and attempts are non-exclusive. Editorial dossiers, research events and claims join to the catalog by exact ID.
4. The [refresh workflow](AUTOMATION.md) runs on pushes to main, daily and on manual dispatch. A read-only build checks inputs and receipts. A separate publisher commits the catalog, manifest, change log, formal inventory, briefs, source conflicts and reviews together when they change. Editorial files and the research registry travel through reviewed commits.

## What a visitor sees

The hosted client starts from the bundled snapshot and checks the [public main-branch manifest](https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/main/dist/manifest.json) for updates. Before accepting a replacement it checks the compressed catalog's SHA-256, revision, supported schema, row count and change-log revision. The client checks research, reviews and attributions even on an unchanged catalog. It rebuilds credit decisions and contributor indexes from the event history before displaying any new credit. Credit-only changes update the search entries for the affected problems. It replays claim transitions, checks digests and rejects an update that removes known events. Public identity checks run in CI. A failed remote check leaves the bundled copy available. The manifest detects inconsistent files. For reproducible citations, record the project commit as well as the upstream revision. A remote refresh does not redeploy the interface.

## Share a view

Append a fragment to the site root. The browser resolves it, so a static mirror needs no server-side rewrite rules.

| Fragment | View |
| --- | --- |
| `#p/GoldbachConjecture.goldbach` | One problem. Encode the case-sensitive ID with `encodeURIComponent`. |
| `#index?q=goldbach&field=Number+Theory` | Search and subject filter |
| `#index?tab=review&evidence=conflicts` | Review queue filtered to conflicting sources |
| `#coverage` | Snapshot coverage and downloads |
| `#saved` | The receiving browser's own saved list |

For programmatic access use the [snapshot formats or optional HTTP API](API.md). See [deployment and recovery](DEPLOYMENT.md) for mirror instructions.
