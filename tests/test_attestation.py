"""Synthetic parser inputs only. No Lean execution, real submissions or reviewer identities."""
from hashlib import sha256
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import attestation as a

ROOT = Path(__file__).resolve().parents[1]


def encode(obj):
    return (json.dumps(obj) + "\n").encode()


def hash_bytes(raw):
    return sha256(raw).hexdigest()


class AttestationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.files = {
            "lean-toolchain": b"leanprover/lean4:v4.19.0\n",
            "Target.lean": b"import Mathlib\ndef TestTarget : Prop := True\n",
            "Proof.lean": b"theorem testProof : True := True.intro\n",
            "Check.lean": b"theorem testChecked : TestTarget := testProof\n#print axioms testChecked\n",
            "transcript.txt": b"'testChecked' does not depend on any axioms\n",
        }
        deps = [dict(name="mathlib", revision="a" * 40), dict(name="other", revision="b" * 40)]
        self.lock = dict(version="1.2.0", packages=[
            dict(name="mathlib", type="git", rev=deps[0]["revision"],
                 url="https://github.com/leanprover-community/mathlib4"),
            dict(name="other", type="git", rev=deps[1]["revision"],
                 url="https://example.invalid/other", inherited=True, inputRev="main"),
        ])
        self.m = dict(schema=1, method="lean-mathlib", theorem="testChecked",
                      toolchain="leanprover/lean4:v4.19.0", revision="c" * 40,
                      command="lake env lean Replay.lean", dependencies=deps, allowed_axioms=[],
                      assumptions=[], placeholders=[], trust=["Synthetic parser fixture only"])
        self.c = dict(problem="test-only", source="https://example.invalid/problem",
                      report="https://example.invalid/fixture", independently_prepared=True,
                      target="TestTarget", proof="testProof",
                      analysis="Synthetic data for structural validation only. No real claim or review.")
        self.e = dict(schema=1, theorem=self.m["theorem"], toolchain=self.m["toolchain"],
                      revision=self.m["revision"], exit_code=0, placeholders=[],
                      correspondence=self.c, axioms=[])
        self.write()

    def write(self):
        # Rehash mutations so a structural rejection cannot be masked by a stale digest.
        files = self.files
        files["lake-manifest.json"] = encode(self.lock)
        for field, name in (("statement", "Target.lean"), ("artifact", "Proof.lean"),
                            ("check", "Check.lean"), ("lockfile", "lake-manifest.json")):
            self.m[field + "_sha256"] = hash_bytes(files[name])
        for field in ("statement_sha256", "artifact_sha256"):
            self.c[field] = self.m[field]
        files["manifest.json"] = encode(self.m)
        self.e["manifest_sha256"] = hash_bytes(files["manifest.json"])
        self.e["transcript_sha256"] = hash_bytes(files["transcript.txt"])
        self.e["replay_sha256"] = hash_bytes(b"\n".join(
            files[name] for name in ("Target.lean", "Proof.lean", "Check.lean")))
        files["evidence.json"] = encode(self.e)
        for name, raw in files.items():
            (self.path / name).write_bytes(raw)

    def reject_changes(self, obj, **changes):
        for field, value in changes.items():
            previous = obj.copy()
            obj[field] = value
            self.write()
            with self.subTest(field=field), self.assertRaises(ValueError):
                a.check(self.path)
            obj.clear()
            obj.update(previous)

    def test_data_only_and_submission_pins(self):
        with patch("subprocess.Popen", side_effect=AssertionError), \
                patch("socket.socket", side_effect=AssertionError):
            result = a.check(self.path)
            self.assertEqual(result["result"], "structure-only")
            for key in ("verified", "executed", "submission_hashes_compared"):
                self.assertIs(result[key], False)
            pins = dict(statement_sha256=self.m["statement_sha256"],
                        artifact_sha256=self.m["artifact_sha256"])
            self.assertTrue(a.check(self.path, **pins)["submission_hashes_compared"])
            for wrong in (dict(statement_sha256=pins["statement_sha256"]),
                          dict(pins, artifact_sha256="1" * 64)):
                with self.assertRaises(ValueError):
                    a.check(self.path, **wrong)

    def test_manifest_and_evidence(self):
        self.reject_changes(self.m, schema=True, method="lean-core", toolchain="stable",
                            revision="master", dependencies=self.m["dependencies"][:1],
                            allowed_axioms=["propext"], command="run anything", placeholders=["sorry"],
                            assumptions=["new hypothesis"], trust=[], verified=True)
        self.reject_changes(self.e, schema=True, revision="d" * 40, toolchain="leanprover/lean4:v4.20.0",
                            theorem="other", exit_code=False, placeholders=["admit"], verified=True)
        self.reject_changes(self.c, problem="", source="file:///tmp", report="https://user@host/a",
                            analysis="TBD", independently_prepared=1, target="Wrong", proof="TestTarget")
        self.e.pop("correspondence")
        self.write()
        with self.assertRaises(ValueError):
            a.check(self.path)

    def test_lock_coverage(self):
        pkgs = self.lock["packages"]
        self.reject_changes(self.lock, version="current", packages=pkgs + [pkgs[1]])
        self.reject_changes(pkgs[1], type="path", rev="main", url="file:///etc", name="unlisted")
        self.reject_changes(pkgs[0], url="https://example.invalid/mathlib4")
        self.lock["packages"] = pkgs[1:]
        self.m["dependencies"] = self.m["dependencies"][1:]
        self.write()
        with self.assertRaisesRegex(ValueError, "missing Mathlib"):
            a.check(self.path)

    def test_axiom_requires_three_way_agreement(self):
        item = dict(name="propext", reason="Synthetic test of local policy", report=self.c["report"])
        self.e["axioms"] = [item]
        self.m["allowed_axioms"] = ["propext"]
        self.files["transcript.txt"] = b"'testChecked' depends on axioms: [propext]\n"
        self.write()
        with self.assertRaises(ValueError):
            a.check(self.path)
        self.assertFalse(a.check(self.path, ["propext"])["verified"])
        item["reason"] = ""
        self.write()
        with self.assertRaises(ValueError):
            a.check(self.path, ["propext"])
        item.update(name="sorryAx", reason="Synthetic test of unapproved axiom")
        self.m["allowed_axioms"] = ["sorryAx"]
        self.files["transcript.txt"] = b"'testChecked' depends on axioms: [sorryAx]\n"
        self.write()
        with self.assertRaises(ValueError):
            a.check(self.path, ["sorryAx"])

    def test_rehashed_source_and_transcript(self):
        for token in (b"sorry", b"admit", b"sorryAx", b"native_decide", b"axiom"):
            with self.subTest(token=token):
                self.reject_changes(self.files, **{"Proof.lean": b"theorem testProof : True := " + token})
        self.reject_changes(self.files, **{
            "Target.lean": b"def TestTarget : Prop :=\n",
            "Proof.lean": b"theorem testProof : True := by\n",
            "Check.lean": self.files["Check.lean"].replace(b"TestTarget", b"True"),
            "transcript.txt": b"warning: declaration uses sorry\n" + self.files["transcript.txt"],
            "lean-toolchain": b"leanprover/lean4:stable\n",
        })

    def test_missing_or_changed_bytes(self):
        for name in a.FILES:
            path = self.path / name
            path.unlink()
            with self.subTest(missing=name), self.assertRaises(OSError):
                a.check(self.path)
            path.write_bytes(self.files[name] + b"x")
            with self.subTest(changed=name), self.assertRaises(ValueError):
                a.check(self.path)
            path.write_bytes(self.files[name])
        for key in ("replay_sha256", "manifest_sha256", "transcript_sha256"):
            (self.path / "evidence.json").write_bytes(encode(dict(self.e, **{key: "0" * 64})))
            with self.subTest(key=key), self.assertRaises(ValueError):
                a.check(self.path)

    def test_json_and_file_boundaries(self):
        for data in (b'{"a":{"b":1,"b":1}}', b'{"a":NaN}', b'{"a":0.0}', b'\xff'):
            with self.assertRaises(ValueError):
                a.parse(data)
        with patch.object(a, "LIMIT", 10), self.assertRaises(ValueError):
            a.check(self.path)
        path = self.path / "transcript.txt"
        path.unlink()
        path.symlink_to(self.path / "Target.lean")
        with self.assertRaises(OSError):
            a.check(self.path)
        path.unlink()
        os.mkfifo(path)
        with self.assertRaises(ValueError):
            a.check(self.path)

    def test_optional_schemas(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest("optional jsonschema package unavailable")
        for name, obj in (("evidence", self.e), ("manifest", self.m)):
            schema = json.loads((ROOT / f"formal/{name}.schema.json").read_bytes())
            jsonschema.Draft202012Validator.check_schema(schema)
            validator = jsonschema.Draft202012Validator(schema)
            validator.validate(obj)
            self.assertFalse(validator.is_valid(dict(obj, placeholders=["sorry"])))
