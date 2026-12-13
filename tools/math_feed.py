"""Index public math/main without checking out or executing a source tree."""
import argparse
from collections import defaultdict
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

if __package__:
    from . import math_cards, math_links
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import math_cards, math_links

SOURCE = "blakestone-x/math"
LICENSE_HASH = "c95bae1d1ce0235ecccd3560b772ec1efb97f348a79f0fbe0a634f0c2ccefe2c"
MANIFEST = "math-feed.json"
BODY = MANIFEST + ".gz"
MAX_RAW = 64 << 20
MAX_ZIP = 24 << 20
HEX = re.compile("[0-9a-f]{40}")
DIGEST = re.compile("[0-9a-f]{64}")


def require(test, reason):
    if not test:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                       allow_nan=False) + "\n").encode()


def git(repo, *args):
    return subprocess.check_output(["git", "--no-replace-objects", "-C", str(repo), *args])


def path_ok(name):
    return (isinstance(name, str) and len(name.encode()) <= 4096 and
            all(p not in ("", ".", "..") for p in name.split("/")) and
            not re.search(r"[\x00-\x1f\x7f\\]", name))


def folder(path):
    return path.split("/", 1)[0] if "/" in path else ""


def read_history(repo, rev):
    # Include files added and deleted between polls. Follow main after each merge.
    parts = iter(git(repo, "log", "--first-parent", "--diff-merges=first-parent", "--root",
                     "--format=%x00H%H %ct %s", "--raw", "--no-renames", "--no-abbrev",
                     "--no-ext-diff", "--no-textconv", "-z", rev).split(b"\x00"))
    commits, paths = [], defaultdict(list)
    for chunk in parts:
        if not chunk:
            continue
        if chunk.startswith(b"H"):
            oid, timestamp, subject = chunk[1:].decode("utf-8", "replace").split(" ", 2)
            commits.append([oid, int(timestamp), " ".join(subject.split())[:220]])
            continue
        fields = chunk.strip().split()
        require(len(fields) == 5 and fields[4] in {b"A", b"M", b"D", b"T"}, "Unknown tree change")
        path = next(parts).decode()
        require(path_ok(path), "Unsupported source path")
        require(fields[1] in {b"000000", b"100644", b"100755"}, "Unsupported Git entry")
        paths[path].append((len(commits)-1, None if fields[4] == b"D" else fields[3].decode()))
    require(commits and commits[0][0] == rev, "No source commits")
    return commits, paths


def blobs(repo, objects):
    # Batch against the local object store without any text conversion filters.
    with tempfile.TemporaryFile() as stream:
        for oid in objects:
            require(HEX.fullmatch(oid), "Invalid Git object ID")
            stream.write((oid + "\n").encode())
        stream.seek(0)
        with subprocess.Popen(["git", "--no-replace-objects", "-C", str(repo), "cat-file", "--batch"],
                              stdin=stream, stdout=subprocess.PIPE) as proc:
            try:
                for oid in objects:
                    got, kind, length = proc.stdout.readline().split()
                    n = int(length)
                    require(got.decode() == oid and kind == b"blob" and 0 <= n <= 110 << 20,
                            "Invalid or oversized source object")
                    raw = proc.stdout.read(n)
                    require(len(raw) == n and proc.stdout.read(1) == b"\n", "Truncated object")
                    yield oid, raw
                require(proc.wait() == 0, "Git read error")
            finally:
                if proc.poll() is None:
                    proc.kill()


def title_for(name, text):
    if name.lower().endswith(".md"):
        match = re.search(r"(?m)^#\s+([^\r\n]+)", text[:2048])
    else:
        match = re.search(r"\\title(?:\[[^\]]*\])?\{([^\n]{3,200})\}", text[:6000])
    return " ".join(match[1].split())[:180] if match else ""


def build(repo, ids, previous=None):
    require(git(repo, "rev-parse", "--is-shallow-repository").strip() == b"false",
            "History is shallow. Supply a complete main branch.")
    rev = git(repo, "rev-parse", "--verify", "refs/heads/main^{commit}").decode().strip()
    require(HEX.fullmatch(rev), "Unexpected commit format")
    commits, history = read_history(repo, rev)
    if previous:
        prior = previous["revision"]
        require(any(row[0] == prior for row in commits), "Source history diverged. Review before rebaselining.")
    tree = {}
    for row in git(repo, "ls-tree", "-rz", "--full-tree", rev).split(b"\0"):
        if not row:
            continue
        header, path = row.split(b"\t", 1)
        mode, kind, oid = header.split()
        require(kind == b"blob" and mode in {b"100644", b"100755"}, "Unsupported entry")
        tree[path.decode()] = oid.decode()
    require(tree == {p: h[0][1] for p,h in history.items() if h[0][1]}, "Incomplete history")
    selected = {p: next(o for i,o in rows if o) for p,rows in history.items()}
    hashes, texts = {}, {}
    need_text = {o for p,o in selected.items() if p.lower().endswith((".md", ".tex"))}
    objects = {oid for rows in history.values() for _, oid in rows if oid}
    for oid, raw in blobs(repo, sorted(objects)):
        hashes[oid] = sha(raw), len(raw)
        if oid in need_text:
            texts[oid] = raw[:32768].decode("utf-8", "replace")
    require("LICENSE" in tree and hashes[tree["LICENSE"]][0] == LICENSE_HASH, "Source license changed")
    files, groups, docs = [], defaultdict(list), defaultdict(dict)
    prior = {}
    for name in sorted(history):
        versions = history[name]
        oid = selected[name]
        h, size = hashes[oid]
        text = texts.get(oid, "")
        # A negative index -(i+1) indicates a deletion in commit i.
        edits = [i if obj else -i-1 for i,obj in versions]
        earlier = [list(hashes[obj]) for _, obj in versions if obj][1:]
        if earlier:
            prior[name] = earlier
        files.append([name, h, size, edits, title_for(name, text) if text else ""])
        if name in tree:
            root = folder(name)
            groups[root].append(name)
            if name.lower().endswith(".md"):
                docs[root][name] = text
    cards = []
    for root,names in sorted(groups.items()):
        card = math_cards.card(root, docs[root])
        card.update(folder=root, related=math_links.links(root, names, docs[root], ids))
        cards.append(card)
    return dict(schema=1, source=SOURCE, revision=rev, commits=commits,
                catalogIdsSha256=sha(encode(sorted(ids))), priorVersions=prior,
                columns=["path", "sha256", "size", "edits", "title"], files=files, cards=cards)


def validate(feed):
    require(feed["schema"] == 1 and feed["source"] == SOURCE and
            feed["columns"] == ["path", "sha256", "size", "edits", "title"], "Invalid schema")
    if "catalogIdsSha256" in feed:
        pin = feed["catalogIdsSha256"]
        require(isinstance(pin, str) and DIGEST.fullmatch(pin), "Invalid catalog ID fingerprint")
    commits, files = feed["commits"], feed["files"]
    require(commits and len({c[0] for c in commits}) == len(commits) and
            commits[0][0] == feed["revision"], "Invalid revision")
    for oid, ts, subject in commits:
        require(HEX.fullmatch(oid) and type(ts) is int and 0 <= ts < 10**11
                and isinstance(subject, str) and len(subject) <= 220, "Invalid source history")
    prior = feed.get("priorVersions", {})
    require(isinstance(prior, dict), "Invalid prior versions")
    seen, active, revised = set(), set(), set()
    for path, digest, size, edits, title in files:
        require(path_ok(path) and path not in seen and DIGEST.fullmatch(digest) and
                type(size) is int and 0 <= size <= 110 << 20 and
                isinstance(title,str) and len(title) <= 180, "Invalid file record")
        seen.add(path)
        require(edits and all(type(i) is int for i in edits) and edits[-1] >= 0, "Invalid edits")
        order = [i if i >= 0 else -i-1 for i in edits]
        require(order == sorted(set(order)) and order[-1] < len(commits), "Invalid change order")
        require(not any(a < 0 and b < 0 for a, b in zip(edits, edits[1:])),
                "Consecutive deletions without restoration")
        older = sum(i >= 0 for i in edits) - 1
        if older and "priorVersions" in feed:
            revised.add(path)
            pairs = prior.get(path)
            require(isinstance(pairs, list) and len(pairs) == older, "Missing prior versions")
            for pair in pairs:
                require(isinstance(pair, list) and len(pair) == 2
                        and isinstance(pair[0], str) and DIGEST.fullmatch(pair[0])
                        and type(pair[1]) is int and 0 <= pair[1] <= 110 << 20,
                        "Invalid prior version")
        if edits[0] >= 0:
            active.add(path)
        if path == "LICENSE":
            require(digest == LICENSE_HASH, "Unexpected source license")
    require(revised == prior.keys(), "Unexpected prior versions")
    require("LICENSE" in active, "Missing license")
    require(sorted(c["folder"] for c in feed["cards"]) == sorted({folder(p) for p in active}),
            "Directory coverage differs")
    for c in feed["cards"]:
        require(isinstance(c["title"], str) and c["title"] and isinstance(c["summary"], str)
                and (not c["entry"] or c["entry"] in active and folder(c["entry"]) == c["folder"])
                and all(isinstance(c[k],list) and all(isinstance(v,str) for v in c[k])
                        for k in ["related","signals"]), "Invalid directory entry")
        links = c["related"]
        require(all(key.strip() and key == key.strip() for key in links)
                and len(links) == len(set(links)), "Empty or duplicate related catalog ID")
    return dict(active=len(active), archived=len(seen)-len(active),
                folders=len(feed["cards"])-1, commits=len(commits),
                pdf=sum(p.lower().endswith(".pdf") for p in active),
                lean=sum(p.lower().endswith(".lean") for p in active),
                linkedFolders=sum(bool(c["related"]) for c in feed["cards"]))


def manifest(feed, compressed):
    meta = dict(source=SOURCE, schema=1, revision=feed["revision"],
                committed=feed["commits"][0][1], sha256=sha(compressed),
                size=len(compressed), counts=validate(feed))
    # Preserve pair-only replay for editions published before ID pins existed.
    if "catalogIdsSha256" in feed:
        meta["catalogIdsSha256"] = feed["catalogIdsSha256"]
    if "priorVersions" in feed:
        meta["priorVersionsSha256"] = sha(encode(feed["priorVersions"]))
    return meta


def read_pair(dist):
    meta = json.loads((dist/MANIFEST).read_bytes())
    require((dist/BODY).stat().st_size <= MAX_ZIP, "Archive too large")
    raw = (dist/BODY).read_bytes()
    require(meta["sha256"] == sha(raw), "Wrong archive digest")
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as handle:
        body = handle.read(MAX_RAW+1)
        require(len(body) <= MAX_RAW, "Oversized index")
    feed = json.loads(body)
    require(encode(feed) == body and meta == manifest(feed, raw), "Archive does not match manifest")
    return meta, feed


def check(dist):
    return read_pair(dist)[0]


def versions(feed, row):
    """Yield (commit index, deleted, SHA-256, bytes) from a validated file row."""
    path, digest, size, edits, _ = row
    pins = iter([(digest, size), *feed.get("priorVersions", {}).get(path, [])])
    for edit in edits:
        if edit < 0:
            yield -edit - 1, True, None, None
        else:
            # Editions predating priorVersions have no earlier byte evidence.
            yield edit, False, *next(pins, (None, None))


def file_history(feed, path):
    for row in feed["files"]:
        if row[0] == path:
            return [dict(commit=feed["commits"][i][0], deleted=deleted, sha256=digest, size=size)
                    for i, deleted, digest, size in versions(feed, row)]
    raise ValueError("Unknown file path")


def check_continuity(previous, current):
    """A refresh may add history but cannot replace already published evidence."""
    delta = len(current["commits"]) - len(previous["commits"])
    require(delta >= 0 and current["commits"][delta:] == previous["commits"],
            "Source history diverged. Review before rebaselining.")
    require("priorVersions" not in previous or "priorVersions" in current,
            "Missing historical version evidence")
    # The catalog can change independently of the source revision.
    require("catalogIdsSha256" not in previous or "catalogIdsSha256" in current,
            "Missing catalog ID fingerprint")
    remaining = {row[0]: row for row in previous["files"]}
    for row in current["files"]:
        path = row[0]
        old = remaining.pop(path, None)
        before = list(versions(previous, old)) if old else []
        retained = [(i - delta, deleted, h, size)
                    for i, deleted, h, size in versions(current, row) if i >= delta]
        require(len(before) == len(retained), f"Changed file history for {path!r}")
        for left, right in zip(before, retained):
            require(left[:2] == right[:2] and (left[2] is None or left == right),
                    f"Changed version evidence for {path!r}")
    require(not remaining, "Previous path missing from archive")


def catalog_ids(dist):
    raw = (dist / "catalog.json.gz").read_bytes()
    if (dist / "manifest.json").exists():
        expected = json.loads((dist / "manifest.json").read_bytes())["sha256"]
        require(sha(raw) == expected, "Catalog SHA-256 mismatch")
    catalog = json.loads(gzip.decompress(raw))
    require(catalog["columns"].count("id") == 1, "Expected one catalog ID column")
    key = catalog["columns"].index("id")
    ids = set()
    for row in catalog["rows"]:
        require(isinstance(row, list) and len(row) > key and isinstance(row[key], str)
                and row[key].strip() and row[key].strip() == row[key], "Invalid catalog ID")
        require(row[key] not in ids, "Duplicate catalog ID")
        ids.add(row[key])
    require(ids, "Empty catalog")
    return ids


def link_status(dist, ids):
    meta, feed = read_pair(dist)
    if meta.get("catalogIdsSha256") != sha(encode(sorted(ids))):
        return "rebuild"
    for card in feed["cards"]:
        require(ids.issuperset(card["related"]), "Missing related catalog ID")
    return "current" if "priorVersions" in feed else "rebuild"


def catalog_status(dist):
    return link_status(dist, catalog_ids(dist))


def publish(repo, dist):
    previous = None
    if (dist/MANIFEST).exists() or (dist/BODY).exists():
        _, previous = read_pair(dist)
    ids = catalog_ids(dist)
    feed = build(repo, ids, previous)
    raw = encode(feed)
    require(len(raw) <= MAX_RAW, "Archive needs a new storage format")
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb", compresslevel=7, mtime=0) as stream:
        stream.write(raw)
    compressed = buffer.getvalue()
    meta = manifest(feed, compressed)
    if previous:
        check_continuity(previous, feed)
    require(len(compressed) <= MAX_ZIP, "Compressed feed too large")
    with tempfile.TemporaryDirectory(dir=dist) as tmp:
        out = Path(tmp)
        (out/BODY).write_bytes(compressed)
        (out/MANIFEST).write_bytes(encode(meta))
        require(link_status(out, ids) == "current", "Catalog ID fingerprint mismatch")
        for name in (BODY, MANIFEST):
            (out/name).replace(dist/name)
    return meta


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    choice = parser.add_mutually_exclusive_group(required=True)
    choice.add_argument("--repo", type=Path)
    choice.add_argument("--check", action="store_true")
    choice.add_argument("--history", metavar="PATH", help="list all recorded edits to one exact path")
    choice.add_argument("--catalog-status", action="store_true",
                        help="check the pair and print current or rebuild for these catalog IDs")
    parser.add_argument("--dist", type=Path, default=Path("dist"))
    parser.add_argument("--previous", type=Path, help="with --check, compare an earlier edition directory")
    args = parser.parse_args()
    if args.previous is not None:
        if not args.check:
            parser.error("--previous requires --check")
        meta, current = read_pair(args.dist)
        check_continuity(read_pair(args.previous)[1], current)
        print(json.dumps(meta, sort_keys=True))
        sys.exit(0)
    if args.history is not None:
        try:
            print(json.dumps(file_history(read_pair(args.dist)[1], args.history), sort_keys=True))
        except (ValueError, OSError, KeyError, TypeError) as error:
            parser.error(str(error))
        sys.exit(0)
    if args.catalog_status:
        print(catalog_status(args.dist))
        sys.exit(0)
    result = check(args.dist) if args.check else publish(args.repo, args.dist)
    print(json.dumps(result, sort_keys=True))
