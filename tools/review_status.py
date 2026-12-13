#!/usr/bin/env python3
"""Compare the published review export with the local ledger without authenticating receipts."""
import argparse
import gzip
import sys
import zlib
from pathlib import Path

if __package__:
    from . import credit, research, review
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import credit
    import research
    import review


def catalog_ids(path):
    with gzip.open(path) as stream:
        catalog = review.parse(stream.read())
    columns, rows = catalog["columns"], catalog["rows"]
    review.require(isinstance(columns, list) and columns.count("id") == 1
                   and isinstance(rows, list), "invalid catalog")
    index = columns.index("id")
    ids = set()
    for row in rows:
        review.require(isinstance(row, list) and len(row) == len(columns), "invalid catalog row")
        key = row[index]
        review.require(isinstance(key, str) and key.strip() and key not in ids,
                       "invalid or duplicate catalog ID")
        ids.add(key)
    return ids


def status(dist, ledger, problem=None):
    ids = catalog_ids(dist / "catalog.json.gz")
    events = review.ledger(ledger)
    export = review.parse((dist / "reviews.json").read_bytes())
    # The export groups receipts by claim. Take the prefix in ledger order
    # so a skipped receipt cannot hide behind an interleaved claim history.
    claims = export.get("claims")
    review.require(isinstance(claims, list) and all(
        isinstance(claim, dict) and isinstance(claim.get("events"), list)
        for claim in claims), "invalid review export")
    count = sum(len(claim["events"]) for claim in claims)
    review.require(count <= len(events), "published history exceeds the ledger")
    published = review.check_export(export, ids, events[:count])
    complete = review.replay(events, ids)
    registry = review.parse((dist / "research.json").read_bytes())
    research.check(registry, ids, claims=complete["claims"])
    credit.check(review.parse((dist / "credit.json").read_bytes()), ids, claims=complete["claims"])
    # Scope only the report. Both replays must check identities, receipts and
    # competing conclusions across the entire snapshot.
    review.require(problem is None or problem in ids, "unknown problem")
    lengths = {claim["id"]: len(claim["events"]) for claim in published["claims"]
               if problem is None or claim["problem"] == problem}
    verified = {key for key in published["verified"] if problem is None or key == problem}

    # Replay retains submission order, even when the first pending events
    # arrive in a different order. New submissions have no published prefix.
    affected = []
    for claim in complete["claims"]:
        if problem is not None and claim["problem"] != problem:
            continue
        pending = claim["events"][lengths.get(claim["id"], 0):]
        if pending:
            affected.append(dict(id=claim["id"], pending=len(pending),
                                 challenges=sum(e["type"] == "challenge" for e in pending)))
    report = dict(state="pending" if affected else "current",
                  published_events=sum(lengths.values()), published_claims=len(lengths),
                  published_verified=len(verified),
                  pending_events=sum(a["pending"] for a in affected),
                  pending_claims=len(affected),
                  pending_challenges=sum(a["challenges"] for a in affected),
                  verification_removed=sorted(verified.difference(complete["verified"])))
    if problem is not None:
        report["affected"] = affected
    return report


def github_summary(report):
    # No receipt text, catalog identifiers or paths in the rendered summary.
    return (f"Review publication is {report['state']}. Offline replay only.\n\n"
            f"Published events: {report['published_events']}. "
            f"Published claims: {report['published_claims']}. "
            f"Published verified problems: {report['published_verified']}.\n\n"
            f"Pending events: {report['pending_events']}. "
            f"Claims affected: {report['pending_claims']}. "
            f"Pending challenges: {report['pending_challenges']}. "
            f"Problems that would lose verification: {len(report['verification_removed'])}.\n\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=Path("dist"))
    parser.add_argument("--ledger", type=Path, default=Path("ledger/events.jsonl"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--problem", metavar="ID",
                      help="report one catalog problem and its affected claims")
    mode.add_argument("--github-summary", type=Path, help="append counts to a GitHub step summary")
    args = parser.parse_args()
    report = status(args.dist, args.ledger, args.problem)
    if args.github_summary:
        inputs = (args.ledger, args.dist / "catalog.json.gz", args.dist / "reviews.json",
                  args.dist / "research.json", args.dist / "credit.json")
        if args.github_summary.exists():
            review.require(not any(args.github_summary.samefile(path) for path in inputs),
                           "summary path matches an input file")
        with args.github_summary.open("a", encoding="utf-8") as stream:
            stream.write(github_summary(report))
    print(review.encode(report))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, EOFError, zlib.error) as error:
        sys.exit(f"Review status: {error}")
