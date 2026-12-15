#!/usr/bin/env python3
"""Prepare or replay one reviewer's offline statement comparisons. No approval or execution."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import stat
import sys
from urllib.parse import unquote, urlsplit
import zlib

if __package__:
    from . import attestation, review, scope_pins
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import attestation
    import review
    import scope_pins

require = attestation.require
REPORT_LIMIT = 256 * 1024
FILE_LIMIT = 110 * 1024 * 1024
DETAILS = ("domains", "hypotheses", "conclusion", "limitations")
FINDINGS = ("exact", "partial", "mismatch", "uncertain")


def read_file(path, limit, *, report=False):
    """Only open caller-supplied files. Never resolve paths found inside a report."""
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), "rb") as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= limit,
                "expected a nonempty, bounded regular file")
        digest, size = sha256(), 0
        raw = bytearray() if report else None
        while chunk := stream.read(65536):
            size += len(chunk)
            require(size <= limit, "file too large")
            digest.update(chunk)
            if report:
                raw.extend(chunk)
        require(size == info.st_size, "file size changed during read")
    return digest.hexdigest(), size, raw


def check_artifact(path, edit):
    digest, size, _ = read_file(path, FILE_LIMIT)
    require((digest, size) == (edit["sha256"], edit["size"]),
            "artifact bytes differ from the selected archive edit")


def comparison(report, expected):
    fields = {"reviewer", "ai", "finding", *DETAILS}
    require(type(report) is dict and report.keys() == expected.keys() | fields,
            "missing or unexpected report fields")
    # Python equality alone conflates integer and boolean JSON values.
    for name, value in expected.items():
        require(review.encode(report[name]) == review.encode(value), f"different {name}")
    require(review.LOGIN.fullmatch(attestation.text(report["reviewer"])), "invalid reviewer")
    require(report["finding"] in FINDINGS, "expected a statement finding")
    if report["ai"] != "none":
        attestation.text(report["ai"])
    for key in DETAILS:
        require(any(c.isalnum() for c in attestation.text(report[key])), f"explain {key}")
    require(sum(len(report[key]) for key in DETAILS) >= 40, "incomplete comparison")


def replay(entries, pins, common):
    history, previous, reviewer = [], None, None
    seen = set()
    for report_path, artifact_path in entries:
        digest, _, raw = read_file(report_path, REPORT_LIMIT, report=True)
        report = attestation.parse(raw)
        require(type(report) is dict and type(report.get("edit")) is dict, "missing edit")
        commit = report["edit"].get("commit")
        require(type(commit) is str, "missing edit commit")
        edit = pins.edit(commit)
        comparison(report, dict(common, edit=edit, previous=previous))
        if history:
            require(pins.order(history[-1]["commit"]) <= pins.order(commit),
                    "earlier edit after a later one")
            require(report["reviewer"].lower() == reviewer.lower(), "different reviewer")
        else:
            reviewer = report["reviewer"]
        check_artifact(artifact_path, edit)
        # Changing serialization or the predecessor alone is not a correction.
        key = review.encode([commit, report["finding"], report["ai"], *[report[k] for k in DETAILS]])
        require(key not in seen, "repeated finding without a change")
        seen.add(key)
        history.append(dict(commit=commit, artifact_sha256=edit["sha256"],
                            finding=report["finding"], previous=previous, report_sha256=digest))
        previous = digest
    return history, previous, reviewer


def check_source(target, source):
    # Several unrelated problems have imported links to the twin-prime section.
    # Leave space for independent references beyond our editorial suggestions.
    if target["sourceMismatch"]:
        def location(url):
            parts = urlsplit(url)
            return (parts.hostname.rstrip(".").casefold(), parts.port or 443,
                    unquote(parts.path), unquote(parts.fragment))

        require(location(source) != location(target["url"]),
                "known incorrect catalog link, consult the recommended reference")


def run(args):
    prepare = args.mode == "prepare"
    require(prepare == (args.artifact is not None), "prepare requires --artifact, check uses --entry")
    require(prepare or args.entry, "check needs at least one --entry REPORT ARTIFACT")
    selectors = (args.ledger, args.claim, args.round, args.submission)
    binding = any(value is not None for value in selectors)
    if binding:
        require(not prepare and all(value is not None for value in selectors),
                "use --ledger, --claim, --round and --submission together with check")
    require(not prepare or args.expect_report is None, "--expect-report requires check")
    attestation.url(args.source)
    pins = scope_pins.Pins(args.dist, args.problem, args.path)
    selected = pins.edit(args.commit)
    check_source(pins.target, args.source)
    statement, _, _ = read_file(args.statement, FILE_LIMIT)
    common = dict(schema=1, target=pins.target, source=args.source, statement_sha256=statement)
    history, previous, reviewer = replay(args.entry, pins, common)

    if prepare:
        if history:
            require(pins.order(history[-1]["commit"]) <= pins.order(args.commit),
                    "cannot append an earlier edit")
        check_artifact(args.artifact, selected)
        return dict(common, edit=selected, previous=previous, reviewer=reviewer or "",
                    ai="", finding="", **dict.fromkeys(DETAILS, ""))

    require(history[-1]["commit"] == args.commit, "last report concerns a different edit")
    if args.expect_report is not None:
        require(previous == args.expect_report, "unexpected final report digest")
    result = dict(common, edit=selected, history=history, reviewer=reviewer,
                  catalog_sha256=pins.catalog_sha256, feed_sha256=pins.feed_sha256,
                  report_pin_checked=args.expect_report is not None,
                  result="structure-and-bytes-only", approval=False, executed=False,
                  verified=False, reviewer_authenticated=False, statement_equivalence_checked=False,
                  matches_recommended_url=args.source == pins.target["recommendedReference"])
    if binding:
        hashes = dict(statement_sha256=statement, artifact_sha256=selected["sha256"])
        result["binding"] = attestation.bind_claim(*selectors, args.problem, hashes)
        result["binding"]["archive_edit_authenticated"] = False
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("mode", choices=("prepare", "check"))
    parser.add_argument("--dist", type=Path, default=Path("dist"), help="trusted FMR edition")
    parser.add_argument("--problem", required=True, help="exact catalog ID")
    parser.add_argument("--path", required=True, help="archive path, never opened directly")
    parser.add_argument("--commit", required=True, help="full math commit editing that path")
    parser.add_argument("--source", required=True, help="HTTPS reference for the exact statement")
    parser.add_argument("--statement", type=Path, required=True, help="local statement bytes")
    parser.add_argument("--artifact", type=Path, help="prepare a draft for these local bytes")
    parser.add_argument("--entry", nargs=2, type=Path, action="append", default=[],
                        metavar=("REPORT", "ARTIFACT"), help="local comparison and bytes, oldest first")
    parser.add_argument("--expect-report", help="trusted SHA-256 of the last report")
    parser.add_argument("--ledger", type=Path, help="optional trusted offline review ledger")
    parser.add_argument("--claim", help="claim ID for final bytes")
    parser.add_argument("--round", type=int, help="current claim round")
    parser.add_argument("--submission", help="original submission digest")
    print(json.dumps(run(parser.parse_args()), indent=2, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, IndexError, RecursionError, EOFError, zlib.error) as error:
        sys.exit(f"Comparison rejected: {error}")
