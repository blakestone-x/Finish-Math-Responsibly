#!/usr/bin/env python3
"""Serve a read-only snapshot using Python 3.10+ and the standard library."""
import argparse
import gzip
import json
import re
import sys
import time
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

if __package__:
    from . import credit, research as registry, review
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import credit
    import research as registry
    import review

ROOT = Path(__file__).resolve().parents[1]
UPSTREAM = "https://github.com/lefttosolve2/open-math-agents/blob/"
ISSUES = "https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new"
SUFFIXES = ("evidence", "related", "assignment", "activity")

TWIN_ANCHOR = "https://en.wikipedia.org/wiki/Landau%27s_problems#Twin_prime_conjecture"
REFERENCE_CORRECTIONS = {
    "GoldbachConjecture.goldbach": "https://arxiv.org/abs/1312.7748v1",
    "TernaryGoldbachConjecture.ternaryGoldbach": "https://arxiv.org/abs/1312.7748v1",
    "LegendreConjecture.legendre_conjecture": "https://en.wikipedia.org/wiki/Legendre%27s_conjecture",
    "LegendreConjecture.legendre_conjecture.ferreira_large_n": "https://arxiv.org/abs/2307.08725",
}


def reference(row):
    """Retire a correction when the imported URL changes."""
    correction = REFERENCE_CORRECTIONS.get(row["id"]) if row["url"] == TWIN_ANCHOR else None
    return dict(recommendedReference=correction or row["url"] or row["formal"] or row.get("metadataUrl"),
                sourceMismatch=bool(correction))


def load(folder, ledger=None):
    with gzip.open(folder / "catalog.json.gz") as stream:
        catalog = json.load(stream, object_pairs_hook=review.unique_keys)

    def read(name):
        return json.loads((folder / name).read_bytes(), object_pairs_hook=review.unique_keys)

    index = Index(catalog, read("reviews.json"), read("dossiers.json"), read("research.json"),
                  ledger_events=review.ledger(ledger) if ledger is not None else None)
    # Standalone briefs use Index directly and do not carry credit decisions.
    claims = (claim for group in index.claims.values() for claim in group)
    credit.check(read("credit.json"), index.rows, claims=claims)
    return index


class Index:
    def __init__(self, catalog, reviews, dossiers, research, *, ledger_events=None):
        self.meta = catalog["meta"]
        self.dossiers = dossiers
        self.rows, self.text = {}, {}
        self.claims, self.events, self.children = (defaultdict(list) for _ in range(3))
        # Check the whole registry before indexing or deriving request status.
        key = catalog["columns"].index("id")
        ids = {row[key] for row in catalog["rows"]}
        checked = review.check_export(reviews, ids, ledger_events)
        registry.check(research, ids, claims=checked["claims"])
        for event in research["events"]:
            self.events[event["problem"]].append(event)
        for values in catalog["rows"]:
            row = dict(zip(catalog["columns"], values, strict=True))
            pid = row["id"]
            if pid in self.rows:
                raise ValueError("duplicate ID")
            row.update(reference(row))
            self.rows[pid] = row
            if row.get("parent"):
                self.children[row["parent"]].append(pid)
            self.text[pid] = " ".join(str(x) for x in (
                pid, row["title"], row["source"], *row["fields"], *row["authors"],
                dossiers.get(pid, {}), *["@" + e["actor"] + " " + e["summary"] for e in self.events.get(pid, [])]
            )).casefold()

        self.verified = set(checked["verified"])
        for claim in checked["claims"]:
            self.claims[claim["problem"]].append(claim)

    def search(self, params):
        terms = params.get("q", "").casefold().split()
        if len(terms) > 12:
            raise ValueError("use at most 12 search terms")
        limit, offset = int(params.get("limit", 25)), int(params.get("offset", 0))
        if not 1 <= limit <= 100 or offset < 0:
            raise ValueError("limit must be 1–100 and offset nonnegative")
        field = params.get("field", "").casefold()
        filters = {k: params[k].casefold() for k in ("status", "source") if params.get(k)}
        conflicts = params.get("conflicts")
        if conflicts not in (None, "true", "false"):
            raise ValueError("conflicts must be true or false")
        matches = []
        for pid, row in self.rows.items():
            # Match active conflict counts in the schema 2 manifest. Unknown
            # coverage in legacy snapshots cannot establish a negative result.
            if conflicts is not None and (row.get("archived") or "conflicts" not in row or
                                          bool(row["conflicts"]) != (conflicts == "true")):
                continue
            if any(t not in self.text[pid] for t in terms):
                continue
            if field and field not in (f.casefold() for f in row["fields"]):
                continue
            if any(row[k].casefold() != v for k, v in filters.items()):
                continue
            matches.append(row)
        return dict(total=len(matches), offset=offset, limit=limit,
                    revision=self.meta["revision"], items=matches[offset:offset+limit])

    def related(self, row, dossier):
        items = list(dossier.get("related", []))
        for kind, target, url in row.get("relations", []):
            items.append(dict(id=target, type=kind, url=url))
        if row.get("parent") in self.rows:
            items.append(dict(id=row["parent"], type="identifier-parent"))
        items.extend(dict(id=p, type="identifier-child") for p in self.children.get(row["id"], []))
        return items

    def detail(self, pid, section):
        row = self.rows[pid]
        dossier = self.dossiers.get(pid, {})
        activity = self.events.get(pid, [])
        revision = row.get("sourceRevision") or self.meta["revision"]
        base = UPSTREAM + quote(revision, safe="") + "/"
        signals = [dict(signal=tag, path=path, url=base + quote(path))
                   for tag, path in row["evidence"]]
        proof_file = base + "proofs/" + quote(pid, safe="") + ".lean" if row["proof"] else None
        verified = pid in self.verified
        evidence = dict(status=row["status"], archived=row.get("archived", False),
                        sourceRevision=revision, evidenceLinks=signals, proofFileUrl=proof_file,
                        proofFilenameMatch=row["proof"],
                        verificationStatus="verified_here" if verified else "no_current_verification",
                        source=row["url"], metadata=row.get("metadataUrl"),
                        recommendedReference=row["recommendedReference"], sourceMismatch=row["sourceMismatch"],
                        evidence=row["evidence"], references=row["references"],
                        formal=row["formal"], proof=row["proof"], conflicts=row.get("conflicts", []),
                        claims=self.claims.get(pid, []), verified=verified)
        related = self.related(row, dossier)
        if section == "assignment":
            return dict(id=pid, revision=self.meta["revision"], title=row["title"],
                        statement=dossier.get("statement"), status=row["status"],
                        archived=row.get("archived", False), evidence=evidence, related=related,
                        remaining=dossier.get("remaining"), exclusive=False,
                        requests=registry.open_requests(activity),
                        activity=activity,
                        steps=["Check the source, exact formulation and prior work.",
                               "Identify a gap or reproduce a specific step. Record unsuccessful attempts.",
                               "Cite a fixed version, disclose AI use and credit each contribution.",
                               "Submit any result for independent statement and proof review."],
                        submit={key: f"{ISSUES}?template={key}.yml&problem={quote(pid, safe='')}"
                                for key in ("research", "proof", "correction")})
        sections = dict(activity=activity, evidence=evidence, related=related)
        return {section: sections[section], "id": pid} if section else dict(
            problem=row, dossier=dossier or None, **sections)

    def query(self, target):
        if len(target) > 2048:
            raise ValueError("URL too long")
        url = urlsplit(target)
        parts = url.path.strip("/").split("/")
        params = parse_qs(url.query, strict_parsing=True, keep_blank_values=True,
                          max_num_fields=7, errors="strict")
        if parts == ["v1", "problems"]:
            if params.keys() - {"q", "limit", "offset", "source", "field", "status", "conflicts"} or any(
                    len(v) != 1 or len(v[0]) > 200 for v in params.values()):
                raise ValueError("invalid search parameters")
            return self.search({k: v[0] for k, v in params.items()})
        if params:
            raise ValueError("unexpected query parameters")
        if parts == ["openapi.json"]:
            return json.loads((ROOT / "schemas/openapi.json").read_bytes())
        if parts == ["v1", "meta"]:
            return self.meta
        if parts[:2] == ["v1", "problems"] and len(parts) in (3, 4):
            if len(parts) == 3 or parts[3] in SUFFIXES:
                return self.detail(unquote(parts[2], errors="strict"), parts[3] if len(parts)==4 else "")
        raise KeyError(target)


class Limiter:
    """Sliding window. Single-threaded HTTPServer serializes updates."""
    def __init__(self, limit=60):
        self.limit = limit
        self.clients = defaultdict(deque)

    def allow(self, client):
        now = time.monotonic()
        if len(self.clients) >= 4096:
            for ip in list(self.clients):
                if self.clients[ip][-1] <= now - 60:
                    del self.clients[ip]
            if client not in self.clients and len(self.clients) >= 4096:
                return False
        hits = self.clients[client]
        while hits and hits[0] <= now - 60:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(now)
        return True


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def reply(self, code, data):
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        if code == 429:
            self.send_header("Retry-After", "60")
        if code == 405:
            self.send_header("Allow", "GET, HEAD")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        if not self.server.limiter.allow(self.client_address[0]):
            return self.reply(429, {"error": "rate limit"})
        try:
            data = self.server.index.query(self.path)
        except KeyError:
            return self.reply(404, {"error": "unknown route or problem"})
        except ValueError:
            return self.reply(400, {"error": "invalid parameters"})
        self.reply(200, data)

    do_HEAD = do_GET

    def do_POST(self):
        self.reply(405, {"error": "read only"})

    do_DELETE = do_PATCH = do_PUT = do_POST


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8080, type=int)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--ledger", type=Path, help="require exact replay of this full review ledger")
    parser.add_argument("--check", action="store_true", help="validate the snapshot without serving")
    args = parser.parse_args()
    try:
        index = load(args.dist, args.ledger)
    except (OSError, ValueError, KeyError, TypeError, EOFError) as error:
        parser.error(str(error))
    if args.check:
        source = "full ledger" if args.ledger is not None else "embedded histories only"
        print(f"Checked review export for {len(index.rows)} catalog IDs. Offline replay of {source}.")
        return
    with HTTPServer((args.host, args.port), Handler) as server:
        server.index = index
        server.limiter = Limiter()
        print(f"Serving {len(index.rows)} problems at http://{args.host}:{server.server_port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
