# Checking Formal Conjectures coverage

The [audit](../dist/formal-index.json) compares active [catalog](SCHEMA.md) links with two Git trees from [Formal Conjectures](https://github.com/google-deepmind/formal-conjectures). The **cited** commit comes from `manifest.formalRevision`. The **direct** commit is an independent pin in [the audit tool](../tools/formal_index.py). Both come directly from the source repository. Either commit can be older.

## What the first comparison found

For [catalog input 7bb8aa92](https://github.com/lefttosolve2/open-math-agents/commit/7bb8aa927f952f2e33dafa3729f22798822c14e9), 3,925 active IDs pointed to 1,477 distinct files. Every linked path existed in both trees. The file contents differed at 405 of those paths, affecting links from 1,485 IDs. A single edit to a comment or an attribute can change a whole file's blob ID.

| Formal Conjectures tree | Lean files | Paths with active links | Paths without active links |
| --- | ---: | ---: | ---: |
| [Cited 9097e2f9](https://github.com/google-deepmind/formal-conjectures/tree/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures) | 1,901 | 1,477 | 424 |
| [Direct 80b5e122](https://github.com/google-deepmind/formal-conjectures/tree/80b5e122847483703fb0590189ef3d101a9f1f76/FormalConjectures) | 2,066 | 1,477 | 589 |

Of the 589 unlinked paths in the direct tree, 165 were absent from the cited tree. This is a list for investigation. Files can contain supporting definitions, tests, several variants or settled results. No counts here establish the number of distinct problems, open questions, missing statements or verified proofs. The audit never changes a status or replaces an original link.

For example, 16 IDs share `Arxiv/0805.3777/TensorRank.lean`. Compare the [cited file](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/Arxiv/0805.3777/TensorRank.lean), [direct file](https://github.com/google-deepmind/formal-conjectures/blob/80b5e122847483703fb0590189ef3d101a9f1f76/FormalConjectures/Arxiv/0805.3777/TensorRank.lean) and [file history](https://github.com/google-deepmind/formal-conjectures/commits/80b5e122847483703fb0590189ef3d101a9f1f76/FormalConjectures/Arxiv/0805.3777/TensorRank.lean). Check each declaration against its original source separately. Line numbers can move between revisions.

## Reproduce or refresh

From a trusted project checkout with Python 3.10+ and Git, run one command below. The first downloads both pinned commits into a temporary bare repository over HTTPS. The second reads Git objects already present in a trusted local repository, ignoring working tree changes. Both check the license digest, inspect the tree and compare the output byte for byte. No upstream code, checkout, Lean compilation or build hook is needed.

```sh
python3 -I tools/formal_index.py --fetch --check
python3 -I tools/formal_index.py --repo /path/to/formal-conjectures --check
```

For an offline consistency check without Git, run the following. It trusts the saved inventory, verifies its checksum and recomputes the catalog comparison. A checksum stored alongside data cannot authenticate its origin. Use one of the Git checks above to verify against source objects.

```sh
python3 -I tools/formal_index.py --reuse --check
python3 -m unittest discover -s tests -p test_formal_index.py
```

Omit `--check` to rebuild. After a catalog refresh, `--fetch` reads the new cited commit automatically. Use `--reuse` only when both source pins are unchanged. To rotate the direct pin, review the new tree and license, update `DIRECT` and rebuild from Git. A changed license digest requires a fresh review. Use `--dist DIR` for another schema 2 snapshot and `--output FILE` to select the report to write, check or reuse.

## Read the report

The scope is regular `.lean` files recursively under `FormalConjectures/`. Paths in the report omit that prefix. Match the exact case-sensitive, URL-decoded path of an active record's pinned `formal` link. The audit checks the syntax of its line anchor only. It does not inspect declaration names, resolve renames, check line contents or infer mathematical equivalence.

- `files.linked` and `files.unlinked` partition the union of both trees by active catalog link presence. Within each, `same` and `changed` compare Git blob IDs at the same path. `citedOnly` and `directOnly` give the remaining paths.
- `missingAtCited` and `missingAtDirect` map absent linked paths to sorted catalog IDs, including paths absent from both trees. `catalog.withoutFormalLink` lists active `data/catalog.json` IDs lacking a Formal Conjectures link. Archived rows and links to other repositories contribute no matches.
- `catalog.sha256` covers the compressed catalog. `catalog.idPathSha256` covers sorted pairs of ID and relative path. Each tree records its commit, root tree ID, license URL and `listingSha256` of sorted relative path and Git blob ID pairs. `inventorySha256` covers the array of cited metadata, direct metadata and the four sorted path lists before splitting by catalog links. These structured hashes use compact UTF-8 JSON with sorted object keys, literal Unicode and no trailing newline.

To inspect the first changed file and the first unlinked path present only in the direct tree, run this from the project root. The catalog reader also returns the sorted IDs for every linked path.

```sh
python3 - <<'PY'
import json
from urllib.parse import quote
from tools import formal_index as audit

report = json.loads((audit.DIST / "formal-index.json").read_bytes())
info, ids = audit.catalog(audit.DIST)
if report["catalog"] != info:
    raise SystemExit("Rebuild the audit for this catalog first")
files = report["files"]
for path in files["linked"]["changed"][:1] + files["unlinked"]["directOnly"][:1]:
    print(path, ids.get(path, []))
    print(f"{audit.REPOSITORY}/blob/{report['direct']['revision']}/{audit.PREFIX}{quote(path)}")
PY
```

The Formal Conjectures Authors publish the repository under [Apache-2.0](https://github.com/google-deepmind/formal-conjectures/blob/80b5e122847483703fb0590189ef3d101a9f1f76/LICENSE). This audit publishes path metadata and comparisons. See [data credits](../NOTICE.md) for catalog attribution and the [source guide](SOURCES.md) for reporting corrections.
