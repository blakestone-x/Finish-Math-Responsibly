#!/usr/bin/env python3
"""Replay the public review ledger. Only GitHub can supply receipt identities and times."""

import argparse
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

REPO = "blakestone-x/Finish-Math-Responsibly"
RECEIPT = re.compile(
    rf"https://github\.com/{re.escape(REPO)}/issues/([1-9]\d*)#issuecomment-([1-9]\d*)",
    re.ASCII | re.I,
)
LOGIN = re.compile(r"[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}", re.ASCII | re.I)
HASH = re.compile("[a-f0-9]{64}")
REQUIRED_METADATA = {"at", "url", "actor_id"}
METADATA = REQUIRED_METADATA | {"excluded_ids"}
COMMON = {"id", "type", "actor", "round", "statement_sha256", "artifact_sha256", "ai"}
REVIEW = {"independent", "human", "notes", "evidence", "submission"}
FIELDS = {
    "submit": {"title", "problem", "kind", "credits", "participants", "conflicts",
               "artifact", "statement"},
    "statement": REVIEW | {"novelty", "prior_work"},
    "proof": REVIEW | {"method"},
    **{kind: {"submission", "notes", "evidence"}
       for kind in ("challenge", "reopen", "withdraw", "retract")},
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique_keys(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate JSON key")
    return obj


def parse(raw):
    obj = json.loads(raw, object_pairs_hook=unique_keys)
    require(isinstance(obj, dict), "expected an event object")
    return obj


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def payload(event):
    return {k: v for k, v in event.items() if k not in METADATA}


def digest(event):
    return hashlib.sha256(encode(payload(event)).encode()).hexdigest()


def receipt(event):
    # The actor publishes both the digest and exactly what they are attesting to.
    return f"FMR v1 {digest(event)}\n\n```json\n{encode(payload(event))}\n```"


def validate(event):
    kind = event.get("type")
    require(isinstance(kind, str) and kind in FIELDS, "unknown event type")
    expected = COMMON | FIELDS[kind]
    require(set(event) == expected, f"missing or unexpected fields: {sorted(set(event) ^ expected)}")
    for key in expected - {"participants", "conflicts", "round", "independent", "human"}:
        value = event[key]
        require(isinstance(value, str) and 0 < len(value.strip()) <= 8000
                and value.isprintable(), f"invalid text for {key}")
    require(LOGIN.fullmatch(event["actor"]), "invalid GitHub actor")
    require(re.fullmatch(r"FMR-[1-9][0-9]*", event["id"]), "invalid claim id")
    require(type(event["round"]) is int and event["round"] >= 1, "invalid round")
    for field in ("artifact_sha256", "statement_sha256", "submission"):
        if field in event:
            require(HASH.fullmatch(event[field]), f"invalid {field}")
    for key in ("artifact", "statement", "evidence"):
        if key in event:
            url = urlsplit(event[key])
            # urlsplit defers port validation until the port attribute is read.
            require(url.port != 0 and not url.netloc.endswith(":"), f"invalid port for {key}")
            require(url.scheme == "https" and url.hostname and "@" not in url.netloc
                    and not re.search(r"[\s\\]", event[key]), f"invalid https URL for {key}")
    if kind == "submit":
        require(event["round"] == 1, "submission must use round 1")
        require(event["kind"] in ("proof", "disproof", "formalization", "partial"), "invalid kind")
        for key in ("participants", "conflicts"):
            names = event[key]
            require(isinstance(names, list) and all(isinstance(n, str) and LOGIN.fullmatch(n)
                    for n in names), f"expected GitHub logins in {key}")
            require(len(names) == len(set(n.lower() for n in names)), f"duplicate login in {key}")
        require(event["actor"].lower() in {n.lower() for n in event["participants"]},
                "include the submitter in participants")
    if kind in ("statement", "proof"):
        require(event["independent"] is True and event["human"] is True,
                "a human must attest to independence")
        if kind == "statement":
            require(event["novelty"] in ("new", "known", "uncertain"), "invalid novelty")
        else:
            require(event["method"] in ("manuscript", "formal", "computational"), "invalid review method")
    require(len(receipt(event)) <= 60000, "receipt too long")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("GitHub redirected the receipt request")


def github_json(path):
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "FMR-review-ledger"}
    if token := os.getenv("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    req = Request(f"https://api.github.com/{path}", headers=headers)
    with build_opener(NoRedirect).open(req, timeout=20) as response:
        return json.load(response)


def fetch_comment(comment_id):
    return github_json(f"repos/{REPO}/issues/comments/{int(comment_id)}")


def fetch_user(login):
    require(isinstance(login, str) and LOGIN.fullmatch(login), "invalid GitHub login")
    return github_json(f"users/{login}")


def safe_id(value):
    # Published IDs are compared as exact integers by browser clients.
    return type(value) is int and 0 < value < 2**53


def account_id(user, login):
    require(isinstance(user, dict) and user.get("type") == "User"
            and isinstance(user.get("login"), str) and LOGIN.fullmatch(user["login"])
            and user["login"].lower() == login.lower(), "wrong GitHub user")
    require(safe_id(user.get("id")), "invalid GitHub account ID")
    return user["id"]


def exclusions(event):
    if event["type"] != "submit":
        return set()
    return {name.lower() for name in event["participants"] + event["conflicts"]} - {
        event["actor"].lower()}


def check_exclusions(event):
    names = exclusions(event)
    if not names:
        require("excluded_ids" not in event, "unexpected excluded_ids")
        return
    ids = event.get("excluded_ids")
    require(isinstance(ids, dict) and ids.keys() == names, "missing or unexpected excluded_ids")
    require(all(safe_id(value) for value in ids.values()), "invalid excluded account ID")
    require(len(set(ids.values())) == len(ids) and event["actor_id"] not in ids.values(),
            "duplicate or author ID in excluded_ids")


def resolve_exclusion(login, resolved):
    # A single replay can cover many claims with the same collaborators.
    # Never reuse a lookup across separate publication attempts.
    if login not in resolved:
        try:
            resolved[login] = account_id(fetch_user(login), login)
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise ValueError(f"cannot confirm excluded GitHub account @{login}") from error
    return resolved[login]


def record(url, *, resolved=None):
    match = RECEIPT.fullmatch(url)
    require(match, "expected a public issue comment in this repository")
    comment = fetch_comment(match[2])
    require(comment["html_url"].lower() == url.lower(), "wrong GitHub receipt link")
    require(comment["created_at"] == comment["updated_at"], "receipt was edited")
    user = comment["user"]
    body = comment["body"].replace("\r\n", "\n").strip()
    lines = body.split("\n")
    require(len(lines) == 5, "expected the complete generated receipt comment")
    event = parse(lines[3])
    validate(event)
    require(receipt(event) == body, "comment differs from signed-off payload")
    actor_id = account_id(user, event["actor"])
    require(event["id"] == f"FMR-{match[1]}", "wrong issue number")
    recorded = dict(event, at=comment["created_at"], actor_id=actor_id, url=url)
    # Derive bindings from GitHub, never from user-provided receipt fields.
    if names := exclusions(event):
        if resolved is None:
            resolved = {}
        recorded["excluded_ids"] = {name: resolve_exclusion(name, resolved) for name in sorted(names)}
    check_exclusions(recorded)
    return recorded


def transition(claim, event):
    kind, actor = event["type"], event["actor"].lower()
    state = claim["status"]
    require(state not in ("withdrawn", "retracted"), "terminal claim")
    require(event["submission"] == claim["submission"], "different submission digest")
    for key in ("round", "artifact_sha256", "statement_sha256"):
        require(event[key] == claim[key], f"wrong {key}")
    require(event["at"] >= claim["updated"], "receipt predates an earlier claim event")
    author = claim["author"].lower()
    if kind in ("statement", "proof"):
        require(state in ("submitted", "in_review"), "claim closed to reviews")
        excluded = claim["participants"] + claim["conflicts"]
        # Some draft-only callers have no receipt metadata yet. Replay validates
        # recorded identities before calling transition, including in later rounds.
        bound = claim["events"][0].get("excluded_ids", {}) if claim["events"] else {}
        require(actor not in {name.lower() for name in excluded}
                and event.get("actor_id") not in bound.values(), "conflicted reviewer")
        require(kind not in claim["approvals"], "duplicate review role")
        require(actor not in claim["approvals"].values(), "one reviewer cannot fill both roles")
        claim["approvals"][kind] = actor
        if kind == "statement":
            claim["novelty"] = event["novelty"]
        claim["status"] = "in_review"
        if len(claim["approvals"]) == 2:
            new = claim["kind"] in ("proof", "disproof") and claim["novelty"] == "new"
            claim["status"] = "verified" if new else "reviewed"
    elif kind == "challenge":
        claim["status"] = "challenged"
    elif kind == "reopen":
        require(state == "challenged" and actor == author, "only author may reopen a challenge")
        claim.update(status="submitted", round=claim["round"] + 1, approvals={}, novelty=None)
    elif kind == "withdraw":
        require(actor == author and len(claim["approvals"]) < 2, "author-only before acceptance")
        claim["status"] = "withdrawn"
    elif kind == "retract":
        require(len(claim["approvals"]) == 2 and
                (actor == author or actor in claim["approvals"].values()),
                "retraction requires acceptance and author or reviewer")
        claim["status"] = "retracted"
    else:
        raise ValueError("unexpected event")
    claim["updated"] = event["at"]
    claim["events"].append(event)


def replay(events, ids=None, online=False):
    claims, logins, accounts, comments = {}, {}, {}, set()
    resolved = {}

    def bind(login, user):
        require(logins.setdefault(login, user) == user and accounts.setdefault(user, login) == login,
                "inconsistent GitHub identity")

    for line, event in enumerate(events, 1):
        try:
            require(isinstance(event, dict), "invalid review event")
            validate(payload(event))
            require(REQUIRED_METADATA <= event.keys(), "missing receipt metadata")
            stamp = datetime.strptime(event["at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            require(event["at"] == stamp.isoformat().replace("+00:00", "Z")
                    and stamp <= datetime.now(timezone.utc), "invalid receipt time")
            match = RECEIPT.fullmatch(event["url"])
            cid = event["id"]
            require(match and cid == f"FMR-{match[1]}", "receipt must be on the claim issue")
            require(match[2] not in comments, "duplicate receipt")
            comments.add(match[2])
            user, login = event["actor_id"], event["actor"].lower()
            require(safe_id(user), "invalid GitHub account ID")
            check_exclusions(event)
            if online:
                checked = record(event["url"], resolved=resolved)
                require(checked.get("excluded_ids") == event.get("excluded_ids"),
                        "receipt mismatch for excluded GitHub account IDs")
                require(checked == event, "receipt mismatch")
            if event["type"] == "submit":
                require(cid not in claims, "duplicate claim")
                require(ids is None or event["problem"] in ids, "unknown problem")
                claims[cid] = dict(payload(event), author=event["actor"], submitted=event["at"],
                                   updated=event["at"], submission=digest(event), status="submitted",
                                   approvals={}, novelty=None, events=[event])
            else:
                require(cid in claims, "missing submission")
                transition(claims[cid], event)
            # Eligibility is claim-specific. Identity must agree across all
            # receipts, even for people who never post an event themselves.
            bind(login, user)
            for name, account in event.get("excluded_ids", {}).items():
                bind(name, account)
        except (TypeError, ValueError, KeyError) as exc:
            raise ValueError(f"event {line}: {exc}") from exc
    # Resolve conflicts after replay. Never change a receipt or block later correction.
    accepted = {}
    for claim in claims.values():
        if claim["status"] in ("verified", "reviewed") and claim["kind"] in ("proof", "disproof"):
            key = claim["problem"], claim["statement_sha256"]
            accepted.setdefault(key, []).append(claim)
    contested = set()
    for (problem, _), group in accepted.items():
        if len({claim["kind"] for claim in group}) > 1:
            contested.add(problem)
            for claim in group:
                claim["status"] = "contested"
    verified = sorted({c["problem"] for c in claims.values() if c["status"] == "verified"} - contested)
    return {"claims": list(claims.values()), "verified": verified}


def check_export(summary, ids, events=None):
    """Recompute decisions offline, using a separate ledger when supplied."""
    require(isinstance(summary, dict) and set(summary) == {"claims", "verified"}
            and isinstance(summary["claims"], list) and isinstance(summary["verified"], list),
            "invalid review export")
    if events is None:
        # Keep order within claims. Replay together so receipt uniqueness,
        # identity checks and competing conclusions still apply across claims.
        events = []
        for claim in summary["claims"]:
            require(isinstance(claim, dict) and isinstance(claim.get("events"), list)
                    and claim["events"], "missing claim history")
            events.extend(claim["events"])
    rebuilt = replay(events, ids)
    # Python object equality alone equates True with 1 and integers with floats.
    require(encode(summary) == encode(rebuilt), "review export differs from replay")
    return rebuilt


def ledger(path, base=None):
    return parse_ledger(path.read_bytes(), base)


def parse_ledger(raw, base=None):
    """Parse the same bytes an offline caller may also fingerprint."""
    require(not raw or raw.endswith(b"\n"), "ledger must end with a newline")
    if base:
        prefix = base.read_bytes()
        require((not prefix or prefix.endswith(b"\n")) and raw.startswith(prefix),
                "ledger is append-only")
    return [parse(line) for line in raw.splitlines()]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--receipt", type=Path, help="generate a GitHub comment from an event")
    mode.add_argument("--record", help="fetch one comment URL and print one JSONL receipt")
    parser.add_argument("--ledger", type=Path, default=Path("ledger/events.jsonl"))
    parser.add_argument("--base", type=Path, help="trusted previous ledger")
    parser.add_argument("--ids", type=Path, help="one allowed problem ID per line")
    parser.add_argument("--online", action="store_true", help="authenticate every GitHub receipt")
    parser.add_argument("--output", type=Path, help="write the website summary")
    args = parser.parse_args()
    if args.receipt:
        event = parse(args.receipt.read_text(encoding="utf-8"))
        validate(event)
        print(receipt(event))
    elif args.record:
        print(encode(record(args.record)))
    else:
        events = ledger(args.ledger, args.base)
        ids = set(args.ids.read_text(encoding="utf-8").splitlines()) if args.ids else None
        if events and args.output:
            require(args.online and ids is not None, "publishing requires --ids and --online")
        summary = replay(events, ids, args.online)
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(encode(summary) + "\n", encoding="utf-8")
        print(f"Checked {len(events)} events, {len(summary['claims'])} claims. "
              + ("Receipts authenticated." if args.online else "Offline structure check only."))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, TypeError) as error:
        sys.exit(f"Review ledger: {error}")
