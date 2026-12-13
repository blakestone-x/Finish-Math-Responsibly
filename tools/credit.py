#!/usr/bin/env python3
"""Validate, query or append to the public attribution register. Python 3.10+."""
import argparse
from datetime import date, datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

if __package__:
    from . import review
else:
    # In isolated CI use the trusted review.py staged beside this script.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import review

require = review.require
ROLES = set("""proposer prior_work proof counterexample key_idea partial_result computation
exposition translation formalization target statement_review proof_review replication
gap_report correction curation software archive ai_tool operator other""".split())
COMMON = {"id", "type", "problem", "recorded", "date", "basis", "evidence", "note"}
KINDS = ("record", "correct", "dispute", "uphold", "withdraw")
STATEMENT = ("I agree with this credit decision as an independent human reviewer. "
             "I have no material conflict and did not decide the disputed matter.")


def text(value):
    require(isinstance(value, str) and value.strip() == value and value
            and value.isprintable() and len(value) <= 8000, "expected printable one-line text")


def check_contributions(items):
    require(isinstance(items, list) and items, "expected contributions")
    seen = set()
    for item in items:
        require(isinstance(item, dict) and set(item) == {"name", "role", "contribution", "source"},
                "invalid contribution fields")
        for value in item.values():
            text(value)
        require(item["role"] in ROLES, "unknown role")
        key = review.encode(item)
        require(key not in seen, "duplicate contribution")
        seen.add(key)


def with_sidecar(event, companion):
    require(set(companion) == {"version", "problem", "artifact_sha256", "contributions"}
            and type(companion["version"]) is int and companion["version"] == 1,
            "expected a version 1 artifact credit file")
    require(event.get("problem") == companion["problem"], "different sidecar problem")
    require(not {"artifact_sha256", "contributions"} & event.keys(), "ambiguous sidecar")
    return dict(event, artifact_sha256=companion["artifact_sha256"],
                contributions=companion["contributions"])


def validate(event, today):
    require(isinstance(event, dict) and event.get("type") in KINDS, "invalid event type")
    kind = event["type"]
    fields = set(COMMON)
    if kind != "record":
        fields.add("previous")
    if kind in ("record", "correct"):
        fields.add("contributions")
        if "artifact_sha256" in event:
            fields.add("artifact_sha256")
    if "approvals" in event:
        fields.add("approvals")
    require(set(event) == fields, "missing or unexpected event fields")
    for field in fields - {"contributions", "approvals"}:
        text(event[field])
    require(re.fullmatch(r"[a-z][a-z0-9-]{0,79}", event["id"]), "invalid event ID")
    require(event["basis"] in ("primary", "secondary", "attestation", "discussion"),
            "invalid evidence basis")
    link = event["evidence"]
    url = urlsplit(link)
    require(link.startswith("https://") and url.hostname and url.port != 0
            and not url.netloc.endswith(":") and "@" not in url.netloc
            and not re.search(r"[\s\\]", link), "invalid HTTPS evidence URL")
    stamp = date.fromisoformat(event["recorded"])
    require(stamp.isoformat() == event["recorded"] and stamp <= today, "invalid recording date")
    when = event["date"]
    if when != "unknown":
        require(re.fullmatch(r"[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?", when),
                "invalid evidence date")
        earliest = date.fromisoformat(when + "-01" * (2 - when.count("-")))
        require(earliest <= stamp, "evidence postdates entry")
    if "contributions" in fields:
        check_contributions(event["contributions"])
    if "artifact_sha256" in fields:
        require(review.HASH.fullmatch(event["artifact_sha256"]), "invalid artifact digest")


def heading(event, history):
    # Bind the prior record as well as the proposed decision. The eventual
    # registration date and links to the votes are unknown at deliberation time.
    payload = {k: v for k, v in event.items() if k not in ("approvals", "recorded")}
    digest = hashlib.sha256(review.encode([history, payload]).encode()).hexdigest()
    return f"FMR credit v1 {digest}\n\n{STATEMENT}\n\n"


def decision_heading(data, event):
    validate(event, datetime.now(timezone.utc).date())
    require(event["type"] in ("correct", "uphold", "withdraw"), "expected a credit decision")
    events = data["events"]
    require(all(e["id"] != event["id"] for e in events), "duplicate event ID")
    for record in data["records"].values():
        if events[record["history"][-1]]["id"] == event["previous"]:
            history = [events[i] for i in record["history"]]
            require(record["status"] == "disputed" or
                    (event["type"] == "correct" and any("approvals" in e for e in history)),
                    "no contested decision pending")
            require(history[-1]["recorded"] <= event["recorded"]
                    and history[0]["problem"] == event["problem"], "wrong date or problem")
            if event["type"] == "correct":
                require(history[0].get("artifact_sha256") == event.get("artifact_sha256"),
                        "different artifact requires a new record")
            return heading(event, history)
    raise ValueError("expected latest event ID")


def check_votes(event, history, excluded, comments, online):
    votes = event.get("approvals")
    require(isinstance(votes, list) and len(votes) >= 2, "two independent decisions required")
    issue = None
    for vote in votes:
        require(isinstance(vote, dict) and set(vote) == {"actor_id", "url", "reasons"},
                "invalid approval fields")
        actor = vote["actor_id"]
        require(review.safe_id(actor) and actor not in excluded,
                "duplicate or previously involved decision maker")
        excluded.add(actor)
        text(vote["url"])
        text(vote["reasons"])
        match = review.RECEIPT.fullmatch(vote["url"])
        require(match and match[2] not in comments, "invalid or reused approval link")
        if issue is None:
            issue = match[1]
        require(match[1] == issue, "approvals for a decision must be on the same issue")
        comments.add(match[2])
        if online:
            comment = review.fetch_comment(match[2])
            user = comment["user"]
            require(comment["html_url"].lower() == vote["url"].lower()
                    and comment["created_at"] == comment["updated_at"]
                    and history[-1]["recorded"] <= comment["created_at"][:10] <= event["recorded"]
                    and user["type"] == "User" and review.safe_id(user["id"]) and user["id"] == actor,
                    "wrong, edited or late approval")
            body = comment["body"].replace("\r\n", "\n").strip()
            require(body == heading(event, history) + vote["reasons"],
                    "expected agreement on this decision and public reasons")


def rebuild(events, ids, online=False, *, claims=()):
    """Derive every visible state and index from the event sequence."""
    require(isinstance(events, list), "expected events array")
    today = datetime.now(timezone.utc).date()
    roots, records, problems, contributors, voters = {}, {}, {}, {}, {}
    # Claims come from review.replay or check_export. A comment ID belongs
    # to one receipt, even if someone changes the issue number in the URL.
    comments = {review.RECEIPT.fullmatch(event["url"])[2]
                for claim in claims for event in claim["events"]}
    for i, event in enumerate(events):
        try:
            validate(event, today)
            key, kind, problem = event["id"], event["type"], event["problem"]
            require(key not in roots, "duplicate event ID")
            require(problem in ids, "unknown problem")
            if kind == "record":
                root = key
                problems.setdefault(problem, []).append(root)
                records[root] = dict(status="documented", current=i, history=[])
                voters[root] = set()
            else:
                previous = event["previous"]
                require(previous in roots, "missing earlier event")
                root = roots[previous]
                last = events[records[root]["history"][-1]]
                require(last["id"] == previous and last["problem"] == problem,
                        "expected latest event for the same problem")
                require(last["recorded"] <= event["recorded"], "backdated change")

            record = records[root]
            pending = record["status"] == "disputed"
            if kind in ("uphold", "withdraw"):
                require(pending, "no pending dispute")
            if kind == "correct":
                original = events[record["history"][0]]
                require(event.get("artifact_sha256") == original.get("artifact_sha256"),
                        "different artifact requires a new record")
            # A previous dispute cannot be bypassed by a later unilateral correction.
            if kind in ("correct", "uphold", "withdraw") and (pending or voters[root]):
                history = [events[j] for j in record["history"]]
                check_votes(event, history, voters[root], comments, online)
            else:
                require("approvals" not in event, "unexpected approvals")
            if kind == "dispute":
                record["status"] = "disputed"
            else:
                if kind == "withdraw":
                    record["current"] = None
                elif kind in ("record", "correct"):
                    record["current"] = i
                record["status"] = "withdrawn" if record["current"] is None else "documented"
            record["history"].append(i)
            roots[key] = root
            for item in event.get("contributions", []):
                name = item["name"]
                if name.casefold() != "unknown":
                    contributors.setdefault(name, {})[root] = None
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"credit event {i + 1}: {exc}") from exc
    return dict(schema=1, events=events, records=records, byProblem=problems,
                byContributor={k: list(v) for k, v in sorted(contributors.items())})


def check(data, ids, base=None, online=False, *, claims=()):
    if base is not None:
        old = base["events"]
        require(review.encode(data["events"][:len(old)]) == review.encode(old),
                "credit history is append-only")
    expected = rebuild(data["events"], ids, online, claims=claims)
    # Unlike Python equality this distinguishes true from 1 in indexes.
    require(review.encode(data) == review.encode(expected), "stale or invalid credit register")


def histories(data, index, label):
    for root in data[index].get(label, []):
        record = data["records"][root]
        yield dict(id=root, status=record["status"],
                   current=None if record["current"] is None else data["events"][record["current"]]["id"],
                   events=[data["events"][i] for i in record["history"]])


def write(path, data):
    require(not path.is_symlink() and not path.parent.is_symlink(), "refusing symlink output")
    with TemporaryDirectory(dir=path.parent) as tmp:
        staged = Path(tmp) / "credit.json"
        staged.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        staged.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--registry", type=Path, default=Path("dist/credit.json"))
    parser.add_argument("--catalog", type=Path, default=Path("dist/catalog.json.gz"))
    parser.add_argument("--base", type=Path, help="trusted earlier credit.json")
    parser.add_argument("--review-ledger", type=Path,
                        help="replay reviews offline and reserve every review comment ID")
    parser.add_argument("--online", action="store_true", help="check decision comments on GitHub")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--contributor", help="print histories for an exact credit label")
    modes.add_argument("--problem", help="print histories for an exact catalog ID")
    modes.add_argument("--append", type=Path, help="append a moderated event file")
    modes.add_argument("--decision", type=Path, help="print the approval heading for a proposed event")
    parser.add_argument("--sidecar", type=Path, help="attach a v1 credit file to a record or correction")
    args = parser.parse_args()
    if args.sidecar and not (args.append or args.decision):
        parser.error("--sidecar requires --append or --decision")
    with gzip.open(args.catalog) as stream:
        catalog = review.parse(stream.read())
    column = catalog["columns"].index("id")
    ids = {row[column] for row in catalog["rows"]}
    data = review.parse(args.registry.read_bytes())
    base = review.parse(args.base.read_bytes()) if args.base else None
    claims = ()
    if args.review_ledger is not None:
        claims = review.replay(review.ledger(args.review_ledger), ids)["claims"]
    check(data, ids, base, args.online and not args.append, claims=claims)
    if args.append or args.decision:
        event = review.parse((args.append or args.decision).read_bytes())
        if args.sidecar:
            event = with_sidecar(event, review.parse(args.sidecar.read_bytes()))
        if args.decision:
            print(decision_heading(data, event), end="")
            return
        require(args.online or "approvals" not in event, "use --online to append a decision")
        data = rebuild([*data["events"], event], ids, args.online, claims=claims)
        write(args.registry, data)
    if args.contributor is not None or args.problem is not None:
        key = "byContributor" if args.contributor is not None else "byProblem"
        label = args.contributor if args.contributor is not None else args.problem
        print(json.dumps(list(histories(data, key, label)), ensure_ascii=False, indent=2))
    else:
        count = sum(len(e.get("approvals", [])) for e in data["events"])
        print(len(data["events"]), "credit events checked.",
              f"{count} decision comments authenticated." if args.online else "Offline structure check only.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, TypeError, IndexError) as exc:
        sys.exit(f"Credit register: {exc}")
