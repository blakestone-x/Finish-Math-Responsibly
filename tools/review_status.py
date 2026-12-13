#!/usr/bin/env python3
"""Compare the published review export with the local ledger without authenticating receipts."""
import argparse
import gzip
import sys
import zlib
from pathlib import Path

if __package__:
    from . import review
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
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


def status(dist, ledger):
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
    pending = events[count:]
    return dict(state="pending" if pending else "current",
                published_events=count, published_claims=len(published["claims"]),
                published_verified=len(published["verified"]), pending_events=len(pending),
                pending_claims=len({event["id"] for event in pending}),
                pending_challenges=sum(event["type"] == "challenge" for event in pending),
                verification_removed=sorted(set(published["verified"]) - set(complete["verified"])))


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
    parser.add_argument("--github-summary", type=Path, help="append counts to a GitHub step summary")
    args = parser.parse_args()
    report = status(args.dist, args.ledger)
    if args.github_summary:
        inputs = (args.ledger, args.dist / "catalog.json.gz", args.dist / "reviews.json")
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
