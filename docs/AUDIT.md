# Audit a catalog offline

Run from the project root with Python 3.10 or later. The command reads local files and writes a JSON report to standard output. It does not edit the registry, fetch pages, execute Lean or run upstream code.

```sh
python3 -I tools/audit.py
```

To compare a release with the **immediately preceding** published snapshot, use both snapshot directories and the registry corresponding to the current one. For an additional byte comparison, supply the local upstream tree pinned by the current manifest.

```sh
python3 -I tools/audit.py --dist dist --registry registry \
  --previous /tmp/previous-dist --upstream /tmp/upstream --examples 10
```

- Each snapshot directory must contain `catalog.json.gz`, `manifest.json` and `changes.json`. The audit reads both schema 1 and schema 2. Schema 1 lacks per-row provenance, explicit conflict annotations, archive state and durable history. Only available checks apply.
- `--previous` checks for lost IDs, inconsistent status transitions and rewritten history. It also highlights changes in collection or loss of original links. Avoid comparing nonconsecutive releases, since the latest change list covers a single refresh.
- `--upstream` checks the raw bytes of all input files named in the manifest. It does not authenticate the Git checkout or prove the file list is complete. Independently verify the source revision when provenance matters.
- `--examples` sets the maximum IDs per finding. The default is five. Use zero for counts alone.

## Interpret the report

**Exit 0** means the checks passed. Inspect `findings` even when `ok` is true. A flag combined with an approval, a disputed claim alongside settlement evidence or a return to unresolved status deserves human review. Missing parent IDs can reflect how variants were named. Unmatched evidence sometimes describes an intermediate step outside the catalog. Findings may overlap, so avoid summing them as distinct problems.

The `collections` section counts active records, unassessed records, conflicting signals and missing metadata by source. Omitted counters within a collection are zero. A missing formal link or author can be normal for that source. The `declaredDifferences` section gives observed minus declared counts for files with discrepancies. Extra rows remain visible. A shortfall fails the audit.

**Exit 1** means an input or integrity check failed. Read `error`, confirm the snapshot and registry came from the same edition, and retry from a trusted copy. A proposed registry change can legitimately differ from the last published snapshot. Build the matching candidate snapshot separately before comparing it. Do not replace hashes solely to clear a discrepancy.

Link checks cover URL syntax, registry relationships and consistency of recorded input links. They cannot establish reachability, mathematical equivalence or correctness. A matching hash establishes consistency with the supplied manifest. Check its provenance independently. For local proof review and receipt validation, see [review procedures](REVIEWS.md). For imported assessments and gap definitions, see [sources](SOURCES.md) and [the schema](SCHEMA.md).
