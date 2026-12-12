"""Replay only the fixed Mathlib example in a trusted, disposable checkout."""
from pathlib import Path
from hashlib import sha256
import argparse
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "formal/mathlib"
COMMIT = "c44e0c8ee63ca166450922a373c7409c5d26b00b"
LEAN = "6caaee842e9495688c1567e78c0e68dbb96942aa"
LIB = "Mathlib/Data/Nat/Prime/Infinite.lean"
TREE = {
    "lakefile.lean":"71b16dbbeb8d3d459ee906003f5404eef62a5435e3cd1b154824ecc08155a321",
    "lake-manifest.json":"5c6421b650bc87a2427a892a39e5522dc44543ca4ac1bd6e9f08d536c044a752",
    LIB:"f9ec0b82a10cc8d8dc23610fb195a191b886062207916356b2d3e416d47c2fd8"
}
FILES = {
    "Target.lean":"cb3df45eb241d79f245828389ded3812dc47898fee343646009540fdda5ade75",
    "Proof.lean":"4a2dded91c3a8412b29d32f21104ac030db2153fe2c29541138d211be49f2a3e",
    "Check.lean":"8651013607962d513e4da2bba5c802ae22dd045c4e6389aadd3af97deee621ba"
}
ALLOWED = {"propext", "Classical.choice", "Quot.sound"}


def require(value, msg):
    if not value:
        raise ValueError(msg)


def pinned(folder, pins):
    chunks = {}
    for name, digest in pins.items():
        path = folder / name
        require(path.is_file() and not path.is_symlink(), "not a file: " + name)
        chunks[name] = path.read_bytes()
        require(sha256(chunks[name]).hexdigest() == digest, "input digest mismatch: " + name)
    return chunks


def parse(log):
    if log == "'primeChecked' does not depend on any axioms\n":
        return []
    found = re.fullmatch(r"'primeChecked' depends on axioms: \[([a-zA-Z., ]+)\]\n", log)
    require(found, "unexpected Lean transcript")
    names = found[1].split(", ")
    require(set(names) <= ALLOWED and len(set(names)) == len(names), "unapproved or duplicate axiom")
    return names


def run(work, *cmd):
    proc = subprocess.run(cmd, cwd=work, timeout=180, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    print("$", *cmd, flush=True)
    print(proc.stdout, end="", flush=True)
    require(proc.returncode == 0, "command failed")
    return proc.stdout


def replay(work):
    require(run(work,"lean","--githash").strip() == LEAN, "wrong compiler")
    require(run(work,"git","rev-parse","HEAD").strip() == COMMIT, "wrong Mathlib")
    files = pinned(work, TREE)
    require((work / "lean-toolchain").read_text() == "leanprover/lean4:v4.19.0\n", "toolchain")
    dependencies = {}
    for pkg in json.loads(files["lake-manifest.json"])["packages"]:
        require(pkg["type"] == "git" and re.fullmatch("[A-Za-z0-9_-]+",pkg["name"]), "unexpected lock")
        folder = work / ".lake/packages" / pkg["name"]
        require(run(folder,"git","rev-parse","HEAD").strip() == pkg["rev"], "dependency mismatch")
        dependencies[pkg["name"]] = pkg["rev"]
    module = work / ".lake/build/lib/lean" / Path(LIB).with_suffix(".olean")
    module.parent.mkdir(parents=True,exist_ok=True)
    # Re-elaborate the upstream theorem itself, even when dependencies are cached.
    module.unlink(missing_ok=True)
    run(work,"lake","env","lean","-o",str(module),LIB)
    require(module.is_file() and not module.is_symlink() and module.stat().st_size > 0,
            "missing recompiled theorem module")
    source = b"\n".join(pinned(SOURCE,FILES).values())
    with (work / "Replay.lean").open('xb') as out:
        out.write(source)
    log = run(work,"lake","env","lean","Replay.lean")
    result = dict(schema=1, theorem="primeChecked", result="passed", version="4.19.0",
                  revision=LEAN, mathlib=COMMIT, inputs=FILES, library=TREE, dependencies=dependencies,
                  axioms=parse(log), log=log, placeholders=[], assumptions=[],
                  replay_sha256=sha256(source).hexdigest(), command="lake env lean Replay.lean")
    print("FMR_MATHLIB_RECEIPT " + json.dumps(result,sort_keys=True,separators=(",",":")))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", type=Path, help="trusted, disposable Mathlib checkout only")
    args = parser.parse_args()
    pinned(SOURCE,FILES)
    if args.replay:
        replay(args.replay.resolve())
    else:
        print("Prime theorem input hashes match. No compiler run requested.")
