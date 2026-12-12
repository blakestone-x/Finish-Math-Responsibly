"""Offline harness tests. Mocked compiler output never proves the theorem."""
import contextlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from tools import euler_lean as e


class EulerLeanTests(unittest.TestCase):
    def test_default_checks_sources_only(self):
        with patch("sys.argv", ["euler_lean.py"]), patch.object(subprocess, "run") as run, \
                contextlib.redirect_stdout(io.StringIO()) as out:
            e.main()
            run.assert_not_called()
            self.assertIn("Lean was not run", out.getvalue())

    def test_changed_inputs_never_execute(self):
        with tempfile.TemporaryDirectory() as work, patch.object(subprocess, "run") as run:
            dummy = Path(work) / "demo"
            shutil.copytree(e.DEMO, dummy)
            with patch.object(e, "DEMO", dummy):
                for name in e.PINS:
                    path = dummy / (name + ".lean")
                    original = path.read_bytes()
                    path.write_bytes(original + b"\n")
                    with self.subTest(name=name), self.assertRaises(ValueError):
                        e.replay()
                    path.write_bytes(original)
            run.assert_not_called()

    def simulate(self, change=None, status=0):
        outputs = {"--short-version": "4.19.0\n", "--githash": e.REVISION + "\n",
                   "Euler.lean": "'eulerChecked' does not depend on any axioms\n"}
        outputs.update(change or {})

        def compiler(args, **kwargs):
            self.assertEqual(args[0], "lean")
            if args[1] == "Euler.lean":
                self.assertEqual((Path(kwargs["cwd"]) / args[1]).read_bytes(), e.source())
            return subprocess.CompletedProcess(args, status if args[1] == "Euler.lean" else 0,
                                               outputs[args[1]])

        with patch.object(subprocess, "run", compiler), contextlib.redirect_stdout(io.StringIO()):
            return e.replay()

    def test_witness_agrees_with_bounded_search(self):
        witness = json.loads((e.DEMO.parents[1] / "dist/certificate.json").read_bytes())["witness"]
        xs = witness["bases"]
        self.assertTrue(1 < len(xs) < 5 and all(x > 0 for x in xs))
        self.assertEqual(sum(x**5 for x in xs), witness["target"]**5)
        self.assertIn(f'claim {xs} {witness["target"]}', e.source().decode())
        self.assertEqual(self.simulate()["theorem"], "eulerChecked")

    def test_diagnostics_or_unexpected_build_fail(self):
        for change in ({"--short-version": "4.20.0\n"}, {"--githash": "0"*40 + "\n"},
                       {"Euler.lean": ""}, {"Euler.lean": "warning\n" + e.EXPECTED},
                       {"Euler.lean": "'eulerChecked' depends on axioms: [sorryAx]\n"}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.simulate(change)
        with self.assertRaises(ValueError):
            self.simulate(status=1)
