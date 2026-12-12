#!/usr/bin/env python3
"""Check fixed Euler inputs offline. Only --replay invokes the pinned Lean build."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

DEMO = Path(__file__).resolve().parents[1] / "formal/euler"
PINS = {
    "Target": "6ee7e5835e6a427dfbfef0411a05b38bd81686c9e6df98389318e6c669222eab",
    "Proof": "65aa87174f700ae35da5135856f9451765df9d119d85cc93844f98d9639ef01a",
    "Check": "8479ea9b1140923a253f419a704b18997ac4395af5788fcdd68f64715ea2877f",
}
VERSION = "4.19.0"
REVISION = "6caaee842e9495688c1567e78c0e68dbb96942aa"
EXPECTED = "'eulerChecked' does not depend on any axioms\n"


def source():
    parts = []
    for name, digest in PINS.items():
        data = (DEMO / (name + ".lean")).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"changed {name}.lean")
        parts.append(data)
    return b"\n".join(parts)


def replay():
    data = source()
    with tempfile.TemporaryDirectory() as work:
        Path(work, "Euler.lean").write_bytes(data)
        env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG") if k in os.environ}
        for arg, expected in (("--short-version", VERSION + "\n"), ("--githash", REVISION + "\n"),
                              ("Euler.lean", EXPECTED)):
            run = subprocess.run(["lean", arg], cwd=work, env=env, timeout=90,
                                 stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, encoding="utf-8")
            print(f"$ lean {arg}\n{run.stdout}", end="")
            if run.returncode or run.stdout != expected:
                raise ValueError(f"unexpected status or output for lean {arg}")
        return dict(schema=1, theorem="eulerChecked", version=VERSION, revision=REVISION,
                    statement_sha256=PINS["Target"], artifact_sha256=PINS["Proof"],
                    check_sha256=PINS["Check"], command="lean Euler.lean", log=run.stdout,
                    assumptions=[], placeholders=[], axioms=[], result="passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", action="store_true")
    if parser.parse_args().replay:
        print("FMR_EULER_RECEIPT " + json.dumps(replay(), sort_keys=True, separators=(",", ":")))
    else:
        source()
        print("Euler input hashes match. Lean was not run.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.TimeoutExpired) as error:
        sys.exit(f"Euler check: {error}")
