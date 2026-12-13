# Read and reuse the catalog

## Public snapshots

The website serves static files. Resolve the following paths against the site root, or download the [distribution directory](../dist) at a fixed Git commit for reproducible work. No account is required to read the data. The optional HTTP routes below run separately.

| Resource | Contents |
| --- | --- |
| [catalog.json.gz](../dist/catalog.json.gz) | Gzipped UTF-8 JSON. Read `meta`, then zip `columns` with each array in `rows`. |
| [manifest.json](../dist/manifest.json) | Source revision, sync time, input coverage and diagnostics |
| [changes.json](../dist/changes.json) | Catalog changes |
| [dossiers.json](../dist/dossiers.json) | Selected editorial notes keyed by canonical ID |
| [credit.json](../dist/credit.json) | Attribution events, decisions and [contributor indexes](CREDIT-REGISTRY.md) |
| [reviews.json](../dist/reviews.json) | Claim histories and IDs currently verified under the [review procedure](REVIEWS.md) |
| [research.json](../dist/research.json) | Moderated collaboration events in import order, using the [research schema](../schemas/research.schema.json) |

Treat an ID as an opaque, case-sensitive string. Join reviews and research by `problem`. Retain the snapshot's revision, author credits, references and URLs. Respect the [source notices](../NOTICE.md). A status is a catalog classification. Only a separate review can verify a result. Missing dossier text, verification or activity means no such entry is recorded here. Related IDs may be variants with different hypotheses.

Run this Python example from the repository root to read a downloaded snapshot.

```python
import gzip, json
from pathlib import Path
from tools import review
dist = Path("dist")
with gzip.open(dist / "catalog.json.gz") as stream:
    data = json.load(stream)
records = {r["id"]: r for r in (dict(zip(data["columns"], row)) for row in data["rows"])}
key = "mo-172723"
print(records[key]["url"], records[key]["status"], records[key].get("conflicts"))
print(records[key]["evidence"], records[key].get("sourceRevision", data["meta"]["revision"]))
summary = review.parse((dist / "reviews.json").read_bytes())
checked = review.check_export(summary, records.keys())
print(key in checked["verified"])
```

## Optional HTTP service

Use Python 3.10 or later. The server loads one snapshot into memory. Restart after replacing the files. Use `--dist PATH` for a different snapshot. The [OpenAPI 3.1 document](../schemas/openapi.json) is also available at `/openapi.json` on this service.

```sh
python3 -I tools/api.py --check --dist dist --ledger ledger/events.jsonl
python3 -I tools/api.py --host 127.0.0.1 --port 8080 --ledger ledger/events.jsonl
```

The first command checks the snapshot without opening a socket. Include `credit.json` from the same revision in every API distribution. The server rebuilds its indexes and checks credit approvals against the review receipts before serving any record. A missing register or reused comment stops startup. Standalone research briefs omit the register and cannot perform this comparison. Both commands require the review export to match the complete supplied ledger, including challenges and withdrawals. Use a trusted publication revision. An intake commit may have new receipts awaiting refresh. A mismatch stops startup. Inspect the pending changes before serving.

For a standalone distribution, omit `--ledger` to replay the histories embedded in `reviews.json`. The index rejects unknown problem IDs, duplicate JSON keys and review decisions that cannot be reproduced. Embedded histories alone cannot reveal a missing claim or omitted later objection. Both modes are offline. They cannot authenticate authors, establish independence or verify the mathematics.

From another shell, try the following requests.

```sh
curl -fsS 'http://127.0.0.1:8080/v1/problems?conflicts=true&source=MathOverflow&q=mo-172723'
curl -fsS 'http://127.0.0.1:8080/v1/problems/mo-172723/evidence'
curl -fsS 'http://127.0.0.1:8080/v1/problems/GoldbachConjecture.goldbach/assignment'
```

All data routes support GET and HEAD. Encode each path ID as one URL component. The last four routes below append to `/v1/problems/{id}`.

| Path | Result |
| --- | --- |
| `/v1/meta` | Snapshot counts and revision |
| `/v1/problems` | Search page with total, revision, offset, limit and items in catalog order |
| `/v1/problems/{id}` | Problem, nullable dossier, evidence, activity and relations |
| `/evidence` | Source classification, pinned evidence and file links, conflicts and local claim history |
| `/related` | Editorial links, catalog relations and identifier-based parent or child links where available. Identifier links alone imply no mathematical equivalence. |
| `/activity` | All research events for the ID, including closed work |
| `/assignment` | Non-exclusive brief with statement when available, open requests, evidence, history, next steps and submission URLs. Reading it never reserves a problem. |

Search uses case-insensitive substring matching. All whitespace-separated `q` terms must occur across ID, title, authors, source, fields, dossier, research summaries or contributor logins. Up to 12 terms are allowed. Filter by exact case-insensitive `field`, `source` and `status`. Set `limit` from 1 to 100 (default 25) and `offset` from 0. Each parameter may occur once and contain up to 200 characters. The request target is limited to 2048 characters. Check `archived` before taking up a problem from schema 2.

Use `conflicts=true` to list active records with conflicting signals across all statuses. Use `conflicts=false` for active records with no recorded conflict. Either filter excludes archives and records without conflict data, including schema 1. Omit the filter to include them. A flag alone need not indicate conflicting assessments.

### Read a conflict

For `mo-172723`, the example edition records both `flagged` and `checked`. Follow `evidence.evidenceLinks` to the two files at `sourceRevision` and search each for that exact ID. The original label and path pairs remain in `evidence.evidence`. Status and links may change in later editions.

- `proof` and `proofFilenameMatch` mean only that the filename inventory matched the ID (`true`), lacked it (`false`), or was unavailable (`null`). Inspect `proofFileUrl` when present. The filename says nothing about correctness.
- `verified: false` means the project has no current verification for the ID (`no_current_verification`). It does **not** mean the conjecture was disproved. For `verified: true` (`verified_here`), inspect the verified claims and their `kind` to distinguish proof from disproof.
- The original URL appears as `problem.url` and `evidence.source`. When `sourceMismatch` is true, use `recommendedReference` to investigate a known mismatch. A false value gives no guarantee the imported reference is correct.

### Limits and errors

Invalid queries return 400, unknown routes or IDs 404, and attempted POST, PUT, PATCH or DELETE writes 405. GET and HEAD share 60 requests per rolling minute per peer IP. On 429 wait 60 seconds. The single-process reference server defaults to loopback and allows cross-origin reads. For public hosting put TLS, connection limits and per-client throttling at a reverse proxy. Behind a proxy the built-in limiter sees the proxy's IP. Prefer a bulk snapshot to paging through the entire corpus.

Before serving a snapshot, the API checks research events against the catalog and the identities in the replayed review export. An amendment requires the original account and a live parent on the same problem. A close removes a request from `requests` while keeping every event in `activity`. The live registry can be newer than the [frozen briefs](BRIEFS.md#recover-during-research-intake).

## Record collaboration

1. Search the public record for prior work. [Open a research issue](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=research.yml) with the exact ID, your role and an original summary. Disclose AI assistance and acknowledge contributors. Keep private information out of the issue.
2. Use `interest` for a non-exclusive intention, `request` for a specific need and `offer` to help. An offer must link to a request that is still active for the same problem. Each helper posts under their own account. Use `attempt` for an unsuccessful approach, `obstacle` for a precise gap and `partial` for limited progress. Include HTTPS evidence for attempts and partial results. Submit any claim separately for [review](REVIEWS.md).
3. Add a new `update` or `close` issue linking your original entry to amend or retire it. Only the original account can do so. Closing a GitHub thread alone leaves the registry unchanged. Interests grant no ownership or priority.
4. Maintainers check relevance, duplicates, attribution and public links before importing. Replace ISSUE_URL with the full issue URL. Use a trusted copy of the prior registry for the history check.

```sh
cp dist/research.json /tmp/previous-research.json
python3 tools/research.py --record ISSUE_URL
python3 tools/research.py --online --base /tmp/previous-research.json
python3 -m unittest discover -s tests
```

The import reads GitHub and updates the local snapshot only. Review and merge the diff using normal project procedures. The offline check (`python3 tools/research.py`) checks structure and IDs only. Online checks compare the issue's current normalized form, author login, numeric account ID and creation time with the snapshot. GitHub issues are editable. The field `at` dates issue creation. Text edited before moderation may be newer. The repository commit preserves the imported text. Edits or unavailable receipts can block revalidation. Investigate discrepancies and preserve earlier records. A GitHub account does not establish real-world identity, priority or correctness.

The importer rejects duplicate issue URLs, repeated summaries by the same account, duplicate active interests per role and problem, and duplicate active offers per role, problem and thread. It allows at most ten events per account per UTC creation day. Human moderation remains necessary. The optional GITHUB_TOKEN environment variable is used only for GitHub API reads. Never run untrusted pull request code with a token.
