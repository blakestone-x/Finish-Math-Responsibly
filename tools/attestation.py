#!/usr/bin/env python3
"""Check Lean + Mathlib evidence as inert data. No proof execution or approval."""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import sys
from urllib.parse import urlsplit

if __package__:
    from . import review
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import review

FILES = ("manifest.json", "evidence.json", "lean-toolchain", "lake-manifest.json",
         "Target.lean", "Proof.lean", "Check.lean", "transcript.txt")
LIMIT = 4 * 1024 * 1024
AXIOMS = ("propext", "Classical.choice", "Quot.sound")
NAME = re.compile(r"[a-zA-Z_][a-zA-Z_0-9']{0,127}")
PIN = re.compile(r"(?!0+$)[a-f0-9]{40}(?:[a-f0-9]{24})?")
TOOLCHAIN = re.compile(r"leanprover/lean4:v4\.[0-9]+\.[0-9]+")
FORBIDDEN = re.compile(r"\b(?:admit|sorry|sorryAx|mkSorry|axiom|constant|native_decide|"
                       r"trustCompiler|skipKernelTC)\b", re.IGNORECASE)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def bundle(directory):
    """Use fixed basenames and bounded reads. Never follow a submitted path."""
    result = {}
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    root = os.open(directory, flags | os.O_DIRECTORY)
    try:
        for name in FILES:
            with os.fdopen(os.open(name, flags, dir_fd=root), "rb") as stream:
                require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "regular files required")
                raw = stream.read(LIMIT + 1)
                require(0 < len(raw) <= LIMIT and b"\0" not in raw, f"invalid size or NUL in {name}")
                result[name] = raw
    finally:
        os.close(root)
    return result


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate JSON key")
    return obj


def invalid_number(_):
    raise ValueError("integer JSON numbers only")


def parse(raw):
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique,
                      parse_constant=invalid_number, parse_float=invalid_number)


def fields(obj, keys):
    require(type(obj) is dict and obj.keys() == set(keys.split()), "missing or unexpected fields")


def text(s):
    require(type(s) is str and s and s.strip() == s and s.isprintable() and len(s) <= 8000
            and s.casefold() not in ("n/a", "tbd", "none", "unknown", "todo", "-", "null"),
            "incomplete text")
    return s


def url(s):
    parts = urlsplit(text(s))
    require(s.startswith("https://") and parts.hostname and parts.port != 0
            and not parts.netloc.endswith(":") and "@" not in parts.netloc
            and not re.search(r"[\s\\]", s), "expected an HTTPS reference")


def strings(values):
    require(type(values) is list, "expected a list")
    names = {text(x) for x in values}
    require(len(names) == len(values), "duplicate entry")
    return names


def pins(items, lock=False):
    require(type(items) is list and items, "missing dependencies")
    result = {}
    for item in items:
        if lock:
            require(type(item) is dict and item.get("type") == "git", "only Git packages supported")
            url(item.get("url"))
            if item.get("name") == "mathlib":
                require(item["url"].removesuffix(".git") ==
                        "https://github.com/leanprover-community/mathlib4", "unexpected Mathlib origin")
        else:
            fields(item, "name revision")
        name, rev = text(item.get("name")), text(item.get("rev" if lock else "revision"))
        require(re.fullmatch(r"[a-zA-Z0-9_-]+", name) and name not in result and PIN.fullmatch(rev),
                "duplicate package or invalid dependency pin")
        result[name] = rev
    require("mathlib" in result, "missing Mathlib")
    return result


def digest(raw):
    return sha256(raw).hexdigest()


def manifest(m, files):
    fields(m, "schema method theorem statement_sha256 artifact_sha256 check_sha256 toolchain "
              "revision dependencies command allowed_axioms assumptions placeholders trust lockfile_sha256")
    require(type(m["schema"]) is int and m["schema"] == 1 and m["method"] == "lean-mathlib",
            "expected a v1 Lean + Mathlib manifest")
    require(m["command"] == "lake env lean Replay.lean", "unsupported replay recipe")
    require(TOOLCHAIN.fullmatch(text(m["toolchain"])) and PIN.fullmatch(text(m["revision"]))
            and files["lean-toolchain"] == (m["toolchain"] + "\n").encode(), "invalid compiler pin")
    require(m["placeholders"] == [] and m["assumptions"] == [] and strings(m["trust"]),
            "placeholders, extra assumptions or missing trust disclosures")
    for name, field in (("Target.lean", "statement"), ("Proof.lean", "artifact"),
                        ("Check.lean", "check"), ("lake-manifest.json", "lockfile")):
        require(digest(files[name]) == m[field + "_sha256"], f"hash mismatch for {name}")
    lock = parse(files["lake-manifest.json"])
    require(type(lock) is dict and re.fullmatch(r"1\.[0-9]+\.[0-9]+", text(lock.get("version"))),
            "expected a version 1 Lake manifest")
    require(pins(m["dependencies"]) == pins(lock.get("packages"), lock=True),
            "dependencies differ from the locked package set")


def correspondence(c, m, files):
    fields(c, "problem source report analysis independently_prepared target proof "
              "statement_sha256 artifact_sha256")
    text(c["problem"])
    url(c["source"])
    url(c["report"])
    require(c["independently_prepared"] is True and len(text(c["analysis"])) >= 40
            and c["statement_sha256"] == m["statement_sha256"]
            and c["artifact_sha256"] == m["artifact_sha256"], "incomplete target correspondence")
    target, proof, theorem = text(c["target"]), text(c["proof"]), text(m["theorem"])
    require(all(NAME.fullmatch(n) for n in (target, proof, theorem))
            and len({target, proof, theorem}) == 3, "expected three distinct declaration names")
    src = [files[name].decode("utf-8") for name in ("Target.lean", "Proof.lean", "Check.lean")]
    require(not any(FORBIDDEN.search(s) for s in src), "placeholder or unsupported Lean token")
    target_start = re.search(rf"(?m)^def {target} *: *Prop *:=", src[0])
    proof_start = re.search(rf"(?m)^(?:lemma|theorem) {proof}(?=[\s:])", src[1])
    require(target_start and proof_start, "missing target or proof declaration")
    signature, _, body = src[1][proof_start.end():].partition(":=")
    incomplete = ("", "_", "?_", "by", "...")
    require(":" in signature and body.strip() not in incomplete
            and src[0][target_start.end():].strip() not in incomplete, "incomplete declaration")
    wrapper = f"theorem {theorem} : {target} := {proof}\n#print axioms {theorem}\n"
    require(src[2] == wrapper, "unexpected typed comparison wrapper")
    return digest("\n".join(src).encode("utf-8"))


def axioms(items, m, allowed, transcript):
    require(type(items) is list, "missing observed axioms")
    observed = []
    for item in items:
        fields(item, "name reason report")
        url(item["report"])
        require(len(text(item["reason"])) >= 20, "missing axiom review")
        observed.append(text(item["name"]))
    require(strings(observed) == strings(m["allowed_axioms"])
            and set(observed) <= set(allowed) <= set(AXIOMS), "axiom outside reviewed policy")
    message = ("depends on axioms: [" + ", ".join(observed) + "]"
               if observed else "does not depend on any axioms")
    require(transcript == f"'{m['theorem']}' {message}\n".encode(), "unexpected axiom transcript")


def bind_claim(path, claim, round_number, submission, problem, manifest):
    """Compare one exact claim in an operator-selected offline ledger."""
    require(isinstance(claim, str) and re.fullmatch(r"FMR-[1-9][0-9]*", claim)
            and type(round_number) is int and round_number > 0
            and isinstance(submission, str) and review.HASH.fullmatch(submission),
            "expected a claim ID, positive round and submission digest")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "regular ledger file required")
        raw = stream.read(LIMIT + 1)
    require(len(raw) <= LIMIT, "ledger exceeds 4 MiB")
    # Replaying just the selected claim could hide an opposing result or
    # invalid identity elsewhere. Never infer a decision from the problem ID.
    replay = review.replay(review.parse_ledger(raw), online=False)
    record = next((c for c in replay["claims"] if c["id"] == claim), None)
    require(record is not None, "claim missing from supplied ledger")
    require(record["submission"] == submission, "different submission digest")
    require(record["round"] == round_number, "different review round")
    require(record["problem"] == problem, "different problem ID")
    for field in ("statement_sha256", "artifact_sha256"):
        require(record[field] == manifest[field], f"claim mismatch for {field}")
    return dict(id=claim, problem=problem, round=round_number, submission=submission,
                ledger_sha256=digest(raw), status=record["status"], receipts_authenticated=False)


def check(directory, allowed=(), statement_sha256=None, artifact_sha256=None, *,
          ledger=None, claim=None, round_number=None, submission=None):
    selectors = (ledger, claim, round_number, submission)
    binding = any(value is not None for value in selectors)
    if binding:
        require(all(value is not None for value in selectors),
                "supply --ledger, --claim, --round and --submission together")
        require(statement_sha256 is None and artifact_sha256 is None,
                "choose a ledger claim or manual hashes, not both")
    files = bundle(directory)
    m, e = parse(files["manifest.json"]), parse(files["evidence.json"])
    manifest(m, files)
    fields(e, "schema manifest_sha256 replay_sha256 transcript_sha256 toolchain revision theorem "
              "exit_code placeholders correspondence axioms")
    require(type(e["schema"]) is int and e["schema"] == 1 and e["placeholders"] == []
            and type(e["exit_code"]) is int and e["exit_code"] == 0, "incomplete or failed run")
    require(all(m[key] == e[key] for key in ("toolchain", "revision", "theorem"))
            and e["manifest_sha256"] == digest(files["manifest.json"])
            and e["transcript_sha256"] == digest(files["transcript.txt"]), "unbound evidence")
    require(e["replay_sha256"] == correspondence(e["correspondence"], m, files),
            "different assembled replay")
    axioms(e["axioms"], m, allowed, files["transcript.txt"])
    if statement_sha256 is not None or artifact_sha256 is not None:
        require((statement_sha256, artifact_sha256) == (m["statement_sha256"], m["artifact_sha256"]),
                "supply both matching submission hashes")
    result = dict(result="structure-only", executed=False, verified=False,
                  submission_hashes_compared=binding or statement_sha256 is not None,
                  manifest_sha256=e["manifest_sha256"], evidence_sha256=digest(files["evidence.json"]),
                  statement_sha256=m["statement_sha256"], artifact_sha256=m["artifact_sha256"])
    if binding:
        result["binding"] = bind_claim(ledger, claim, round_number, submission,
                                       e["correspondence"]["problem"], m)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", type=Path, required=True, metavar="DIRECTORY")
    parser.add_argument("--allow-axiom", choices=AXIOMS, action="append", default=[])
    parser.add_argument("--statement-sha256", help="trusted statement digest from the submission")
    parser.add_argument("--artifact-sha256", help="trusted artifact digest from the submission")
    parser.add_argument("--ledger", type=Path, help="trusted offline review ledger")
    parser.add_argument("--claim", help="exact FMR issue ID")
    parser.add_argument("--round", type=int, help="expected current review round")
    parser.add_argument("--submission", help="original submission SHA-256 from the public receipt")
    args = parser.parse_args()
    print(json.dumps(check(args.check, args.allow_axiom, args.statement_sha256,
                           args.artifact_sha256, ledger=args.ledger, claim=args.claim,
                           round_number=args.round, submission=args.submission), sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RecursionError) as error:
        sys.exit(f"Evidence rejected: {error}")
