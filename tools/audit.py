"""Audit a published catalog against local evidence, without network access."""
import argparse
import gzip
import json
import re
import sys
import zlib
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote

if __package__:
    from . import sync
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import sync


def require(ok, message):
    if not ok:
        raise ValueError(message)


def snapshot(directory):
    manifest = sync.load(directory / "manifest.json")
    raw = (directory / "catalog.json.gz").read_bytes()
    require(sync.sha(raw) == manifest["sha256"], "Catalog SHA-256 mismatch")
    data = json.loads(gzip.decompress(raw), object_pairs_hook=sync.unique_keys)
    schema = manifest["schema"]
    require(schema in (1, 2) and data["columns"] == (sync.COLUMNS if schema == 2 else sync.COLUMNS[:13]),
            "Unexpected schema or columns")
    require(all(manifest.get(k) == v for k, v in data["meta"].items()), "Catalog header mismatch")
    require(re.fullmatch("[a-f0-9]{40}", manifest["revision"]), "Invalid source revision")
    rows = data["rows"]
    require(all(len(r) == len(data["columns"]) for r in rows), "Invalid row length")
    index = {r[0]: r for r in rows}
    require(len(index) == len(rows) == manifest["total"], "Duplicate IDs or incorrect total")
    counts = Counter(r[4] for r in rows)
    require(counts == manifest["counts"] and counts.keys() <= sync.STATUS, "Incorrect status totals")
    journal = directory / "changes.json"
    if schema == 2:
        require(sync.sha(journal.read_bytes()) == manifest["changesHash"], "Journal SHA-256 mismatch")
    changes = sync.load(journal)
    require(changes["revision"] == manifest["revision"], "Journal revision mismatch")
    return manifest, index, changes


def verify_inputs(files, upstream):
    for name, digest in files.items():
        require(re.fullmatch(r"(?:data|content)/(?:[\w.-]+/)*[\w.-]+\.json(?:\.gz)?", name)
                and ".." not in name.split("/") and re.fullmatch("[0-9a-f]{64}", digest),
                f"Invalid source file or digest: {name}")
        if upstream:
            path = (upstream / name).resolve()
            require(path.is_relative_to(upstream.resolve()) and sync.sha(path.read_bytes()) == digest,
                    f"Input hash mismatch: {name}")


def live_status(row):
    return None if row is None or (len(row) > 13 and row[18]) else row[4]


def audit(dist, registry, upstream=None, previous=None, examples=5):
    m, index, journal = snapshot(dist)
    modern = m["schema"] == 2
    verify_inputs(m["upstreamFiles"], upstream)
    alias_file = registry / "aliases.json"
    aliases = sync.load_relations(alias_file) if alias_file.exists() else {}
    require(not aliases.keys() - index.keys(), "Alias references an unknown ID")
    if modern:
        require((sync.sha(alias_file.read_bytes()) if alias_file.exists() else None) == m["aliasesHash"],
                "Alias registry differs from published snapshot")
    community = registry / "problems.json"
    require(sync.sha(community.read_bytes()) == m["communityHash"], "Community registry hash mismatch")
    local = {r["id"]: r for r in sync.new_problems(community)}
    active = {key for key, row in index.items() if live_status(row) is not None}
    require({k for k in active if re.fullmatch("fmr-[0-9]+", k)} == local.keys(), "Community IDs differ")
    require(len(active) == sum(m["inputs"].values()) - m["duplicates"], "Input counts do not reconcile")
    deltas = {k: m["inputs"][k] - v for k, v in m["declared"].items() if m["inputs"][k] != v}
    require(all(v >= 0 for v in deltas.values()), "Fewer records than declared")
    findings = defaultdict(list)
    groups = defaultdict(Counter)
    matched = set()
    files = m["upstreamFiles"]
    for key, row in index.items():
        require(key.strip() and row[1].strip() and row[2].strip(), f"Missing record identity: {key}")
        require(all(sync.valid_url(u) for u in row[11]) and all(not u or sync.valid_url(u) for u in row[5:8:2]),
                f"Malformed source link: {key}")
        if modern:
            require(type(row[18]) is bool and sync.valid_url(row[14])
                    and re.fullmatch("[0-9a-f]{40}", row[20]), f"Invalid archive or source pin: {key}")
        if key not in active:
            continue
        group = groups[row[2]]
        group["active"] += 1
        for field, value in (("missingOriginalUrl", row[5]), ("missingFormal", row[7]),
                             ("missingAuthors", row[6]), ("missingEvidence", row[10])):
            if not value:
                group[field] += 1
        if not row[5] and not row[7]:
            findings["No original or formal link"].append(key)
        tags = {tag for tag, path in row[10]}
        require(all(path in files for tag, path in row[10]), f"Unknown evidence path: {key}")
        if m["proofFiles"] is None:
            require(row[8] is None, f"Proof presence without a listing: {key}")
        else:
            require(type(row[8]) is bool, f"Missing proof indicator: {key}")
            if row[8]:
                matched.add(key)
        if row[4] == "reported":
            require("confirmed" in tags and row[8] is not False, f"Unsupported confirmation: {key}")
            if row[8] is None:
                findings["Confirmation with unknown proof presence"].append(key)
        reasons = sync.conflicts_for(tags, row[8])
        for reason in reasons:
            findings[reason].append(key)
        if reasons:
            group["conflicts"] += 1
        if row[4] == "unassessed":
            group["unassessed"] += 1
        stem = (sync.variant_parent(key) or key) if modern else re.split(r"\.variants?\.", key, maxsplit=1)[0]
        require(row[9] is (stem != key), f"Variant marker mismatch: {key}")
        if stem not in active:
            findings["Inferred parent absent"].append(key)
        if not modern:
            continue
        require(row[20] == m["revision"] and row[17] == reasons and row[16] == (stem if row[9] else ""),
                f"Revision, conflict or parent mismatch: {key}")
        if key in local:
            require(not row[7] and not row[8] and not tags and row[4] == "unassessed",
                    f"Upstream evidence attached to local problem: {key}")
            require(row[13] == "registry/problems.json" and row[5] == local[key]["ref"]
                    and row[14] == f"https://github.com/blakestone-x/Finish-Math-Responsibly/issues/{local[key]['issue']}",
                    f"Incorrect local issue or link: {key}")
        else:
            require(row[13] in files and row[14] == f"{sync.UP}/blob/{m['revision']}/{quote(row[13])}",
                    f"Metadata link differs from pinned input: {key}")
        require(all(path in files for path in row[19]), f"Unknown duplicate source: {key}")
        require(row[21] == sorted(aliases.get(key, [])), f"Relationship mismatch: {key}")
        # The textbook category is not retained in the export, so warmup outcomes are ambiguous.
        require(row[15] in {"warmup", "open", "known", "unformalized"}, f"Invalid input kind: {key}")
        if row[15] != "warmup":
            require(row[4] == sync.select_status({"kind": row[15]}, tags, row[8]),
                    f"Status inconsistent with source signals: {key}")
    if m["proofFiles"] is not None:
        require(len(matched) == m["matchedProofs"], "Matched proof count mismatch")
        if modern:
            unmatched = set(m["unmatchedProofs"])
            require(not unmatched & active and len(matched | unmatched) == m["proofFiles"]
                    and sync.sha(sync.encode(sorted(matched | unmatched))) == m["proofHash"],
                    "Proof inventory mismatch")
    if modern:
        sources = sync.source_stats(index.values())
        require(sources == m["sources"] and len(active) == m["active"]
                and len(index) - len(active) == m["archived"], "Collection coverage mismatch")
        for field in ("conflicts", "duplicates", "variants"):
            require(sum(s[field] for s in sources.values()) == m[field], f"Mismatched {field}")
        require(sorted(aliases.keys() - active) == m["unmatchedRelations"], "Unmatched relation count mismatch")
    for name in ("unmatchedEvidence", "unmatchedStatements", "unmatchedProofs", "unmatchedRelations"):
        ids = m.get(name) or []
        require(not active.intersection(ids), f"{name} contains an active ID")
        if ids:
            findings[name].extend(ids)
    if modern and journal["changes"]:
        latest = journal["history"][-1]
        require(latest["changes"] == journal["changes"] and latest["revision"] == m["revision"],
                "Latest journal batch differs from history")
    if previous:
        old, before, previous_journal = snapshot(previous)
        require(not before.keys() - index.keys(), "Previously published IDs disappeared")
        if old["schema"] == 2:
            history = previous_journal["history"]
            require(journal["history"][:len(history)] == history, "Journal history was rewritten")
        if old["sha256"] != m["sha256"]:
            if modern and journal["changes"]:
                require(journal["history"][-1]["previous"] == old["sha256"], "Incorrect previous snapshot")
            expected = [[key, live_status(before.get(key)), live_status(row)] for key, row in index.items()
                        if live_status(before.get(key)) != live_status(row)]
            observed = [t for t in journal["changes"] if t[1] != t[2]]
            require(sorted(expected) == sorted(observed), "Status transitions differ from previous snapshot")
            for key in sorted(active & before.keys()):
                if before[key][2] != index[key][2]:
                    findings["Collection changed"].append(key)
                if before[key][5] and not index[key][5]:
                    findings["Original link removed"].append(key)
    for key, prior, current in journal["changes"]:
        require((not modern or key in index) and (prior is None or prior in sync.STATUS) and (current is None or current in sync.STATUS)
                and live_status(index.get(key)) == current, f"Invalid journal event: {key}")
        if current is None:
            findings["Removed from active inputs"].append(key)
        elif prior in {"reported", "known", "flagged", "claimed"} and current in {"unassessed", "open"}:
            findings["Result or concern returned to unresolved status"].append(key)
    return dict(ok=True, schema=m["schema"], revision=m["revision"], active=len(active),
                archived=len(index)-len(active), checkedUpstream=bool(upstream), checkedPrevious=bool(previous),
                proofInventoryAvailable=m["proofFiles"] is not None, declaredDifferences=deltas,
                collections=groups, changes=len(journal["changes"]),
                findings={k: dict(count=len(v), examples=v[:examples]) for k, v in findings.items()})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=sync.ROOT / "dist")
    parser.add_argument("--registry", type=Path, default=sync.ROOT / "registry")
    parser.add_argument("--upstream", type=Path)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--examples", type=int, default=5)
    args = parser.parse_args()
    try:
        require(args.examples >= 0, "Example count must be nonnegative")
        result = audit(**vars(args))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError, EOFError, zlib.error) as exc:
        result = dict(ok=False, error=str(exc))
    print(json.dumps(result, ensure_ascii=False, sort_keys=True, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
