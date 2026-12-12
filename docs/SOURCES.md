# Source coverage and reconciliation

The catalog indexes records from a pinned [Left to Solve repository](https://github.com/lefttosolve2/open-math-agents) and [local additions](../registry/problems.json). The upstream project aggregates many collections. This is a snapshot of its files, with no live crawl of the original sites. A count measures indexed records, including special cases, exercises and settled work. Several records may describe the same mathematics. No denominator for all open mathematics is known here.

## What the importer reads

| Input in the upstream tree | Scope and limits |
| --- | --- |
| `data/catalog.json` | Formal Conjectures declarations, including Erdős problems and variants. Lean source links use the separate Formal Conjectures commit from the input. |
| `data/extra.json` | Additional collections including Open Problem Garden, Erdős and Wikipedia. An explicit Erdős open state can support an open label on the main question. |
| `data/extra2.json` | Compact records including OEIS, arXiv, MathOverflow and Mathematics Stack Exchange. A harvest can select only certain years, tags, scores or types of question. |
| `data/extra3.json.gz` | MathOverflow dump. A question in a dump may already be answered. Search by numeric question ID after decompression. |
| `content/proposals/*.json` | Proposals supplied to the upstream project, distinct from local additions. |
| `data/statements.json`, `proofs/*.lean` | Formal statement index and optional proof filenames. No proof program runs during import. |
| `content/open_review.json`, `content/community_review.json` | Maintainer and community assessments. A statement flag remains visible even alongside an approval. |
| `data/settled_elsewhere.json`, `data/settled_elsewhere/*.json`, `data/status_overrides.json` | Settlement scans and explicit status reports, including disputed claims. |

See [data credits](../NOTICE.md) for attribution and reuse. Follow each record's original link and check the current literature, corrections, question history and precise statement before citing it.

## Identity and relationships

Use the exact case-sensitive ID as a persistent key. It can be a declaration name or source identifier such as `mo-64146`. Local issues occupy the reserved `fmr-<issue number>` namespace. An upstream assessment, statement or proof filename colliding with a local ID stops the build. Never recycle an ID for a different problem. A title, shared URL or shared subject alone cannot establish identity.

For a repeated MathOverflow question ID across the two compact inputs, the importer retains the first record, fills an absent author from the dump when available and records both file paths. Other duplicate IDs stop the build. A changed upstream ID leaves the old record archived and creates a new record. To document a relationship, propose a reviewed entry in [aliases.json](../registry/aliases.json) with two distinct record IDs, the relationship and a URL supporting it. Enter each pair once. The importer adds the reverse link.

- Use `equivalent` when a source establishes the same mathematical target in both directions. Check domains and quantifiers.
- Use `variant-of` from a special case or changed target to its base question.
- Use `related` for a documented connection without a stronger assertion.

These links preserve separate IDs, statuses and receipts. A `.variant` or `.variants` component followed by a period, underscore or the end of the ID indicates a possible parent. That parent may be absent. A proof or settlement for either endpoint never propagates across a link.

## Reading the coverage report

In the [manifest](../dist/manifest.json), compare `inputs` with `declared` for each file. Observed rows can exceed a stale declared total. A shorter file stops publication. Compute active records by summing observed inputs and subtracting duplicate IDs. Check `sources` for missing links, credits, subjects, parents and evidence. Inspect unmatched IDs before concluding that an assessment is missing. Some can refer to intermediate lemmas or retired names.

To report a gap, provide the exact ID if known, a stable original source, affected variant, snapshot revision and supporting evidence through the [contribution process](../CONTRIBUTING.md). Keep corrections attributable. An omitted source, missing formalization, or absent proof file is insufficient evidence of openness.

[Snapshot schema](SCHEMA.md) · [Refresh process](AUTOMATION.md) · [Guidance for agents](AGENTS.md)
