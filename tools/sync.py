"""Reconcile a pinned open-math-agents tree. Only read data, never run upstream code."""
import argparse
import gzip
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlsplit

COLUMNS = "id title source fields status url authors formal proof variant evidence references date".split()
COLUMNS += "origin metadataUrl kind parent conflicts archived duplicateOrigins sourceRevision relations".split()
ROOT = Path(__file__).resolve().parents[1]
UP = "https://github.com/lefttosolve2/open-math-agents"
ALIASES = {
    "OEIS conjectures": "OEIS", "Wikipedia list": "Wikipedia", "arXiv abstracts": "arXiv",
    "arXiv papers": "arXiv", "Millennium Prize": "Millennium & related",
}
STATUS = {"open", "unassessed", "pending", "flagged", "known", "reported", "claimed", "exercise"}


def valid_url(url):
    if not isinstance(url, str) or not url.isprintable() or re.search(r'[\s\\]', url):
        return False
    try:
        parsed = urlsplit(url)
        _ = parsed.port
        return bool(parsed.scheme in ("http", "https") and parsed.hostname and "@" not in parsed.netloc)
    except ValueError:
        return False


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique_keys(items):
    result = dict(items)
    if len(result) != len(items):
        raise ValueError("Duplicate JSON key")
    return result


def load(path):
    return json.loads(path.read_bytes(), object_pairs_hook=unique_keys)


def load_relations(path):
    inverse = {"variant-of": "has-variant", "related": "related", "equivalent": "equivalent"}
    records = load(path)
    if not isinstance(records, list):
        raise ValueError("Expected an array of relations")
    links = defaultdict(list)
    pairs = set()
    for item in records:
        if not isinstance(item, dict) or set(item) != {"id", "target", "type", "evidence"}:
            raise ValueError("Invalid relation keys")
        left, right, kind, url = (item[k] for k in ("id", "target", "type", "evidence"))
        if not all(isinstance(v, str) and v.strip() for v in (left, right, kind, url)):
            raise ValueError("Invalid relation value")
        pair = frozenset((left, right))
        if left == right or pair in pairs or kind not in inverse or not valid_url(url):
            raise ValueError(f"Invalid or repeated relation for {left} and {right}")
        pairs.add(pair)
        links[left].append([kind, right, url])
        links[right].append([inverse[kind], left, url])
    return links


def variant_parent(key):
    """Infer the base only from a separate variant identifier component."""
    marker = re.search(r"\.variants?(?=[._]|$)", key)
    return key[:marker.start()] if marker else ""


def conflicts_for(tags, proof):
    conflicts = []
    if "flagged" in tags and tags & {"confirmed", "checked"}:
        conflicts.append("Statement both flagged and approved")
    if "confirmed" in tags and tags & {"known", "elsewhere"}:
        conflicts.append("Confirmation overlaps a prior result")
    if "confirmed" in tags and proof is False:
        conflicts.append("Confirmation without a matching proof file")
    if "claimed" in tags and tags & {"confirmed", "known", "elsewhere", "solved"}:
        conflicts.append("Claim and settlement reports coexist")
    if "open" in tags and tags & {"confirmed", "known", "elsewhere", "solved", "claimed"}:
        conflicts.append("Explicit open status conflicts with a result report")
    return conflicts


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
    if p.get("kind") == "open" or "open" in signals or "source-open" in signals:
        return "open"
    return "unassessed"


def new_problems(path):
    records = load(path)
    if not isinstance(records, list):
        raise ValueError("Expected an array of community records")
    seen = set()
    for record in records:
        if not isinstance(record, dict) or set(record) != {"id", "title", "fields", "ref", "authors", "issue"}:
            raise ValueError("Invalid community record keys")
        if not (type(record["issue"]) is int and record["issue"] > 0
                and record["id"] == f'fmr-{record["issue"]}' and valid_url(record["ref"])
                and isinstance(record["title"], str) and 0 < len(record["title"].strip()) <= 300
                and all(isinstance(record[k], list) and record[k] and
                        all(isinstance(v, str) and v.strip() for v in record[k])
                        for k in ("authors", "fields"))):
            raise ValueError("Invalid community record")
        if record["id"] in seen:
            raise ValueError("Duplicate community ID")
        seen.add(record["id"])
        yield dict(record, source="Finish Math Responsibly", kind="unformalized")


def reconcile(root, revision, proofs, community):
    hashes, lengths, declared = {}, {}, {}
    def read(rel):
        raw = (root / rel).read_bytes()
        hashes[rel] = sha(raw)
        return json.loads(gzip.decompress(raw) if rel.endswith(".gz") else raw, object_pairs_hook=unique_keys)

    catalog = read("data/catalog.json")
    formal_rev = catalog["meta"]["upstreamCommit"]
    if not re.fullmatch(r"[a-f0-9]{40}", formal_rev):
        raise ValueError("Invalid Formal Conjectures revision")
    problems = {}
    overlaps = defaultdict(list)
    aliases = community.with_name("aliases.json")
    relations = load_relations(aliases) if aliases.exists() else {}
    def add(p, origin):
        key = p["id"]
        if not (isinstance(key, str) and key.strip() and key.isprintable()
                and not re.search(r"[\\/]", key) and key not in {".", ".."} and key not in problems
                and (origin == "registry/problems.json" or not re.fullmatch(r"fmr-[0-9]+", key))
                and isinstance(p.get("source"), str) and p["source"].strip()
                and isinstance(p.get("authors", []), list)
                and isinstance(p.get("references", []), list)
                and isinstance(p.get("fields", []), list)
                and all(isinstance(f, str) for f in p.get("fields", []))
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
        if type(index) is not int or not 0 <= index < len(extra["sources"]):
            raise ValueError("Invalid source index")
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
            if (problems[key][1] != "data/extra2.json" or overlaps[key]
                    or not problems[key][0]["source"].startswith("MathOverflow")):
                raise ValueError(f"Unexpected duplicate {key}")
            overlaps[key].append("data/extra3.json.gz")
            if author and not problems[key][0]["authors"]:
                problems[key][0]["authors"] = [author]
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

    local_ids = {key for key, (_, src) in problems.items() if src == "registry/problems.json"}
    collisions = local_ids.intersection(facts) | local_ids.intersection(statements)
    if proofs is not None:
        collisions.update(local_ids.intersection(proofs))
    if collisions:
        raise ValueError(f"Upstream evidence uses local problem IDs: {sorted(collisions)}")

    rows = []
    for key, (p, origin) in sorted(problems.items()):
        parent = variant_parent(key)
        variant = bool(parent)
        if p["kind"] == "unformalized" and not variant and re.fullmatch(r"open(?: \(Lean\))?", p.get("erdosState") or "", re.I):
            facts[key].append(("source-open", origin, {}))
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
                      f"{quote(p['file'])}#L{int(p.get('line') or 1)}")
        elif key in statements:
            formal = f"{UP}/blob/{revision}/statements/{quote(key)}.lean"
        links, dates, evidence = [], [], []
        links.extend(u for u in p.get("references", []) if valid_url(u))
        metadata_url = f"{UP}/blob/{revision}/{quote(origin)}"
        if origin == "registry/problems.json":
            links.append(f"https://github.com/blakestone-x/Finish-Math-Responsibly/issues/{p['issue']}")
            metadata_url = links[-1]
        for tag, path, note in facts[key]:
            evidence.append([tag, path])
            if not isinstance(note, dict):
                continue
            day = note.get("date")
            if isinstance(day, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
                dates.append(day)
            if type(note.get("pr")) is int:
                links.append(f"{UP}/pull/{note['pr']}")
            if type(note.get("issue")) is int:
                links.append(f"{UP}/issues/{note['issue']}")
            for field in ["source", "issue", "sources", "evidence"]:
                x = note.get(field)
                links.extend(u for u in (x if isinstance(x, list) else [x]) if valid_url(u))
        url = ref if valid_url(ref) else ""
        title = " ".join(p["title"].split())
        fields = list(dict.fromkeys(f for f in p.get("fields", []) if f))
        authors = [a for a in p.get("authors", []) if isinstance(a, str) and a.strip()]
        rows.append([key, title, source, fields, status, url, authors, formal,
                     proof, variant, evidence, list(dict.fromkeys(links)), max(dates, default=""),
                     origin, metadata_url, p["kind"], parent, conflicts_for(tags, proof), False,
                     overlaps.get(key, []), revision, sorted(relations.get(key, []))])

    meta = dict(inputs=lengths, declared=declared, duplicates=duplicate_count,
                formalRevision=formal_rev, proofFiles=len(proofs) if proofs is not None else None,
                matchedProofs=len(problems.keys() & proofs) if proofs is not None else None,
                proofHash=sha(encode(sorted(proofs))) if proofs is not None else None,
                unmatchedProofs=sorted(proofs - problems.keys()) if proofs is not None else None,
                aliasesHash=sha(aliases.read_bytes()) if aliases.exists() else None,
                unmatchedRelations=sorted(relations.keys() - problems.keys()),
                unmatchedStatements=sorted(statements.keys() - problems.keys()),
                unmatchedEvidence=sorted(facts.keys() - problems.keys()),
                upstreamFiles=hashes, communityHash=sha(community.read_bytes()))
    return rows, meta


def source_stats(rows):
    groups = defaultdict(list)
    active = {row[0] for row in rows if not row[18]}
    for row in rows:
        groups[row[2]].append(row)
    result = {}
    for name, group in sorted(groups.items()):
        live = [r for r in group if not r[18]]
        result[name] = dict(
            total=len(group), active=len(live), archived=len(group) - len(live),
            counts=dict(sorted(Counter(r[4] for r in group).items())),
            conflicts=sum(bool(r[17]) for r in live), variants=sum(bool(r[9]) for r in live),
            duplicates=sum(len(r[19]) for r in live),
            missingParent=sum(bool(r[16]) and r[16] not in active for r in live),
            missingUrl=sum(not r[5] for r in live), missingFormal=sum(not r[7] for r in live),
            missingAuthors=sum(not r[6] for r in live), missingFields=sum(not r[3] for r in live),
            missingEvidence=sum(not r[10] for r in live),
        )
    return result


def archive(row, revision):
    row = row.copy()
    if len(row) == 13:  # Schema 1 did not retain the exact file.
        parent = variant_parent(row[0]) if row[9] else ""
        row.extend(["", f"{UP}/tree/{revision}", "", parent, [], True, [], revision, []])
    row[18] = True
    return row


def different(before, after):
    # Rotating the pin alone should not produce thousands of problem events.
    for i, (a, b) in enumerate(zip(before, after)):
        if i in (14, 20) or a == b:
            continue
        if i == 7 and re.sub(r"/blob/[0-9a-f]{40}/", "/", a) == re.sub(r"/blob/[0-9a-f]{40}/", "/", b):
            continue
        return True
    return False


def build_index(rows, meta, revision, out, synced=None):
    now = synced or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if datetime.strptime(now, "%Y-%m-%dT%H:%M:%SZ").strftime("%Y-%m-%dT%H:%M:%SZ") != now:
        raise ValueError("Invalid UTC timestamp")
    rows = sorted(rows, key=lambda r: r[0])
    active = {row[0] for row in rows}
    if (len(active) != len(rows) or len(rows) != sum(meta["inputs"].values()) - meta["duplicates"]
            or any(len(r) != len(COLUMNS) or r[18] or r[4] not in STATUS for r in rows)):
        raise ValueError("Duplicate ID, invalid row or count mismatch")
    old, history, manifest = {}, [], {}
    file = out / "catalog.json.gz"
    changes_file = out / "changes.json"
    manifest_file = out / "manifest.json"
    if file.exists() or manifest_file.exists() or changes_file.exists():
        manifest = load(manifest_file)
        raw = file.read_bytes()
        if sha(raw) != manifest["sha256"]:
            raise ValueError("Previous snapshot hash mismatch")
        prev = json.loads(gzip.decompress(raw))
        schema = manifest["schema"]
        if (schema not in (1, 2) or prev["columns"] != (COLUMNS if schema == 2 else COLUMNS[:13])
                or any(manifest.get(k) != v for k, v in prev["meta"].items())
                or any(len(r) != len(prev["columns"]) for r in prev["rows"])):
            raise ValueError("Incompatible previous catalog")
        old = {row[0]: row for row in prev["rows"]}
        if len(old) != len(prev["rows"]) or len(old) != manifest["total"]:
            raise ValueError("Invalid previous snapshot count")
        if schema == 2:
            if sha(changes_file.read_bytes()) != manifest["changesHash"]:
                raise ValueError("Previous history hash mismatch")
            history = load(changes_file)["history"]
        elif changes_file.exists():
            last = load(changes_file)
            if last["changes"]:
                history.append(last)
        live = {key for key, row in old.items() if schema == 1 or not row[18]}
        if len(live - active) > max(5, len(live) // 100):
            raise ValueError("Unexpected ID loss. Investigate upstream before replacing this snapshot.")
        rows.extend(archive(old[key], manifest["revision"]) for key in sorted(old.keys() - active))
        rows.sort(key=lambda row: row[0])
        if (prev["rows"] == rows and manifest["revision"] == revision
                and all(manifest.get(k) == v for k, v in meta.items())):
            print("Unchanged snapshot")
            return rows
    changes = []
    if old:
        for row in rows:
            before = old.get(row[0])
            if not before or different(before, row) or (len(before) == 13 and row[18]):
                was_live = before and (len(before) == 13 or not before[18])
                changes.append([row[0], before[4] if was_live else None, None if row[18] else row[4]])
        if changes:
            history.append(dict(revision=revision, synced=now, previous=manifest["sha256"], changes=changes))
    counts = dict(sorted(Counter(row[4] for row in rows).items()))
    sources = source_stats(rows)
    header = dict(schema=2, revision=revision, synced=now, total=len(rows), counts=counts,
                  active=len(active), archived=len(rows) - len(active),
                  conflicts=sum(s["conflicts"] for s in sources.values()),
                  variants=sum(s["variants"] for s in sources.values()))
    payload = gzip.compress(encode(dict(meta=header, columns=COLUMNS, rows=rows)), compresslevel=7, mtime=0)
    journal = encode(dict(revision=revision, changes=changes, history=history))
    metadata = encode(dict(**header, **meta, sources=sources, sha256=sha(payload), changesHash=sha(journal)))
    out.mkdir(parents=True, exist_ok=True)
    for path, raw in [(file, payload), (changes_file, journal), (manifest_file, metadata)]:
        tmp = path.with_suffix(".part")
        tmp.write_bytes(raw)
        tmp.replace(path)
    print(json.dumps(header, indent=2))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--proofs", type=Path, help="one proof basename per line")
    group.add_argument("--without-proofs", action="store_true", help="bootstrap from status files only")
    parser.add_argument("--out", type=Path, help="alternate output directory, including ids.txt")
    parser.add_argument("--synced", help="reproducible UTC timestamp, YYYY-MM-DDTHH:MM:SSZ")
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
    rows = build_index(rows, meta, args.revision, args.out or ROOT / "dist", args.synced)
    build = args.out or ROOT / "build"
    build.mkdir(exist_ok=True)
    (build / "ids.txt").write_text("".join(row[0] + "\n" for row in rows), encoding="utf-8")


if __name__ == "__main__":
    main()
