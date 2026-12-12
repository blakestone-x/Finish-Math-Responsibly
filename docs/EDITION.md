# Catalog baseline · 12 December 2026

The schema 2 snapshot at **21:55:29 UTC** uses [open-math-agents revision 17773c08a5dc6d79cb8bea74189c38cacf2df590](https://github.com/lefttosolve2/open-math-agents/tree/17773c08a5dc6d79cb8bea74189c38cacf2df590). The compressed catalog SHA-256 is `76e316c9cb4204e95215c8d16e774f10b68d7afe0707cd3b61ffde4e890594e7`. This page records one edition. Consult the [manifest](../dist/manifest.json) for later releases.

| Measure | Observed | Implication |
| --- | ---: | --- |
| Active records across 25 collections | 62,810 | The importer reconciled 152 repeated IDs. No records were archived. |
| Source-labeled open | 1,621 | Includes 275 variants. Check the precise target and current literature. |
| Unassessed | 21,766 | Keep these separate from open questions. |
| Conflicting assessments | 52 | 45 claims overlap settlements, six confirmations overlap prior results and one statement received both a flag and an approval. |
| Proof filenames matching a record | 38,560 of 67,696 | An exact filename match says nothing about proof validity. The local review ledger verified zero records. |
| Records sharing an original URL | 3,384 | 886 distinct URLs each serve multiple IDs. Cite the ID and exact section. |
| Records without an original URL | 35 | All 35 have a formal link. Across the catalog, 48,292 lack a formal link. |

The offline audit matched all 24 upstream input file hashes. It found 748 variants without an active inferred parent, 22 unmatched evidence IDs and one unmatched statement ID. The link checks covered syntax and source pins. They did not test live availability.

## Reproduce the checks

Use this edition's repository files and set `UPSTREAM` to a local copy of the pinned source tree. The run passed 104 Python tests and three Node tests. All 17 curated briefs matched a fresh export. The final loop generated and checked each of the 62,810 nonexclusive briefs in memory. Only the 17 curated entries included editorial statements.

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.cjs
for script in dist/*.js; do node --check "$script" || exit 1; done
python3 -I tools/audit.py --upstream "$UPSTREAM"
python3 -I tools/brief.py --check dist/assignments.json --dist dist
python3 - <<'PY'
from collections import Counter
from pathlib import Path
from tools import brief

index, snapshot = brief.load(Path("dist"))
urls = Counter(r["url"] for r in index.rows.values() if r["url"])
print("Shared URLs", sum(n > 1 for n in urls.values()))
flags = Counter()
for pid in index.rows:
    item = brief.assignment(index, snapshot, urls, pid)
    brief.check(item)
    flags.update(k for k, v in item["brief"]["flags"].items() if v)
print("Briefs checked", len(index.rows), flags)
PY
```
