#!/usr/bin/env python3
"""Export a non-exclusive research brief by catalog ID, or freeze all curated briefs."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re
import sys
from urllib.parse import quote

if __package__:
    from . import api, review, sync
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import api
    import review
    import sync

DIST = api.ROOT / "dist"
INPUTS = ("catalog.json.gz", "manifest.json", "dossiers.json", "reviews.json", "research.json")
GITHUB = "https://github.com"
PIN = re.compile("[0-9a-f]{40}")
HASH = re.compile("[0-9a-f]{64}")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


def parse(raw):
    return json.loads(raw, object_pairs_hook=sync.unique_keys)


def load(folder):
    # Hash exactly the bytes parsed, including each independently updated side file.
    raw = {name: (folder / name).read_bytes() for name in INPUTS}
    hashes = {name: sync.sha(data) for name, data in raw.items()}
    manifest = parse(raw["manifest.json"])
    require(hashes["catalog.json.gz"] == manifest["sha256"], "catalog SHA-256 mismatch")
    catalog = parse(gzip.decompress(raw["catalog.json.gz"]))
    meta = catalog["meta"]
    require(meta["schema"] == 2 and PIN.fullmatch(meta["revision"])
            and all(manifest.get(k) == v for k, v in meta.items())
            and len(catalog["rows"]) == meta["total"]
            and len(set(catalog["columns"])) == len(catalog["columns"]),
            "inconsistent schema 2 catalog")
    index = api.Index(catalog, parse(raw["reviews.json"]), parse(raw["dossiers.json"]),
                      parse(raw["research.json"]))
    snapshot = dict(schema=2, revision=meta["revision"], synced=meta["synced"], sha256=hashes)
    return index, snapshot


def flags(brief):
    evidence = brief["evidence"]
    result = dict(catalogConflict=bool(evidence["conflicts"]),
                contestedReview=any(c["status"] == "contested" for c in evidence["claims"]),
                statusUnknown=brief["status"] == "unassessed",
                statementFlagged=brief["status"] == "flagged",
                statementMissing=not brief["statement"],
                sourceLinkMissing=not evidence["source"],
                sourceLinkShared=brief["sourceLinkCount"] > 1,
                formalLinkMissing=not evidence["formal"],
                proofPresenceUnknown=evidence["proof"] is None)
    # Earlier frozen editions predate the separate editorial reference.
    if "sourceMismatch" in evidence:
        result["sourceMismatch"] = evidence["sourceMismatch"]
    return result


def proof_url(pid, revision, present):
    if present is True:
        return f"{sync.UP}/blob/{revision}/proofs/{quote(pid, safe='')}.lean"
    return None


def assignment(index, snapshot, counts, pid):
    require(pid in index.rows, f"unknown problem ID {pid!r}")
    row = index.rows[pid]
    data = index.detail(pid, "assignment")
    dossier = index.dossiers.get(pid, {})
    data.update(schema=1, snapshot=snapshot, sourceRevision=row["sourceRevision"],
                source=row["source"], sourceLinkCount=counts[row["url"]],
                authors=row["authors"], fields=row["fields"],
                origin=row["origin"], variant=row["variant"], parent=row["parent"],
                editorial={key: dossier[key] for key in (
                    "proposer", "year", "significance", "difficulty", "progress", "timeline"
                ) if key in dossier})
    data["flags"] = flags(data)
    data["sourceLimit"] = (
        "This archived assessment belongs to the last recorded source revision. Check the current source."
        if data["archived"] else
        "This assessment comes from a snapshot. Check the current source, prior work and corrections."
    ) + " A proof filename alone cannot establish correctness."
    if data["flags"]["sourceMismatch"]:
        data["sourceLimit"] += " The imported link points to twin primes. Use the recommended reference for this target."
    elif data["flags"]["sourceLinkShared"]:
        data["sourceLimit"] += " Several IDs share this URL. Check that the linked section covers this target."
    data["evidence"]["proofUrl"] = proof_url(pid, row["sourceRevision"], row["proof"])
    data["statementLimit"] = (
        "This editorial synopsis may omit hypotheses. Check domains, quantifiers and variants against the source."
        if data["statement"] else
        "No editorial statement is recorded. Retrieve the original and check its scope before starting."
    )
    data["githubOrigin"] = GITHUB
    data["submit"] = {k: v.removeprefix(GITHUB) for k, v in data["submit"].items()}
    return dict(brief=data, sha256=sync.sha(encode(data)))


def export(index, snapshot, pid=None):
    counts = Counter(r["url"] for r in index.rows.values() if r["url"])
    if pid is not None:
        return assignment(index, snapshot, counts, pid)
    require(index.dossiers, "no curated dossiers")
    items = {p: assignment(index, snapshot, counts, p) for p in sorted(index.dossiers)}
    return dict(schema=1, snapshot=snapshot, assignments=items,
                assignmentsSha256=sync.sha(encode(items)))


def check(document):
    """Check an archived edition independently of any newer local snapshot."""
    if "assignments" in document:
        require(set(document) == {"schema", "snapshot", "assignments", "assignmentsSha256"}
                and document["schema"] == 1, "invalid collection")
        snapshot, items = document["snapshot"], document["assignments"]
        require(items and sync.sha(encode(items)) == document["assignmentsSha256"],
                "assignment collection digest mismatch")
    else:
        snapshot = document["brief"]["snapshot"]
        items = {document["brief"]["id"]: document}
    hashes = snapshot["sha256"]
    require(set(snapshot) == {"schema", "synced", "revision", "sha256"}
            and snapshot["schema"] == 2 and PIN.fullmatch(snapshot["revision"])
            and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", snapshot["synced"])
            and set(hashes) == set(INPUTS) and all(HASH.fullmatch(h) for h in hashes.values()),
            "invalid snapshot metadata")
    claims, verified = [], []
    for pid, item in items.items():
        b = item["brief"]
        require(set(item) == {"brief", "sha256"} and sync.sha(encode(b)) == item["sha256"],
                f"brief digest mismatch for {pid}")
        require(b["schema"] == 1 and b["id"] == pid and b["exclusive"] is False
                and b["snapshot"] == snapshot and b["revision"] == snapshot["revision"]
                and PIN.fullmatch(b["sourceRevision"]) and type(b["archived"]) is bool
                and (b["archived"] or b["sourceRevision"] == b["revision"])
                and type(b["sourceLinkCount"]) is int and b["sourceLinkCount"] >= 0
                and bool(b["sourceLinkCount"]) == bool(b["evidence"]["source"])
                and (b["evidence"]["proof"] is None or type(b["evidence"]["proof"]) is bool)
                and b["status"] in sync.STATUS and b["flags"] == flags(b)
                and b["sourceLimit"] and b["statementLimit"], f"inconsistent brief for {pid}")
        expected = {kind: f"{api.ISSUES.removeprefix(GITHUB)}?template={kind}.yml&problem={quote(pid, safe='')}"
                    for kind in ("research", "proof", "correction")}
        require(b["githubOrigin"] == GITHUB and b["submit"] == expected, f"invalid intake for {pid}")
        require(b["evidence"]["proofUrl"] == proof_url(pid, b["sourceRevision"], b["evidence"]["proof"]),
                f"invalid proof reference for {pid}")
        evidence = b["evidence"]
        require(type(evidence["verified"]) is bool and isinstance(evidence["claims"], list)
                and all(isinstance(c, dict) and c.get("problem") == pid for c in evidence["claims"]),
                f"invalid review evidence for {pid}")
        if "verificationStatus" in evidence:
            expected_status = "verified_here" if evidence["verified"] else "no_current_verification"
            require(evidence["verificationStatus"] == expected_status, f"wrong review status for {pid}")
        claims.extend(evidence["claims"])
        if evidence["verified"]:
            verified.append(pid)
        if "recommendedReference" in evidence or "sourceMismatch" in evidence:
            ref = api.reference(dict(id=pid, url=evidence["source"], formal=evidence["formal"],
                                     metadataUrl=evidence["metadata"]))
            require(evidence["recommendedReference"] == ref["recommendedReference"]
                    and evidence["sourceMismatch"] is ref["sourceMismatch"],
                    f"invalid recommended reference for {pid}")
    # A digest alone does not show whether the supplied decisions follow from
    # the receipts. Replay the entire collection to catch reused identities.
    review.check_export(dict(claims=claims, verified=sorted(verified)), items.keys())
    return len(items)


def verify(path, folder=None):
    raw = path.read_bytes()
    document = parse(raw)
    count = check(document)
    require(raw == encode(document) + b"\n", "noncanonical file encoding")
    if folder is not None:
        pid = None if "assignments" in document else document["brief"]["id"]
        rebuilt = export(*load(folder), pid)
        require(encode(document) == encode(rebuilt), "briefs differ from the supplied snapshot")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("id", nargs="?", help="exact case-sensitive ID, including archived IDs")
    mode.add_argument("--dossiers", action="store_true", help="export all curated dossiers")
    mode.add_argument("--check", type=Path, help="verify a single brief or a curated collection")
    parser.add_argument("--dist", type=Path, help="read this snapshot, or also replay it with --check")
    parser.add_argument("--output", "-o", type=Path, help="write JSON here instead of stdout")
    args = parser.parse_args()
    if args.check:
        if args.output:
            parser.error("--check does not write output")
        count = verify(args.check, args.dist)
        mode = "including snapshot replay" if args.dist else "without snapshot replay"
        noun = "brief" if count == 1 else "briefs"
        print(f"Checked {count} {noun} {mode}.")
        return
    document = export(*load(args.dist or DIST), args.id)
    check(document)
    raw = encode(document) + b"\n"
    if args.output:
        tmp = args.output.with_name(args.output.name + ".part")
        tmp.write_bytes(raw)
        tmp.replace(args.output)
    else:
        sys.stdout.buffer.write(raw)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, AttributeError, EOFError) as error:
        sys.exit(f"Brief: {error}")
