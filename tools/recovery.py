"""Pack a committed FMR edition, or check and restore its exact bytes offline."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile

BLOCK = 512
END = bytes(2 * BLOCK)
LIMIT = 128 * 1024 * 1024
MAX_FILES = 10000
REQUIRED = {"dist/manifest.json", "ledger/events.jsonl"}
DEVICE = re.compile(r"(?:con|aux|prn|nul|com[0-9]|lpt[0-9])(?:\..*)?", re.I)


def check_names(names):
    if len(names) > MAX_FILES or not REQUIRED.issubset(names):
        raise ValueError("Too many files or missing the manifest or review ledger")
    if names != sorted(names):
        raise ValueError("Files out of order")
    seen = {}
    for name in names:
        parts = name.split("/")
        for i, part in enumerate(parts, 1):
            if (not re.fullmatch(r"[a-zA-Z0-9_.-]+", part) or part.endswith(".")
                    or part.lower() == ".git" or DEVICE.fullmatch(part)):
                raise ValueError(f"Unsupported path {name!r}")
            path = "/".join(parts[:i])
            prior = seen.get(path.lower())
            if prior is not None and (prior != path or i == len(parts)):
                raise ValueError(f"Duplicate or conflicting path {name!r}")
            seen[path.lower()] = path if i < len(parts) else False


def header(name, size, mode):
    if mode not in (0o644, 0o755) or not 0 <= size <= LIMIT:
        raise ValueError("Invalid file mode or size")
    item = tarfile.TarInfo(name)
    item.size, item.mode = size, mode
    return item.tobuf(format=tarfile.USTAR_FORMAT, encoding="ascii", errors="strict")


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args])


def pack(output):
    commit = git("rev-parse", "--verify", "HEAD^{commit}").decode().strip()
    entries = []
    total = len(END)
    for row in git("ls-tree", "-rlz", "--full-tree", commit).split(b"\0")[:-1]:
        meta, name = row.split(b"\t", 1)
        mode, kind, oid, size = meta.split()
        if kind != b"blob" or mode not in (b"100644", b"100755"):
            raise ValueError(f"Not a regular file {name!r}")
        size = int(size)
        total += BLOCK + size + (-size % BLOCK)
        if total > LIMIT:
            raise ValueError("Edition exceeds size limit")
        entries.append((name.decode("ascii"), size, int(mode, 8) & 0o777, oid))
    check_names([entry[0] for entry in entries])
    digest = hashlib.sha256()
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        pending = Path(tmp) / "edition.tar"
        with pending.open("xb") as stream:
            for name, size, mode, oid in entries:
                body = git("cat-file", "blob", oid.decode())
                if len(body) != size:
                    raise ValueError("Unexpected Git blob length")
                for chunk in (header(name, size, mode), body, bytes(-size % BLOCK)):
                    stream.write(chunk)
                    digest.update(chunk)
            stream.write(END)
            digest.update(END)
        # Publish only a complete file, without replacing even a dangling symlink.
        os.link(pending, output)
    print(f"Commit {commit}\nSHA-256 {digest.hexdigest()} ({len(entries)} files)")


def parse(data):
    """Read only our canonical USTAR subset. Never ask tar to extract a path."""
    pos = 0
    entries = []
    while pos < len(data) - len(END):
        block = data[pos:pos + BLOCK]
        item = tarfile.TarInfo.frombuf(block, "ascii", "strict")
        if len(entries) >= MAX_FILES or block != header(item.name, item.size, item.mode):
            raise ValueError("Invalid or noncanonical file header")
        start = pos + BLOCK
        end = start + item.size
        pos = end + (-item.size % BLOCK)
        if pos > len(data) - len(END) or any(data[end:pos]):
            raise ValueError("Missing file data or invalid padding")
        entries.append((item.name, item.mode, memoryview(data)[start:end]))
    if data[pos:] != END:
        raise ValueError("Invalid edition trailer")
    check_names([entry[0] for entry in entries])
    return entries


def recover(archive, pin, target=None):
    with archive.open("rb") as stream:
        data = stream.read(LIMIT + 1)
    if len(data) > LIMIT or hashlib.sha256(data).hexdigest() != pin.lower():
        raise ValueError("Archive exceeds size limit or SHA-256 mismatch")
    entries = parse(data)
    if target is not None:
        target.mkdir(mode=0o700)
        try:
            for name, mode, body in entries:
                path = target / name
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("xb") as stream:
                    stream.write(body)
                path.chmod(mode)
        except BaseException:
            shutil.rmtree(target)
            raise
    print(f"{'Restored' if target else 'Verified'} {len(entries)} files, SHA-256 {pin.lower()}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for action in ("pack", "verify", "restore"):
        command = commands.add_parser(action)
        command.add_argument("archive", type=Path)
        if action != "pack":
            command.add_argument("--sha256", required=True)
        if action == "restore":
            command.add_argument("--to", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.action == "pack":
            pack(args.archive)
        else:
            recover(args.archive, args.sha256, getattr(args, "to", None))
    except (OSError, ValueError, tarfile.TarError, subprocess.CalledProcessError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
