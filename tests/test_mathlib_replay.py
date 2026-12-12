"""Offline harness tests only. No Lean invocation, network, or published receipts."""
from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from tools import mathlib_replay as replay


AXIOMS = ["propext", "Classical.choice", "Quot.sound"]
REPORT = "'primeChecked' depends on axioms: [" + ", ".join(AXIOMS) + "]\n"
CLEAN = "'primeChecked' does not depend on any axioms\n"
MARKER = "FMR_MATHLIB_RECEIPT "


class TranscriptTests(unittest.TestCase):
    def test_only_the_expected_theorem_and_axioms(self):
        self.assertEqual(replay.parse(CLEAN), [])
        self.assertEqual(replay.parse(REPORT), AXIOMS)
        for axiom in AXIOMS:
            self.assertEqual(replay.parse(f"'primeChecked' depends on axioms: [{axiom}]\n"), [axiom])

    def test_unexpected_output_never_passes(self):
        for bad in ("", REPORT.rstrip(), REPORT + REPORT, REPORT + "\n",
                    "warning: declaration uses 'sorry'\n" + CLEAN,
                    REPORT.replace("primeChecked", "primeProof"),
                    REPORT.replace("propext", "propext, propext"),
                    REPORT.replace("Quot.sound", "sorryAx"),
                    REPORT.replace("Quot.sound", "Unapproved"),
                    REPORT.replace(", ", ","), CLEAN + "extra diagnostic\n"):
            with self.subTest(log=bad), self.assertRaises(ValueError):
                replay.parse(bad)


class ReplayTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.work = self.root / "mathlib"
        self.local = self.root / "example"
        shutil.copytree(replay.SOURCE, self.local)
        self.enterContext(patch.object(replay, "SOURCE", self.local))
        self.revision = "d" * 40
        self.dep = self.work / ".lake/packages/Fixture"
        self.dep.mkdir(parents=True)
        packages = [{"name": "Fixture", "type": "git", "rev": self.revision}]
        synthetic = {"lakefile.lean": b"-- fixture\n", replay.LIB: b"-- fixture theorem\n",
                     "lake-manifest.json": json.dumps({"packages": packages}).encode()}
        self.assertEqual(set(synthetic), set(replay.TREE))
        for relative, data in synthetic.items():
            path = self.work / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        pins = {key: sha256(data).hexdigest() for key, data in synthetic.items()}
        self.enterContext(patch.object(replay, "TREE", pins))
        (self.work / "lean-toolchain").write_bytes(b"leanprover/lean4:v4.19.0\n")
        self.module = self.work / ".lake/build/lib/lean" / Path(replay.LIB).with_suffix(".olean")
        self.module.parent.mkdir(parents=True)
        self.module.write_bytes(b"stale fixture")
        self.commands = []
        self.report = REPORT
        self.compiler, self.commit = replay.LEAN, replay.COMMIT
        self.fail_at = None
        self.module_mode = "normal"
        self.log = StringIO()
        self.enterContext(redirect_stdout(self.log))
        self.enterContext(patch.object(subprocess, "run", side_effect=self.mock_command))

    def mock_command(self, cmd, **kwargs):
        cwd = Path(kwargs["cwd"])
        cmd = tuple(cmd)
        self.commands.append(cmd)
        self.assertIn(cwd, (self.work, self.dep))
        self.assertGreater(kwargs["timeout"], 0)
        self.assertEqual(kwargs["stderr"], subprocess.STDOUT)
        if not cwd.is_dir():
            raise FileNotFoundError(cwd)
        if cmd == ("lean", "--githash"):
            output = self.compiler + "\n"
        elif cmd == ("git", "rev-parse", "HEAD"):
            output = (self.commit if cwd == self.work else self.revision) + "\n"
        elif cmd == ("lake", "env", "lean", "-o", str(self.module), replay.LIB):
            self.assertFalse(self.module.exists(), "cached module must be removed")
            if self.module_mode == "normal":
                self.module.write_bytes(b"fresh synthetic module")
            elif self.module_mode == "empty":
                self.module.touch()
            elif self.module_mode == "symlink":
                self.module.symlink_to(self.work / replay.LIB)
            else:
                self.assertEqual(self.module_mode, "missing")
            output = ""
        elif cmd == ("lake", "env", "lean", "Replay.lean"):
            self.assertEqual(self.module.read_bytes(), b"fresh synthetic module")
            output = self.report
        else:
            self.fail(f"unexpected command {cmd!r}")
        return subprocess.CompletedProcess(cmd, int(cmd[-1] == self.fail_at), output)

    def rejected(self, exceptions=ValueError):
        with self.assertRaises(exceptions):
            replay.replay(self.work)
        self.assertNotIn(MARKER, self.log.getvalue())

    def test_separate_pins_and_exact_combined_source(self):
        names = ["Target.lean", "Proof.lean", "Check.lean"]
        self.assertEqual(list(replay.FILES), names)
        source = b"\n".join((self.local / name).read_bytes() for name in names)
        replay.replay(self.work)
        self.assertEqual((self.work / "Replay.lean").read_bytes(), source)
        lines = [line for line in self.log.getvalue().splitlines() if line.startswith(MARKER)]
        self.assertEqual(len(lines), 1)
        receipt = json.loads(lines[0][len(MARKER):])
        self.assertEqual(receipt["inputs"], replay.FILES)
        self.assertEqual(receipt["library"], replay.TREE)
        self.assertEqual(receipt["dependencies"], {"Fixture": self.revision})
        self.assertEqual(receipt["replay_sha256"], sha256(source).hexdigest())
        self.assertEqual(receipt["axioms"], AXIOMS)
        self.assertEqual(receipt["log"], REPORT)

    def test_each_split_input_rejects_edits_omissions_and_symlinks(self):
        for name in replay.FILES:
            with self.subTest(name=name):
                path = self.local / name
                original = path.read_bytes()
                path.write_bytes(original + b"\n-- changed\n")
                self.rejected()
                path.unlink()
                self.rejected()
                copy = self.root / name
                copy.write_bytes(original)
                path.symlink_to(copy)
                self.rejected()
                path.unlink()
                path.write_bytes(original)
        self.assertFalse((self.work / "Replay.lean").exists())

    def test_reject_changed_library_and_toolchain(self):
        for name in [*replay.TREE, "lean-toolchain"]:
            with self.subTest(name=name):
                path = self.work / name
                original = path.read_bytes()
                path.write_bytes(original + b"changed")
                self.rejected()
                path.write_bytes(original)
        self.assertFalse(any(cmd[0] == "lake" for cmd in self.commands))

    def test_reject_wrong_revisions_and_missing_dependency(self):
        for attr in ("compiler", "commit", "revision"):
            with self.subTest(attr=attr), patch.object(self, attr, "0" * 40):
                self.rejected()
        self.dep.rmdir()
        self.rejected((ValueError, FileNotFoundError))
        self.assertFalse(any(cmd[0] == "lake" for cmd in self.commands))

    def test_failed_recompilation_stops_before_example(self):
        self.fail_at = replay.LIB
        self.rejected()
        self.assertFalse((self.work / "Replay.lean").exists())

    def test_successful_exit_still_requires_a_new_regular_module(self):
        for mode in ("missing", "empty", "symlink"):
            with self.subTest(mode=mode), patch.object(self, "module_mode", mode):
                self.rejected()
                self.assertFalse((self.work / "Replay.lean").exists())

    def test_nonzero_exit_overrides_valid_transcript(self):
        self.fail_at = "Replay.lean"
        self.rejected()

    def test_unapproved_axiom_blocks_receipt(self):
        self.report = REPORT.replace("Classical.choice", "sorryAx")
        self.rejected()

    def test_existing_source_is_never_overwritten(self):
        file = self.work / "Replay.lean"
        file.write_bytes(b"preexisting")
        self.rejected((ValueError, FileExistsError))
        self.assertEqual(file.read_bytes(), b"preexisting")
