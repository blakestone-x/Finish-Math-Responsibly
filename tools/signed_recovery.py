"""Check a custodian's detached signature before verifying or restoring an FMR edition."""
import argparse
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile

if __package__:
    from . import recovery
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import recovery


def bounded(path, limit):
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if not data or len(data) > limit:
        raise ValueError(f"Empty or oversized input: {path}")
    return data


def check_status(output, primary):
    # Machine-readable GnuPG status only. Never match a display name or key ID.
    statuses = [line.split() for line in output.split(b"\n") if line]
    if any(len(fields) < 2 or fields[0] != b"[GNUPG:]" for fields in statuses):
        raise ValueError("Malformed GnuPG status")
    tags = [fields[1] for fields in statuses]
    rejected = {b"EXPSIG", b"EXPKEYSIG", b"REVKEYSIG", b"BADSIG", b"ERRSIG",
                b"NO_PUBKEY", b"FAILURE", b"ERROR", b"NODATA", b"BADARMOR",
                b"SIGEXPIRED", b"KEYREVOKED"}
    if rejected.intersection(tags) or any(tags.count(tag) != 1 for tag in
                                          (b"NEWSIG", b"GOODSIG", b"VALIDSIG")):
        raise ValueError("Expected one valid, unexpired signature")
    # VALIDSIG reports the signing key first, and its primary fingerprint last.
    # Require a binary document signature using SHA-256, SHA-384 or SHA-512.
    fields = statuses[tags.index(b"VALIDSIG")][2:]
    if len(fields) != 10 or fields[7] not in (b"8", b"9", b"10") or fields[8] != b"00":
        raise ValueError("Unsupported signature format or digest")
    if fields[9] != primary.upper().encode("ascii"):
        raise ValueError("Unexpected primary key fingerprint")


def authenticate(record, signature, keyring, fingerprint, commit):
    if not re.fullmatch(r"[0-9a-fA-F]{40}", fingerprint):
        raise ValueError("Expected a full OpenPGP v4 primary fingerprint")
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Expected a full lowercase Git commit ID")
    # Parse and verify the same bytes even if the external files are replaced.
    data = bounded(record, 106)
    match = re.fullmatch(rb"([0-9a-f]{40})\n([0-9a-f]{64})\n", data)
    if not match or match[1].decode() != commit:
        raise ValueError("Malformed edition record or unexpected revision")
    with tempfile.TemporaryDirectory() as directory:
        home = Path(directory).resolve()
        keys, sig = home / "custodian.gpg", home / "edition.sig"
        keys.write_bytes(bounded(keyring, 4 * 1024 * 1024))
        sig.write_bytes(bounded(signature, 64 * 1024))
        result = subprocess.run([
            "gpg", "--no-options", "--homedir", str(home), "--batch", "--no-tty",
            "--no-autostart", "--disable-dirmngr", "--no-auto-key-locate",
            "--no-auto-key-import", "--no-auto-key-retrieve", "--no-default-keyring",
            "--keyring", str(keys), "--status-fd", "1", "--verify", str(sig), "-"
        ], input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20)
        if result.returncode:
            raise ValueError("GnuPG could not verify the detached signature with the supplied keyring")
        check_status(result.stdout, fingerprint)
    return match[2].decode()


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--record", type=Path, required=True, help="two-line edition.txt")
    parser.add_argument("--signature", type=Path, required=True, help="detached OpenPGP signature")
    parser.add_argument("--keyring", type=Path, required=True, help="trusted binary public key export")
    parser.add_argument("--fingerprint", required=True, help="independently pinned primary fingerprint")
    parser.add_argument("--commit", required=True, help="independently selected full revision")
    parser.add_argument("--to", type=Path, help="restore into this new directory after verification")
    args = parser.parse_args()
    try:
        digest = authenticate(args.record, args.signature, args.keyring, args.fingerprint, args.commit)
        recovery.recover(args.archive, digest, args.to)
        print(f"Signed record for {args.commit}, primary key {args.fingerprint.upper()}")
    except (OSError, ValueError, tarfile.TarError, subprocess.TimeoutExpired) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
