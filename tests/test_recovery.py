"""Black-box recovery drills using only temporary Git repositories and archives."""
from hashlib import sha256
import os
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import unittest


CLI = Path(__file__).resolve().parents[1] / "tools/recovery.py"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.repo = self.root / "source"
        self.repo.mkdir()
        self.archive = self.root / "first.tar"
        self.target = self.root / "restored"
        self.env = dict(HOME=temp.name, PATH=os.environ["PATH"], GIT_CONFIG_NOSYSTEM="1",
                        GIT_CONFIG_GLOBAL=os.devnull, GIT_ALLOW_PROTOCOL="", GIT_TERMINAL_PROMPT="0")
        self.git("init", "-q", "--initial-branch=main", "--object-format=sha1")
        self.files = {
            "dist/manifest.json": b'{"schema":2}\n',
            "ledger/events.jsonl": b"",
            "dist/catalog.json.gz": b"\x1f\x8b\x00\xff\x81",
            "docs/notes.md": b"commit $Format:%H$\r\n",
            ".gitattributes": b"docs/notes.md export-subst\ndist/catalog.json.gz export-ignore\n",
            "tools/audit.py": b'from pathlib import Path\n(Path.home() / "executed").touch()\n',
        }
        for name, data in self.files.items():
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        (self.repo / "tools/audit.py").chmod(0o755)
        self.commit()

    def git(self, *args):
        subprocess.run(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                        "-c", "commit.gpgSign=false", "-c", "core.autocrlf=false",
                        "-c", "core.hooksPath=" + os.devnull, *args],
                       cwd=self.repo, env=self.env, check=True, capture_output=True)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "Synthetic edition")

    def cli(self, command, *args, ok=True):
        # Verification and recovery must work without Git or the source checkout.
        self.assertTrue(CLI.is_file(), CLI)
        pack = command == "pack"
        result = subprocess.run([sys.executable, "-I", str(CLI), command, *map(str, args)],
                                cwd=self.repo if pack else self.root,
                                env=self.env if pack else dict(self.env, PATH=""),
                                capture_output=True, timeout=20)
        self.assertEqual(result.returncode == 0, ok, result.stderr[:800])
        self.assertFalse((self.root / "executed").exists(), "Archive contents must stay inert")
        return result

    def restored_files(self):
        return {p.relative_to(self.target).as_posix(): p.read_bytes()
                for p in self.target.rglob("*") if p.is_file()}

    def test_committed_bytes_only_and_offline_restore(self):
        packed = self.cli("pack", self.archive)
        pin = digest(self.archive)
        self.assertIn(pin.encode(), packed.stdout)
        (self.repo / "docs/notes.md").write_bytes(b"uncommitted change")
        self.git("add", "docs/notes.md")
        (self.repo / "dist/catalog.json.gz").unlink()
        (self.repo / "private.txt").write_bytes(b"untracked draft")
        repeat = self.root / "another.tar"
        self.cli("pack", repeat)
        self.assertEqual(digest(repeat), pin)
        self.assertEqual((self.repo / "docs/notes.md").read_bytes(), b"uncommitted change")
        with tarfile.open(repeat, "r:") as tar:
            self.assertCountEqual(tar.getnames(), self.files)
            for member in tar:
                self.assertTrue(member.isfile())
                self.assertEqual(member.mode, 0o755 if member.name == "tools/audit.py" else 0o644)
                self.assertEqual(tar.extractfile(member).read(), self.files[member.name])
        self.repo.rename(self.root / "disconnected")
        self.cli("verify", repeat, "--sha256", pin)
        self.cli("restore", repeat, "--sha256", pin, "--to", self.target)
        self.assertEqual(self.restored_files(), self.files)
        for name in self.files:
            self.assertEqual((self.target / name).stat().st_mode & 0o7777,
                             0o755 if name == "tools/audit.py" else 0o644)

    def test_new_edition_preserves_previous_archive_and_does_not_overwrite_destination(self):
        self.cli("pack", self.archive)
        first = digest(self.archive)
        (self.repo / "ledger/events.jsonl").write_bytes(b'{"fixture":true}\n')
        self.commit()
        self.cli("pack", self.archive, ok=False)
        self.assertEqual(digest(self.archive), first)
        second = self.root / "second.tar"
        self.cli("pack", second)
        self.assertNotEqual(digest(second), first)
        self.cli("verify", second, "--sha256", first, ok=False)
        self.cli("restore", self.archive, "--sha256", first, "--to", self.target)
        self.cli("restore", second, "--sha256", digest(second), "--to", self.target, ok=False)
        self.assertEqual(self.restored_files(), self.files)
        empty = self.root / "empty"
        empty.mkdir()
        self.cli("restore", second, "--sha256", digest(second), "--to", empty, ok=False)
        self.assertEqual(list(empty.iterdir()), [])
        alias = self.root / "alias"
        alias.symlink_to("missing", target_is_directory=True)
        self.cli("restore", second, "--sha256", digest(second), "--to", alias, ok=False)
        self.assertTrue(alias.is_symlink())
        self.assertFalse((self.root / "missing").exists())

    def test_refuses_missing_ledger_manifest_or_tracked_symlink(self):
        for name in ("ledger/events.jsonl", "dist/manifest.json"):
            with self.subTest(name=name):
                (self.repo / name).unlink()
                self.commit()
                self.cli("pack", self.archive, ok=False)
                self.assertFalse(self.archive.exists())
                (self.repo / name).write_bytes(self.files[name])
        (self.repo / "link").symlink_to("docs/notes.md")
        self.commit()
        self.cli("pack", self.archive, ok=False)
        self.assertFalse(self.archive.exists())

    def reject_archive(self, *pin, reason=None):
        before = set(self.root.iterdir())
        verify = self.cli("verify", self.archive, *pin, ok=False)
        restore = self.cli("restore", self.archive, "--to", self.target, *pin, ok=False)
        for result in (verify, restore):
            self.assertEqual(result.returncode, 2, result.stderr)
            if reason:
                self.assertIn(reason, result.stderr)
        self.assertFalse(self.target.exists())
        self.assertEqual(set(self.root.iterdir()), before)

    def test_requires_independent_pin_and_rejects_corruption_before_writing(self):
        self.cli("pack", self.archive)
        pin = digest(self.archive)
        original = self.archive.read_bytes()
        self.reject_archive()
        self.reject_archive("--sha256", "not-a-digest")
        self.reject_archive("--sha256", "0" * 64)
        changed = original.replace(b"commit $Format", b"tamper $Format", 1)
        self.assertNotEqual(changed, original)
        for data in (changed, original[:650], original + b"appended"):
            self.archive.write_bytes(data)
            self.reject_archive("--sha256", pin)

    def canonical_archive(self):
        self.cli("pack", self.archive)
        self.cli("verify", self.archive, "--sha256", digest(self.archive))
        return self.archive.read_bytes()

    def test_rejects_unsafe_members_even_with_matching_digest(self):
        original = self.canonical_archive()
        with tarfile.open(self.archive, "r:") as tar:
            members = tar.getmembers()
        invalid = b"Unsupported path"
        conflict = b"Duplicate or conflicting path"
        bad_header = b"noncanonical file header"
        cases = [
            ("../outside", invalid), ("/absolute", invalid), (".GiT/config", invalid),
            ("docs//alias", invalid), ("docs/CON.txt", invalid), ("docs/trailing.", invalid),
            ("docs/notes.md", conflict), ("docs/NOTES.md", conflict), ("Docs/other", conflict),
            ("docs", conflict), ("docs/notes.md/other", conflict),
            ("docs/alias", bad_header, tarfile.SYMTYPE), ("docs/hard", bad_header, tarfile.LNKTYPE),
        ]
        for name, reason, *kind in cases:
            with self.subTest(name=name):
                # Insert one zero-length entry in sorted order. Keep both end blocks intact.
                pos = next((m.offset for m in members if m.name > name), len(original) - 1024)
                extra = tarfile.TarInfo(name)
                if kind:
                    extra.type = kind[0]
                    extra.linkname = "docs/notes.md"
                block = extra.tobuf(format=tarfile.USTAR_FORMAT)
                self.archive.write_bytes(original[:pos] + block + original[pos:])
                self.reject_archive("--sha256", digest(self.archive), reason=reason)
                self.assertFalse((self.root / "outside").exists())

    def test_rejects_noncanonical_padding_trailer_and_mode_with_matching_digest(self):
        original = self.canonical_archive()
        with tarfile.open(self.archive, "r:") as tar:
            notes = tar.getmember("docs/notes.md")
        pad = notes.offset_data + notes.size
        self.assertNotEqual(pad % 512, 0)
        notes.mode = 0o4755
        changed = notes.tobuf(format=tarfile.USTAR_FORMAT)
        for data, reason in (
                (original[:pad] + b"x" + original[pad+1:], b"invalid padding"),
                (original[:-1] + b"x", b"Invalid edition trailer"),
                (original[:notes.offset] + changed + original[notes.offset_data:], b"Invalid file mode")):
            with self.subTest(reason=reason):
                self.archive.write_bytes(data)
                self.reject_archive("--sha256", digest(self.archive), reason=reason)
