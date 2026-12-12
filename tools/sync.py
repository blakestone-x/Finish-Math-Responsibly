"""Reconcile a pinned open-math-agents tree. Only read data, never run upstream code."""
import argparse
import gzip
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

COLUMNS = "id title source fields status url authors formal proof variant evidence references date".split()
ROOT = Path(__file__).resolve().parents[1]
UP = "https://github.com/lefttosolve2/open-math-agents"
ALIASES = {
    "OEIS conjectures": "OEIS", "Wikipedia list": "Wikipedia", "arXiv abstracts": "arXiv",
    "arXiv papers": "arXiv", "Millennium Prize": "Millennium & related",
}
STATUS = {"open", "unassessed", "pending", "flagged", "known", "reported", "claimed", "exercise"}


def valid_url(url):
    if not isinstance(url, str) or re.search(r'[\s\\]', url):
        return False
    try:
        parsed = urlsplit(url)
        return bool(parsed.scheme in ("http", "https") and parsed.hostname and "@" not in parsed.netloc)
    except ValueError:
        return False


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load(path):
    return json.loads(path.read_bytes())


def select_status(p, signals, proof):
    """A flag/competing report always remains visible. No source can confer local verification."""
    if "flagged" in signals:
        return "flagged"
    if "claimed" in signals:
        return "claimed"
    if p.get("kind") == "warmup" and p.get("category") != "textbook":
        return "exercise"
    if "known" in signals or p.get("kind") == "known" or p.get("category") == "textbook":
        return "known"
    if "confirmed" in signals:
        if proof is False or "elsewhere" in signals:
            return "pending"
        return "reported"
    if "elsewhere" in signals or "solved" in signals:
        return "known"
    if "checked" in signals or proof:
        return "pending"
    if p.get("kind") == "open" or "open" in signals:
        return "open"
    return "unassessed"


def new_problems(path):
    for record in load(path):
        if set(record) != {"id", "title", "fields", "ref", "authors", "issue"}:
            raise ValueError("Invalid community record keys")
        if not (type(record["issue"]) is int and record["issue"] > 0
                and record["id"] == f'fmr-{record["issue"]}' and valid_url(record["ref"])
                and isinstance(record["title"], str) and 0 < len(record["title"].strip()) <= 300
                and all(isinstance(record[k], list) and record[k] and
                        all(isinstance(v, str) and v.strip() for v in record[k])
                        for k in ("authors", "fields"))):
            raise ValueError("Invalid community record")
        yield dict(record, source="Finish Math Responsibly", kind="unformalized")


def reconcile(root, revision, proofs, community):
    hashes, lengths, declared = {}, {}, {}
    def read(rel):
        raw = (root / rel).read_bytes()
        hashes[rel] = sha(raw)
        return json.loads(gzip.decompress(raw) if rel.endswith(".gz") else raw)

    catalog = read("data/catalog.json")
    formal_rev = catalog["meta"]["upstreamCommit"]
    if not re.fullmatch(r"[a-f0-9]{40}", formal_rev):
        raise ValueError("Invalid Formal Conjectures revision")
    problems = {}
    def add(p, origin):
        key = p["id"]
        if not (key and key.isprintable() and "/" not in key and key not in problems
                and isinstance(p["title"], str) and p["title"].strip()
                and p.get("kind") in ("open", "unformalized", "known", "warmup")):
            raise ValueError(f"Duplicate or invalid problem {key!r} in {origin}")
        problems[key] = (p, origin)

    for filename, batch in [("data/catalog.json", catalog), ("data/extra.json", read("data/extra.json"))]:
        lengths[filename] = len(batch["problems"])
        declared[filename] = batch["meta"]["total"]
        for p in batch["problems"]:
            add(p, filename)
    extra = read("data/extra2.json")
    lengths["data/extra2.json"] = len(extra["rows"])
    declared["data/extra2.json"] = extra["meta"]["total"]
    for key, title, index, fields, _, ref, authors, *_ in extra["rows"]:
        add(dict(id=key, title=title, source=extra["sources"][index], fields=fields,
                 ref=ref, authors=authors, kind="unformalized"), "data/extra2.json")

    proposals = sorted((root / "content/proposals").glob("*.json"))
    lengths["content/proposals"] = len(proposals)
    for path in proposals:
        rel = path.relative_to(root).as_posix()
        p = read(rel)
        if path.stem != p["id"]:
            raise ValueError("Proposal filename does not match its ID")
        add(dict(p, source="Community proposals", ref=next(iter(p.get("references", [])), ""),
                 kind="unformalized"), rel)

    mo = read("data/extra3.json.gz")
    lengths["data/extra3.json.gz"] = len(mo["rows"])
    declared["data/extra3.json.gz"] = mo["meta"]["total"]
    duplicate_count = 0
    for qid, title, fields, _, _, _, _, _, author, _ in mo["rows"]:
        key = f"mo-{qid}"
        if key in problems:
            if problems[key][1] != "data/extra2.json":
                raise ValueError(f"Unexpected duplicate {key}")
            duplicate_count += 1
            continue
        add(dict(id=key, title=title, source="MathOverflow", fields=fields,
                 ref=f"https://mathoverflow.net/questions/{qid}", authors=[author] if author else [],
                 kind="unformalized"), "data/extra3.json.gz")
    if any(lengths[k] < v for k, v in declared.items()):
        raise ValueError("Source shorter than declared total")
    lengths["registry/problems.json"] = 0
    for p in new_problems(community):
        add(p, "registry/problems.json")
        lengths["registry/problems.json"] += 1

    statements = read("data/statements.json")
    facts = defaultdict(list)
    for rel in ["content/open_review.json", "content/community_review.json"]:
        reviews = read(rel)
        for tag in ("flagged", "known", "confirmed", "checked"):
            for key, note in reviews.get(tag, {}).items():
                facts[key].append((tag, rel, note))
    settlement = sorted((root / "data/settled_elsewhere").glob("*.json"))
    if not settlement:
        raise ValueError("Missing settlement scans")
    for path in [root / "data/settled_elsewhere.json", *settlement]:
        rel = path.relative_to(root).as_posix()
        for key, note in read(rel)["entries"].items():
            facts[key].append(("elsewhere", rel, note))
    rel = "data/status_overrides.json"
    for item in read(rel)["entries"]:
        if item["status"] not in {"claimed", "solved", "open"}:
            raise ValueError("Unknown status override")
        facts[item["id"]].append((item["status"], rel, item))

    rows = []
    for key, (p, origin) in sorted(problems.items()):
        variant = bool(re.search(r"\.variants?\.", key))
        if not variant and re.match(r"^(proved|solved|disproved)\b", p.get("erdosState") or "", re.I):
            facts[key].append(("elsewhere", origin, {}))
        tags = {t for t, _, _ in facts[key]}
        proof = None if proofs is None else key in proofs
        status = select_status(p, tags, proof)
        source = p["source"].removesuffix(" (not formalized)")
        source = ALIASES.get(source, source)
        ref = p.get("ref")
        formal = ""
        if origin == "data/catalog.json" and p.get("file"):
            formal = (f"https://github.com/google-deepmind/formal-conjectures/blob/{formal_rev}/"
                      f"{p['file']}#L{int(p.get('line') or 1)}")
        elif key in statements:
            formal = f"{UP}/blob/{revision}/statements/{key}.lean"
        links, dates, evidence = [], [], []
        if origin == "registry/problems.json":
            links.append(f"https://github.com/blakestone-x/Finish-Math-Responsibly/issues/{p['issue']}")
        for tag, path, note in facts[key]:
            evidence.append([tag, path])
            if not isinstance(note, dict):
                continue
            day = note.get("date")
            if isinstance(day, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
                dates.append(day)
            if type(note.get("pr")) is int:
                links.append(f"{UP}/pull/{note['pr']}")
            for field in ["source", "issue", "sources", "evidence"]:
                x = note.get(field)
                links.extend(u for u in (x if isinstance(x, list) else [x]) if valid_url(u))
        url = ref if valid_url(ref) else ""
        title = " ".join(p["title"].split())
        fields = list(dict.fromkeys(f for f in p.get("fields", []) if f))
        authors = [a for a in p.get("authors", []) if isinstance(a, str) and a.strip()]
        rows.append([key, title, source, fields, status, url, authors, formal,
                     proof, variant, evidence, list(dict.fromkeys(links)), max(dates, default="")])

    meta = dict(inputs=lengths, declared=declared, duplicates=duplicate_count,
                formalRevision=formal_rev, proofFiles=len(proofs) if proofs is not None else None,
                matchedProofs=len(problems.keys() & proofs) if proofs is not None else None,
                unmatchedStatements=sorted(statements.keys() - problems.keys()),
                unmatchedEvidence=sorted(facts.keys() - problems.keys()),
                upstreamFiles=hashes, communityHash=sha(community.read_bytes()))
    return rows, meta


def build_index(rows, meta, revision, out):
    now = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    counts = dict(sorted(Counter(row[4] for row in rows).items()))
    if not counts.keys() <= STATUS or len(rows) != sum(meta["inputs"].values()) - meta["duplicates"]:
        raise ValueError("Count mismatch")
    old = {}
    file = out / "catalog.json.gz"
    if file.exists():
        manifest = load(out / "manifest.json")
        if sha(file.read_bytes()) != manifest["sha256"]:
            raise ValueError("Previous snapshot hash mismatch")
        prev = json.loads(gzip.decompress(file.read_bytes()))
        old = {row[0]: row for row in prev["rows"]}
        if len(old.keys() - {row[0] for row in rows}) > max(5, len(old) // 100):
            raise ValueError("Over 1% of IDs missing. Investigate upstream before replacing this snapshot.")
        if prev["rows"] == rows and prev["columns"] == COLUMNS and manifest["communityHash"] == meta["communityHash"]:
            print("Unchanged snapshot")
            return
    changes = []
    if old:
        for row in rows:
            previous = old.pop(row[0], None)
            if previous != row:
                changes.append([row[0], previous[4] if previous else None, row[4]])
        changes.extend([key, value[4], None] for key, value in old.items())
    header = dict(schema=1, revision=revision, synced=now, total=len(rows), counts=counts)
    payload = gzip.compress(encode(dict(meta=header, columns=COLUMNS, rows=rows)), compresslevel=7, mtime=0)
    out.mkdir(parents=True, exist_ok=True)
    for path, raw in [(file, payload), (out / "changes.json", encode(dict(revision=revision, changes=changes))),
                      (out / "manifest.json", encode(dict(**header, **meta, sha256=sha(payload))))]:
        tmp = path.with_suffix(".part")
        tmp.write_bytes(raw)
        tmp.replace(path)
    print(json.dumps(header, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--proofs", type=Path, help="one proof basename per line")
    group.add_argument("--without-proofs", action="store_true", help="bootstrap from status files only")
    args = parser.parse_args()
    if not re.fullmatch("[a-f0-9]{40}", args.revision):
        raise ValueError("Invalid git revision")
    proofs = None
    if args.proofs:
        names = args.proofs.read_text(encoding="utf8").splitlines()
        if not names or any(not name.endswith(".lean") or "/" in name for name in names):
            raise ValueError("Invalid proof listing")
        proofs = {name[:-5] for name in names}
    rows, meta = reconcile(args.upstream, args.revision, proofs, ROOT / "registry/problems.json")
    if len(rows) < 60000 or not any(row[4] == "reported" for row in rows):
        raise ValueError("Incomplete catalog or missing reviews")
    build_index(rows, meta, args.revision, ROOT / "dist")
    (ROOT / "build").mkdir(exist_ok=True)
    (ROOT / "build/ids.txt").write_text("".join(row[0] + "\n" for row in rows), encoding="utf-8")


if __name__ == "__main__":
    main()
