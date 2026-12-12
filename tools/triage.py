#!/usr/bin/env python3
"""Export or replay the active assessment conflicts in a local schema 2 snapshot."""
import argparse
from collections import defaultdict
import sys
from pathlib import Path
from urllib.parse import quote
import zlib

if __package__:
    from . import audit, brief, sync
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import audit
    import brief
    import sync


CHECKS = {
    "Claim and settlement reports coexist": [
        "Compare the claim and the cited settlement for the same hypotheses, conclusion and variant.",
        "Trace dates and corrections to distinguish an earlier result from a later claim or formalization.",
    ],
    "Confirmation overlaps a prior result": [
        "Locate the precise theorem in the earlier reference and compare its scope with the confirmed result.",
        "Document which parts were already known and credit the earlier work separately from the proof file.",
    ],
    "Statement both flagged and approved": [
        "Read both reviews and identify the exact statement version each examined.",
        "Compare definitions, quantifiers and edge cases against the original. Check whether a revision addresses the flag.",
    ],
    "Confirmation without a matching proof file": [
        "Check the reviewed commit, filename and any rename or removal against the pinned proof inventory.",
        "Locate the reviewed artifact and record its digest before attempting independent verification.",
    ],
    "Explicit open status conflicts with a result report": [
        "Compare the dated open label with the result report for this exact ID and variant.",
        "Check for corrections, scope restrictions or a withdrawn result in the cited sources.",
    ],
}


def export(dist):
    manifest, rows, _ = audit.snapshot(dist)
    audit.require(manifest["schema"] == 2, "Assessment conflicts require catalog schema 2")
    files = manifest["upstreamFiles"]
    audit.verify_inputs(files, None)
    revision = manifest["revision"]
    by_reason = defaultdict(list)
    items = {}
    for key, values in sorted(rows.items()):
        row = dict(zip(sync.COLUMNS, values, strict=True))
        audit.require(type(row["archived"]) is bool, f"Invalid archive flag for {key}")
        if row["archived"]:
            continue
        tags = {tag for tag, path in row["evidence"]}
        reasons = sync.conflicts_for(tags, row["proof"])
        audit.require(reasons == row["conflicts"], f"Evidence disagrees with conflict labels for {key}")
        if not reasons:
            continue
        audit.require(row["sourceRevision"] == revision, f"Incorrect source pin for {key}")
        audit.require(sync.valid_url(row["metadataUrl"])
                      and all(not u or sync.valid_url(u) for u in (row["url"], row["formal"]))
                      and all(sync.valid_url(u) for u in row["references"]), f"Invalid source link for {key}")
        evidence = []
        for tag, path in row["evidence"]:
            audit.require(path in files, f"Missing evidence file for {key}: {path}")
            evidence.append(dict(tag=tag, path=path, url=f"{sync.UP}/blob/{revision}/{quote(path)}"))
        item = {k: row[k] for k in ("id", "title", "source", "status", "sourceRevision", "url",
                                    "metadataUrl", "formal", "variant", "parent", "date", "conflicts",
                                    "references")}
        item.update(detailUrl="index.html#p/" + quote(key, safe=""), evidence=evidence,
                    proofUrl=brief.proof_url(key, revision, row["proof"]))
        items[key] = item
        for reason in reasons:
            by_reason[reason].append(key)
    audit.require(len(items) == manifest["conflicts"], "Conflict total differs from manifest")
    groups = [dict(reason=reason, count=len(ids), checks=CHECKS[reason], ids=ids)
              for reason, ids in sorted(by_reason.items())]
    return dict(schema=1, revision=revision, synced=manifest["synced"], catalogSha256=manifest["sha256"],
                total=len(items), groups=groups, items=items)


def run(dist, check=False):
    queue = export(dist)
    raw = brief.encode(queue) + b"\n"
    path = dist / "triage.json"
    if check:
        audit.require(path.read_bytes() == raw, "Triage queue differs from the local snapshot")
    else:
        tmp = path.with_suffix(".json.part")
        tmp.write_bytes(raw)
        tmp.replace(path)
    return queue["total"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=sync.ROOT / "dist")
    parser.add_argument("--check", action="store_true", help="require an identical queue without writing")
    args = parser.parse_args()
    try:
        total = run(args.dist, args.check)
    except (ValueError, TypeError, KeyError, OSError, AttributeError, EOFError, zlib.error) as exc:
        sys.exit(f"Triage: {exc}")
    print(f"{'Checked' if args.check else 'Wrote'} {total} active records with conflicting assessments.")


if __name__ == "__main__":
    main()
