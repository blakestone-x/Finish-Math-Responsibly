"""Offline drills with disposable OpenPGP keys and a synthetic edition."""
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import unittest


CLI = Path(__file__).resolve().parents[1] / "tools/signed_recovery.py"
COMMIT = "abcd" * 10


def member(name, body=b""):
    entry = tarfile.TarInfo(name)
    entry.size = len(body)
    return entry.tobuf(format=tarfile.USTAR_FORMAT) + body + bytes(-len(body) % 512)


@unittest.skipUnless(shutil.which("gpg"), "GnuPG required for offline signing")
class SignedRecoveryTests(unittest.TestCase):
    @classmethod
    def gpg(cls, *args):
        result = subprocess.run(["gpg", "--no-options", "--batch", "--no-auto-key-retrieve",
                                 "--pinentry-mode", "loopback", "--passphrase", "", *args],
                                env=cls.env, cwd=cls.home, capture_output=True, timeout=30)
        if result.returncode:
            if "--quick-generate-key" in args and b"can't connect to the gpg-agent" in result.stderr:
                raise unittest.SkipTest("GnuPG signing agent unavailable")
            raise AssertionError(result.stderr)
        return result.stdout

    @classmethod
    def setUpClass(cls):
        temp = TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.home = Path(temp.name)
        cls.env = dict(HOME=temp.name, GNUPGHOME=temp.name, PATH=os.environ["PATH"], LC_ALL="C")
        if shutil.which("gpgconf"):
            cls.addClassCleanup(subprocess.run, ["gpgconf", "--kill", "gpg-agent"], env=cls.env,
                                cwd=cls.home, capture_output=True, timeout=10)

        def generate(*args):
            status = cls.gpg("--status-fd=1", *args, "0").decode()
            return next(line.split()[3] for line in status.splitlines()
                        if line.startswith("[GNUPG:] KEY_CREATED "))

        cls.primary = generate("--quick-generate-key", "Custodian <a@example.invalid>", "ed25519", "cert")
        cls.subkey = generate("--quick-add-key", cls.primary, "ed25519", "sign")
        cls.other = generate("--quick-generate-key", "Other <b@example.invalid>", "ed25519", "sign")

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.target = self.root / "restored"
        self.archive = self.root / "edition.tar"
        self.record = self.root / "edition.txt"
        self.signature = self.root / "edition.txt.asc"
        self.keyring = self.root / "custodian.gpg"
        self.keyring.write_bytes(self.gpg("--export", self.primary))
        data = member("dist/manifest.json", b"{}\n") + member("ledger/events.jsonl") + bytes(1024)
        self.archive.write_bytes(data)
        self.pair = f"{COMMIT}\n{sha256(data).hexdigest()}\n".encode("ascii")
        self.sign(self.pair)

    def sign(self, record):
        self.record.write_bytes(record)
        self.signature.write_bytes(self.gpg("--local-user", self.primary, "--armor",
                                            "--output", "-", "--detach-sign", self.record))

    def cli(self, *, fingerprint=None, commit=COMMIT, restore=True, ok=False):
        args = [sys.executable, "-I", CLI, self.archive, "--record", self.record,
                "--signature", self.signature, "--keyring", self.keyring,
                "--fingerprint", fingerprint or self.primary, "--commit", commit]
        if restore:
            args.extend(["--to", self.target])
        result = subprocess.run(args, cwd=self.root, env=self.env, capture_output=True, timeout=20)
        self.assertEqual(result.returncode == 0, ok, result.stderr[:800])
        if not ok or not restore:
            self.assertFalse(self.target.exists())

    def test_verify_then_restore_with_primary_pin_and_signing_subkey(self):
        before = set(self.root.iterdir())
        self.cli(restore=False, ok=True)
        self.assertEqual(set(self.root.iterdir()), before)
        self.cli(fingerprint=self.primary.lower(), ok=True)
        self.assertEqual((self.target / "dist/manifest.json").read_bytes(), b"{}\n")
        self.assertEqual((self.target / "ledger/events.jsonl").read_bytes(), b"")

    def test_requires_expected_primary_and_explicit_keyring(self):
        self.keyring.write_bytes(self.gpg("--export", self.primary, self.other))
        for pin in (self.other, self.subkey, self.primary[-16:]):
            with self.subTest(pin=pin):
                self.cli(fingerprint=pin)
        # The default GPG home knows the real signer. The supplied keyring does not.
        self.keyring.write_bytes(self.gpg("--export", self.other))
        self.cli()

    def test_wrong_revision_and_tampered_record(self):
        other = "f" * 40
        self.cli(commit=other)
        # The requested revision and digest now match, but the signature is stale.
        self.record.write_bytes(other.encode() + self.pair[40:])
        self.cli(commit=other)

    def test_archive_must_match_and_be_canonical_even_if_signed(self):
        self.archive.write_bytes(self.archive.read_bytes().replace(b"{}", b"[]"))
        self.cli()
        data = member("dist/manifest.json") + bytes(1024)
        self.archive.write_bytes(data)
        self.sign(f"{COMMIT}\n{sha256(data).hexdigest()}\n".encode())
        self.cli()

    def test_rejects_noncanonical_records_even_with_valid_signatures(self):
        for data in (self.pair.rstrip(), self.pair + b"\n", self.pair.replace(b"\n", b"\r\n"),
                     self.pair[:40].upper() + self.pair[40:], self.pair[:41] + self.pair[41:].upper()):
            with self.subTest(record=data):
                self.sign(data)
                self.cli()
