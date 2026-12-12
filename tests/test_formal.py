"""Offline tests with synthetic outputs. These never run an external proof."""
import contextlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from tools import formal as f


class FormalTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.output = self.root / "receipt.json"
        self.spec, self.source = f.read_demo()
        self.revision = self.spec["revision"]
        self.log = "'fmrChecked' does not depend on any axioms\n"

    def test_saved_receipt(self):
        f.check(f.DEMO / "receipt.json")

    def test_input_pins(self):
        demo = self.root / "formal"
        shutil.copytree(f.DEMO, demo)
        with patch.object(f, "DEMO", demo), patch.object(f, "OUTPUT", self.output), \
                patch.object(subprocess, "run") as run:
            for name in ("manifest.json", "Target.lean", "Proof.lean", "Check.lean", "lean-toolchain"):
                file = demo / name
                original = file.read_bytes()
                file.write_bytes(original + b"\nsorry\n")
                with self.subTest(name=name), self.assertRaises(ValueError):
                    f.replay()
                file.write_bytes(original)
            run.assert_not_called()

    def test_check_is_data_only(self):
        fixture = f.receipt(self.spec, "4.19.0", self.revision, self.log)
        with patch.object(subprocess, "run") as run:
            self.output.write_text(json.dumps(fixture))
            f.check(self.output)
            for key in fixture:
                bad = dict(fixture, **{key: True if key == "schema" else "tampered"})
                self.output.write_text(json.dumps(bad))
                with self.subTest(key=key), self.assertRaises(ValueError):
                    f.check(self.output)
            self.output.write_text('{"schema":1,' + json.dumps(fixture)[1:])
            with self.assertRaises(ValueError):
                f.check(self.output)
            run.assert_not_called()

    def simulate(self, version="4.19.0", revision=None, log=None, status=0):
        def runner(args, **kwargs):
            self.assertEqual(args[0], "lean")
            output = {"--short-version": version, "--githash": revision or self.revision,
                      "Replay.lean": self.log if log is None else log}[args[1]]
            if args[1] == "Replay.lean":
                self.assertEqual((Path(kwargs["cwd"]) / args[1]).read_bytes(), self.source)
            return subprocess.CompletedProcess(args, status if args[1] == "Replay.lean" else 0, output)

        with patch.object(f, "OUTPUT", self.output), patch.object(subprocess, "run", runner), \
                contextlib.redirect_stdout(io.StringIO()):
            f.replay()

    def test_replay_fixture(self):
        self.simulate()
        f.check(self.output)

    def test_fail_closed(self):
        for case in (dict(version="4.19.1"), dict(revision="0" * 40), dict(status=1), dict(log=""),
                     dict(log="warning: sorry\n" + self.log),
                     dict(log="'fmrChecked' depends on axioms: [sorryAx]\n"),
                     dict(log="'fmrChecked' depends on axioms: [propext]\n")):
            self.output.write_text("stale receipt")
            with self.subTest(case=case), self.assertRaises(ValueError):
                self.simulate(**case)
            self.assertFalse(self.output.exists())

    def test_schema(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest("optional jsonschema package unavailable")
        schema = json.loads((f.DEMO / "manifest.schema.json").read_text())
        jsonschema.Draft202012Validator.check_schema(schema)
        validator = jsonschema.Draft202012Validator(schema)
        validator.validate(self.spec)
        validator.validate(dict(self.spec, method="other-assistant"))
        for change in (dict(method="lean-mathlib"), dict(method="certified-computation"),
                       dict(placeholders=["sorry"]), dict(revision="main")):
            self.assertFalse(validator.is_valid(dict(self.spec, **change)))
        validator.validate(dict(self.spec, method="lean-mathlib", lockfile_sha256="a" * 64,
                                dependencies=[dict(name="mathlib", revision="b" * 40)]))
        validator.validate(dict(self.spec, method="certified-computation", computation=dict(
            input_sha256="a" * 64, certificate_sha256="b" * 64, checker_sha256="c" * 64,
            soundness="test only", coverage="test only")))
