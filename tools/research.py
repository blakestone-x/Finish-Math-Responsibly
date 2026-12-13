#!/usr/bin/env python3
"""Import account-bound GitHub research issues without changing proof status."""
import argparse
import gzip
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

if __package__:
    from . import review
else:
    # Isolated (-I) CI runs use a trusted copy of both scripts in the same directory.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import review

require = review.require
BASE = f"https://github.com/{review.REPO}/issues/"
ISSUE = re.compile(re.escape(BASE) + "([1-9][0-9]{0,15})")
HEADINGS = ["Problem ID", "Activity", "Role", "Summary", "Evidence", "Earlier issue"]
KEYS = ["problem", "kind", "role", "summary", "evidence", "parent"]
KINDS = "interest request offer attempt obstacle partial update close".split()
ROLES = "researcher reviewer formalizer programmer editor historian organizer".split()


def record(url):
    match = ISSUE.fullmatch(url)
    require(match, "use the full research issue URL")
    headers = {"User-Agent": "FMR-research"}
    if token := os.getenv("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    req = Request(f"https://api.github.com/repos/{review.REPO}/issues/{match[1]}", headers=headers)
    with build_opener(review.NoRedirect).open(req, timeout=20) as response:
        issue = json.load(response)
    require(issue["html_url"] == url and "pull_request" not in issue, "wrong issue")
    user = issue["user"]
    require(user["type"] == "User", "expected a user account")
    # Check the API value before comparison, since True and 1.0 equal 1 in Python.
    require(review.safe_id(user["id"]), "invalid GitHub account ID")
    parts = re.split(r"(?m)^### ([^\n]+)\n", issue["body"].replace("\r\n", "\n").strip() + "\n")
    require(not parts[0] and parts[1::2] == HEADINGS, "expected research issue form")
    values = [v.strip() for v in parts[2::2]]
    event = dict(zip(KEYS, ["" if v == "_No response_" else " ".join(v.split()) for v in values]))
    return dict(event, actor=user["login"], actor_id=user["id"], at=issue["created_at"], url=url)


def check(data, ids, online=False, base=None, *, claims=()):
    require(set(data) == {"schema", "events"}
            and type(data["schema"]) is int and data["schema"] == 1
            and isinstance(data["events"], list), "invalid registry")
    if base is not None:
        require(data["events"][:len(base["events"])] == base["events"], "history is append-only")
    seen, active, closed, texts, daily = {}, set(), set(), set(), Counter()
    logins, accounts = {}, {}
    # Reuse the bindings of already replayed reviews, including contributors
    # and declared conflicts who may never have posted a review themselves.
    for claim in claims:
        for receipt in claim["events"]:
            bindings = {receipt["actor"].lower(): receipt["actor_id"], **receipt.get("excluded_ids", {})}
            logins.update(bindings)
            accounts.update((user, login) for login, user in bindings.items())
    for e in data["events"]:
        require(set(e) == set(KEYS + ["actor", "at", "actor_id", "url"]), "invalid fields")
        require(all(isinstance(v, str) and v.isprintable() for k, v in e.items()
                    if k != "actor_id"), "invalid text")
        p, kind, user, url = e["problem"], e["kind"], e["actor_id"], e["url"]
        require(p in ids and kind in KINDS and e["role"] in ROLES, "unknown ID, activity or role")
        require(ISSUE.fullmatch(url) and url not in seen, "invalid or duplicate issue")
        require(review.LOGIN.fullmatch(e["actor"]), "invalid GitHub actor")
        require(review.safe_id(user), "invalid GitHub account ID")
        login = e["actor"].lower()
        require(logins.setdefault(login, user) == user and accounts.setdefault(user, login) == login,
                "inconsistent GitHub identity")
        stamp = datetime.strptime(e["at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        require(stamp <= datetime.now(timezone.utc) and stamp.strftime("%Y-%m-%dT%H:%M:%SZ") == e["at"],
                "invalid time")
        summary = " ".join(e["summary"].casefold().split())
        require(20 <= len(e["summary"]) <= 1500 and len(set(summary)) >= 6
                and not re.search(r"https?://|www\.", summary), "invalid summary")
        require((user, summary) not in texts, "repeated summary")
        texts.add((user, summary))
        daily[user, stamp.date()] += 1
        require(daily[user, stamp.date()] <= 10, "daily submission limit")
        link = e["evidence"]
        if link or kind in ("partial", "attempt"):
            u = urlsplit(link)
            require(len(link) <= 2048 and u.scheme == "https" and u.hostname
                    and u.port != 0 and not u.netloc.endswith(":")
                    and not re.search(r"[@\s\\]", link), "invalid evidence")
        parent = e["parent"]
        if parent or kind in ("offer", "update", "close"):
            prior = seen.get(parent)
            require(prior and prior["problem"] == p and prior["at"] <= e["at"], "invalid parent")
            if kind == "offer":
                require(prior["kind"] == "request" and parent not in closed,
                        "an offer must link to an active request")
            if kind in ("update", "close"):
                require(prior["actor_id"] == user and prior["kind"] not in ("close", "update")
                        and parent not in closed, "only author may amend a live original entry")
                if kind == "close":
                    closed.add(parent)
                    active.discard((user, p, prior["kind"], prior["role"], prior["parent"]))
        if kind in ("interest", "offer"):
            key = (user, p, kind, e["role"], parent if kind == "offer" else "")
            require(key not in active and (kind != "interest" or not parent), "duplicate or linked interest")
            active.add(key)
        if online:
            require(record(url) == e, "GitHub receipt differs from registry")
        seen[url] = e


def open_requests(events):
    """Derive the active requests from a validated history without dropping corrections."""
    closed = {e["parent"] for e in events if e["kind"] == "close"}
    return [e for e in events if e["kind"] == "request" and e["url"] not in closed]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--registry", type=Path, default=Path("dist/research.json"))
    parser.add_argument("--catalog", type=Path, default=Path("dist/catalog.json.gz"))
    parser.add_argument("--record", help="append a moderated GitHub issue by URL")
    parser.add_argument("--base", type=Path, help="trusted earlier registry")
    parser.add_argument("--review-ledger", type=Path,
                        help="replay the full review ledger offline and compare account bindings")
    parser.add_argument("--online", action="store_true")
    args = parser.parse_args()
    with gzip.open(args.catalog) as stream:
        catalog = json.load(stream)
    idx = catalog["columns"].index("id")
    data = review.parse(args.registry.read_bytes())
    base = review.parse(args.base.read_bytes()) if args.base else None
    if args.record:
        data["events"].append(record(args.record))
    ids = {row[idx] for row in catalog["rows"]}
    claims = ()
    if args.review_ledger is not None:
        claims = review.replay(review.ledger(args.review_ledger), ids)["claims"]
    check(data, ids, args.online or bool(args.record), base, claims=claims)
    if args.record:
        tmp = args.registry.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
        tmp.replace(args.registry)
    print(len(data["events"]), "events checked", "online" if args.online or args.record else "offline")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, TypeError, ValueError, OSError) as exc:
        sys.exit(f"Research registry: {exc}")
