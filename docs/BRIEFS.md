# Research briefs by problem ID

A brief gives a researcher or agent one catalog record, its evidence, related targets, active requests and next steps. It reserves nothing, sends nothing and confers no priority. The [published collection](../dist/assignments.json) contains one brief per curated dossier in the latest successful refresh. The [exporter](../tools/brief.py) can also prepare any other catalog ID, including an archived record.

## Export one brief

Run from the project root with Python 3.10+. The exporter uses the [API assignment code](API.md) directly and makes no network requests. IDs are case-sensitive. Omit `-o` for canonical JSON on standard output.

```sh
python3 -I tools/brief.py GoldbachConjecture.goldbach -o goldbach.json
python3 -I tools/brief.py --check goldbach.json --dist dist
```

Read `brief.archived` first. An archived entry retains its last assessment and `sourceRevision`, which may predate the snapshot's `revision`. Resolve imported evidence paths at the row's revision. For a local addition, follow the issue in `evidence.metadata` and consult the matching project registry. Keep the ID, version, digest and [source credits](../NOTICE.md) with any copy.

| Field within `brief` | Interpretation |
| --- | --- |
| `statement`, `editorial`, `remaining` | A curated synopsis and context when available. A null statement means the reader must obtain the original. Never infer the theorem from a title. |
| `sourceLimit`, `statementLimit`, `flags` | Review warnings for this record, including missing links, unresolved assessments, shared sources, statement concerns, conflicts and unknown proof-file presence. |
| `evidence` | Source and metadata links, formal reference, imported signals, conflicting reports, local claims and review state. `proof` indicates an exact filename match. Null means no inventory was supplied. `proofUrl` links a match at its recorded revision. |
| `related`, `parent`, `variant` | Leads for comparison. Related targets can have different assumptions and outcomes. |
| `steps`, `requests`, `activity` | Suggested checks, requests still open in this snapshot and the recorded activity history. Check for newer work before starting. |

`sourceLinkCount` counts exact URL matches across catalog rows, including archives. A shared URL establishes no equivalence. The API and briefs preserve the imported URL in `evidence.source`. Use `evidence.recommendedReference` for reading. This normally gives the original link, falling back to the formal statement or metadata when needed.

When the imported URL points to the twin-prime section of Landau's problems, `flags.sourceMismatch` identifies four specific records. The two Goldbach briefs recommend [Helfgott's discussion](https://arxiv.org/abs/1312.7748v1). The [main Legendre question](https://en.wikipedia.org/wiki/Legendre%27s_conjecture) and [Ferreira's large-number case](https://arxiv.org/abs/2307.08725) have separate references. The twin-prime record retains its own link. A changed upstream URL retires the corresponding correction automatically.

The three `submit` values are paths relative to `githubOrigin`. Each includes the exact ID encoded for the research, proof or correction form. The following example prints the research form URL without opening a submission.

```sh
python3 - <<'PY'
import json
from urllib.parse import urljoin
with open("goldbach.json", encoding="utf-8") as stream:
    item = json.load(stream)
brief = item["brief"]
print(brief["id"], item["sha256"])
print(urljoin(brief["githubOrigin"], brief["submit"]["research"]))
PY
```

A human should review any public submission. Follow the [contribution guide](../CONTRIBUTING.md) and [agent guidance](AGENTS.md). The brief digest identifies the exported record. A claim requires separate hashes of the exact statement and proof artifacts.

## Check a published edition

Both checks validate the recorded research history, derive the open requests and check account bindings across research and reviews. They also replay the review events in the brief and compare the derived decisions and verification flags. A collection also checks reviewer identities and receipt reuse across its included claims. A single brief cannot reveal an omitted claim or challenge. With `--dist`, the exporter also replays the supplied distribution's complete embedded review histories. For a separate comparison to the source ledger, use the [API check](API.md#optional-http-service).

The [refresh workflow](AUTOMATION.md) regenerates and replays the collection after rebuilding the catalog and local review summary. Check a downloaded file alone or replay the collection from its publication commit. The second command needs the five inputs listed in `snapshot.sha256` and the matching exporter.

```sh
python3 -I tools/brief.py --check dist/assignments.json
python3 -I tools/brief.py --check dist/assignments.json --dist dist
```

The first check validates the file encoding, embedded digests, record identity, pins, intake paths and consistency of the warning flags. Anyone can recompute a digest. Use a trusted project version to establish provenance. The second command also compares the entire export with a fresh build. Newer catalog, dossier, research or review inputs can legitimately fail that comparison.

Each `assignments[id]` is the same object as a single export from those inputs. Its `sha256` covers the `brief` object. The collection's `assignmentsSha256` covers the entire ID-to-item mapping. Hash compact JSON encoded as UTF-8 using Python's `json.dumps` with `sort_keys=True`, `ensure_ascii=False`, `allow_nan=False` and `separators=(",", ":")`. Files end in one LF excluded from these object digests. The input hashes cover the original file bytes, including the compressed catalog.

To prepare a new edition for review, first write a separate candidate and compare it against the same inputs.

```sh
python3 -I tools/brief.py --dossiers -o candidate.json
python3 -I tools/brief.py --check candidate.json --dist dist
python3 -m unittest discover -s tests -p test_brief.py
```

## Recover during research intake

A moderated issue can enter `research.json` before the next catalog refresh rebuilds `assignments.json`. To check a restored collection during that interval, run the following from the restored project root using trusted tools.

```sh
python3 -I tools/brief.py --recover dist/assignments.json --dist dist
```

The JSON report gives the number of curated `briefs` and counts registry events across **all** problems. When `state` is `current`, the frozen briefs reproduce from the local inputs. When it is `pending`, `published_events` counts the earlier events included in the registry digest and `pending_events` counts later entries. A later entry may close a request or correct an approach. Consult the full registry before acting. Neither state confirms freshness against GitHub.

Recovery checks the complete registry, including the pending entries. It must reproduce the exact SHA-256 of the earlier registry from an ordered prefix, using the original compact empty file or the UTF-8 format written by `research.py --record`. If the old formatting cannot be reproduced, retrieve the original trusted files. Other input hashes must still match. The entire regenerated collection must match byte for byte. The command writes nothing.

For publication, always use `--check dist/assignments.json --dist dist` after regenerating the collection. It rejects pending inputs. For independent custody, retain an authenticated [edition](RECOVERY.md). A matching local history cannot rule out replacement of every file together.

## Recover an earlier edition

Each changed collection remains in Git history. In a full clone, list the commits that changed the collection, then select a trusted project commit from that list. The upstream revision inside a brief identifies a different repository. Use the project commit for recovery.

```sh
git log --format='%H %cs %s' -- dist/assignments.json
```

Set `EDITION` to the chosen full project commit ID. Extract the distribution and matching tools into a new temporary directory to leave the current checkout untouched.

```sh
archive=$(mktemp -d)
git archive "${EDITION:?Set EDITION to the publication commit}" dist tools | tar -x -C "$archive"
python3 -I "$archive/tools/brief.py" --check "$archive/dist/assignments.json" --dist "$archive/dist"
```

Keep the publication commit and the exported file together when citing an earlier assignment. A later editorial correction or review can change its digest even when the upstream revision stays the same.
