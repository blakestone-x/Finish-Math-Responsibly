#!/usr/bin/env python3
"""Compare active catalog links with two pinned Formal Conjectures Git trees."""
import argparse
from collections import defaultdict
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import quote, unquote

DIST = Path(__file__).resolve().parents[1] / "dist"
REPOSITORY = "https://github.com/google-deepmind/formal-conjectures"
DIRECT = "80b5e122847483703fb0590189ef3d101a9f1f76"
LICENSE_SHA256 = "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"
PREFIX = "FormalConjectures/"
SOURCE = dict(repository=REPOSITORY, credit="The Formal Conjectures Authors",
              license="Apache-2.0", licenseSha256=LICENSE_SHA256, scope=PREFIX + "**/*.lean")
STATES = ("same", "changed", "citedOnly", "directOnly")
OID = re.compile("[0-9a-f]{40}")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(items):
    obj = dict(items)
    require(len(obj) == len(items), "duplicate JSON key")
    return obj


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def valid_path(path):
    return (path.isprintable() and path.endswith(".lean") and "\\" not in path
            and not set(path.split("/")) & {"", ".", ".."})


def catalog(dist):
    manifest = json.loads((dist / "manifest.json").read_bytes(), object_pairs_hook=unique)
    raw = (dist / "catalog.json.gz").read_bytes()
    require(sha(raw) == manifest["sha256"], "catalog hash mismatch")
    data = json.loads(gzip.decompress(raw), object_pairs_hook=unique)
    meta, columns = data["meta"], data["columns"]
    pin = manifest["formalRevision"]
    require(OID.fullmatch(pin) and OID.fullmatch(meta["revision"]), "invalid revision")
    require(meta["schema"] == 2 and len(data["rows"]) == meta["total"]
            and all(manifest[k] == v for k, v in meta.items())
            and len(columns) == len(set(columns)), "inconsistent schema 2 snapshot")
    key, formal, archived, origin = map(columns.index, ("id", "formal", "archived", "origin"))
    prefix = f"{REPOSITORY}/blob/{pin}/{PREFIX}"
    seen, links, without = set(), defaultdict(list), []
    active = 0
    for row in data["rows"]:
        require(len(row) == len(columns) and type(row[archived]) is bool, "invalid catalog row")
        pid, url = row[key], row[formal]
        require(isinstance(pid, str) and pid.strip() and pid not in seen, "invalid or duplicate ID")
        seen.add(pid)
        if row[archived]:
            continue
        active += 1
        if not url.startswith(REPOSITORY + "/"):
            if row[origin] == "data/catalog.json":
                without.append(pid)
            continue
        path, _, anchor = url.removeprefix(prefix).partition("#")
        decoded = unquote(path, errors="strict")
        require(url.startswith(prefix) and valid_path(decoded) and quote(decoded) == path
                and re.fullmatch("L[1-9][0-9]*", anchor), f"invalid formal link for {pid}")
        links[decoded].append(pid)
    require(active == meta["active"], "incorrect active record count")
    pairs = sorted((pid, path) for path, ids in links.items() for pid in ids)
    info = dict(revision=meta["revision"], sha256=manifest["sha256"], formalRevision=pin,
                idPathSha256=sha(encode(pairs)), withoutFormalLink=sorted(without))
    return info, {p: sorted(ids) for p, ids in links.items()}


def git(repo, *args):
    # No checkout, hooks, external filters, replacement objects or lazy network fetches.
    keep = {"PATH", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "GIT_SSL_CAINFO"}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT="0",
               GIT_NO_LAZY_FETCH="1", GIT_NO_REPLACE_OBJECTS="1")
    return subprocess.check_output(
        ["git", "-C", str(repo), "-c", "core.hooksPath=" + os.devnull,
         "-c", "protocol.allow=never", *args],
        env=env, stdin=subprocess.DEVNULL, timeout=180)


def tree(repo, revision):
    require(OID.fullmatch(revision) and git(repo, "cat-file", "-t", revision) == b"commit\n",
            "expected a pinned commit")
    root = git(repo, "rev-parse", "--verify", revision + "^{tree}").decode().strip()
    raw = git(repo, "ls-tree", "-rz", revision, "--", "LICENSE", PREFIX)
    files = {}
    license_hash = None
    require(raw.endswith(b"\0"), "empty or incomplete tree listing")
    for item in raw.split(b"\0")[:-1]:
        header, name = item.decode().split("\t", 1)
        mode, kind, oid = header.split()
        if name != "LICENSE" and not name.endswith(".lean"):
            continue
        require(mode in ("100644", "100755") and kind == "blob" and OID.fullmatch(oid),
                f"expected a regular file at {name!r}")
        if name == "LICENSE":
            license_hash = sha(git(repo, "cat-file", "blob", oid))
            continue
        path = name.removeprefix(PREFIX)
        require(name.startswith(PREFIX) and valid_path(path) and path not in files,
                f"invalid Lean path {name!r}")
        files[path] = oid
    require(license_hash == LICENSE_SHA256, "review changed or missing Formal Conjectures license")
    require(files, "empty Formal Conjectures tree")
    info = dict(revision=revision, tree=root, listingSha256=sha(encode(sorted(files.items()))),
                licenseUrl=f"{REPOSITORY}/blob/{revision}/LICENSE")
    return info, files


def inventory(repo, pin):
    cited, a = tree(repo, pin)
    direct, b = tree(repo, DIRECT) if pin != DIRECT else (cited, a)
    states = dict(same=sorted(p for p in a.keys() & b.keys() if a[p] == b[p]),
                  changed=sorted(p for p in a.keys() & b.keys() if a[p] != b[p]),
                  citedOnly=sorted(a.keys() - b.keys()), directOnly=sorted(b.keys() - a.keys()))
    return cited, direct, states


def fetch(pin):
    require(OID.fullmatch(pin), "invalid catalog pin")
    with tempfile.TemporaryDirectory() as repo:
        git(repo, "init", "--bare", "--quiet", "--template=")
        git(repo, "-c", "fetch.fsckObjects=true", "-c", "protocol.https.allow=always",
            "-c", "http.followRedirects=false", "fetch", "--quiet", "--no-tags",
            "--depth=1", "--no-recurse-submodules", REPOSITORY + ".git", *sorted({pin, DIRECT}))
        return inventory(repo, pin)


def reuse(path, pin):
    old = json.loads(path.read_bytes(), object_pairs_hook=unique)
    cited, direct = old["cited"], old["direct"]
    require(old["schema"] == 1 and old["source"] == SOURCE and cited["revision"] == pin
            and direct["revision"] == DIRECT, "source pins changed, rebuild with --fetch or --repo")
    for entry in (cited, direct):
        require(set(entry) == {"revision", "tree", "listingSha256", "licenseUrl"}
                and OID.fullmatch(entry["tree"]) and re.fullmatch("[0-9a-f]{64}", entry["listingSha256"])
                and entry["licenseUrl"] == f"{REPOSITORY}/blob/{entry['revision']}/LICENSE",
                "invalid cached source metadata")
    files = old["files"]
    states = {k: sorted(files["linked"][k] + files["unlinked"][k]) for k in STATES}
    paths = [p for group in states.values() for p in group]
    require(paths and len(paths) == len(set(paths)) and all(valid_path(p) for p in paths)
            and sha(encode([cited, direct, states])) == old["inventorySha256"],
            "invalid cached inventory")
    return cited, direct, states


def compare(info, links, cited, direct, states):
    linked, unlinked = {}, {}
    for k, paths in states.items():
        linked[k] = [p for p in paths if p in links]
        unlinked[k] = [p for p in paths if p not in links]
    all_paths = set().union(*states.values())
    a, b = all_paths.difference(states["directOnly"]), all_paths.difference(states["citedOnly"])
    counts = dict(linkedIds=sum(map(len, links.values())), linkedPaths=len(links),
                  citedPaths=len(a), directPaths=len(b),
                  linkedCitedPaths=len(a & links.keys()), linkedDirectPaths=len(b & links.keys()),
                  unlinkedCitedPaths=len(a - links.keys()), unlinkedDirectPaths=len(b - links.keys()),
                  changedLinkedPaths=len(linked["changed"]),
                  changedLinkedIds=sum(len(links[p]) for p in linked["changed"]))
    return dict(schema=1, source=SOURCE, catalog=info, cited=cited, direct=direct,
                inventorySha256=sha(encode([cited, direct, states])), counts=counts,
                files=dict(linked=linked, unlinked=unlinked),
                missingAtCited={p: links[p] for p in links.keys() - a},
                missingAtDirect={p: links[p] for p in links.keys() - b})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="directory with catalog and manifest")
    parser.add_argument("--output", type=Path, help="default: formal-index.json in --dist")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--repo", type=Path, help="trusted local Git repository containing both pins")
    mode.add_argument("--fetch", action="store_true", help="fetch both commits over HTTPS")
    mode.add_argument("--reuse", action="store_true", help="read inventory from existing output offline")
    parser.add_argument("--check", action="store_true", help="compare output byte for byte, no writes")
    args = parser.parse_args()
    out = args.output or args.dist / "formal-index.json"
    info, links = catalog(args.dist)
    pin = info["formalRevision"]
    if args.reuse:
        source = reuse(out, pin)
    elif args.fetch:
        source = fetch(pin)
    else:
        source = inventory(args.repo, pin)
    report = compare(info, links, *source)
    payload = encode(report) + b"\n"
    if args.check:
        require(out.read_bytes() == payload, "formal index differs from expected output")
    else:
        tmp = out.with_suffix(".part")
        tmp.write_bytes(payload)
        tmp.replace(out)
    print(json.dumps(report["counts"], sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError) as error:
        sys.exit(f"Formal index: {error}")
