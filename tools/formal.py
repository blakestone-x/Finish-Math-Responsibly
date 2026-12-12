#!/usr/bin/env python3
"""Replay only the fixed list theorem, or check a receipt without executing it."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "formal"
OUTPUT = ROOT / "build/lean/receipt.json"
PIN = "c9eee840cd843b9d1ff0e0a3f9203819c8595ea6959478e7edaf3cf0087055ac"
LOG = "'fmrChecked' does not depend on any axioms\n"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_demo():
    raw = (DEMO / "manifest.json").read_bytes()
    require(hashlib.sha256(raw).hexdigest() == PIN, "unrecognized demo manifest")
    spec = json.loads(raw)
    require((DEMO / "lean-toolchain").read_bytes() == (spec["toolchain"] + "\n").encode(),
            "wrong toolchain pin")
    sources = []
    for filename, key in (("Target", "statement"), ("Proof", "artifact"), ("Check", "check")):
        source = (DEMO / (filename + ".lean")).read_bytes()
        require(hashlib.sha256(source).hexdigest() == spec[key + "_sha256"],
                f"changed {filename}.lean")
        sources.append(source)
    return spec, b"\n".join(sources)


def encode(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False)


def receipt(spec, version, revision, log):
    require(version == "4.19.0" and revision == spec["revision"], "unexpected Lean build")
    require(log == LOG, f"unexpected axiom report or additional diagnostics: {log!r}")
    return dict(schema=1, statement_sha256=spec["statement_sha256"],
                artifact_sha256=spec["artifact_sha256"], manifest_sha256=PIN,
                version=version, revision=revision, command="lean Replay.lean", log=log,
                axioms=[], placeholders=[], assumptions=[], result="passed")


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate receipt key")
    return obj


def check(path):
    spec, _ = read_demo()
    expected = receipt(spec, "4.19.0", spec["revision"], LOG)
    data = json.loads(path.read_bytes(), object_pairs_hook=unique)
    require(encode(data) == encode(expected), "receipt does not match this demonstration")


def replay():
    OUTPUT.unlink(missing_ok=True)
    spec, source = read_demo()
    with tempfile.TemporaryDirectory() as work:
        # No paths, build scripts, commands or imports from external submissions.
        Path(work, "Replay.lean").write_bytes(source)
        env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG") if k in os.environ}

        def lean(arg):
            proc = subprocess.run(["lean", arg], cwd=work, env=env, timeout=90,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  encoding="utf-8", stdin=subprocess.DEVNULL)
            print(f"$ lean {arg}\n{proc.stdout}", end="")
            require(proc.returncode == 0, f"Lean exited with status {proc.returncode}")
            return proc.stdout

        version = lean("--short-version").strip()
        revision = lean("--githash").strip()
        require(version == "4.19.0" and revision == spec["revision"], "unexpected Lean build")
        data = receipt(spec, version, revision, lean("Replay.lean"))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(encode(data) + "\n", encoding="utf-8")
    print("FMR_LEAN_RECEIPT " + encode(data))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--replay", action="store_true", help="run the trusted example only")
    mode.add_argument("--check", type=Path, help="check receipt consistency without running Lean")
    args = parser.parse_args()
    if args.replay:
        replay()
    else:
        check(args.check)
        print("Receipt matches pinned demo and expected log. Origin and execution unverified.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        sys.exit(f"Formal replay: {error}")
