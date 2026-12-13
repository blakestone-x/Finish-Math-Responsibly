"""Synthetic parser inputs only. No Lean execution, real submissions or reviewer identities."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

if __package__:
    from .test_review import accepted, follow, submit
else:
    from test_review import accepted, follow, submit
from tools import attestation as a, review

ROOT = Path(__file__).resolve().parents[1]


def encode(obj):
    return (json.dumps(obj) + "\n").encode()


def hash_bytes(raw):
    return sha256(raw).hexdigest()


class AttestationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "packet"
        self.path.mkdir()
        self.ledger = Path(tmp.name) / "events.jsonl"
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
        self.first = submit(problem=self.c["problem"], statement_sha256=self.m["statement_sha256"],
                            artifact_sha256=self.m["artifact_sha256"])

    def ledger_args(self, first, *events):
        self.ledger.write_bytes(b"".join((review.encode(e) + "\n").encode() for e in (first, *events)))
        return dict(ledger=self.ledger, claim=first["id"], round_number=1,
                    submission=review.digest(first))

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
            self.assertNotIn("binding", result)
            for key in ("verified", "executed", "submission_hashes_compared"):
                self.assertIs(result[key], False)
            pins = dict(statement_sha256=self.m["statement_sha256"],
                        artifact_sha256=self.m["artifact_sha256"])
            pinned = a.check(self.path, **pins)
            self.assertTrue(pinned["submission_hashes_compared"])
            self.assertNotIn("binding", pinned)
            for wrong in (dict(statement_sha256=pins["statement_sha256"]),
                          dict(pins, artifact_sha256="1" * 64)):
                with self.assertRaises(ValueError):
                    a.check(self.path, **wrong)

    def test_offline_binding_reports_the_exact_snapshot_without_approving(self):
        first = self.first
        args = self.ledger_args(first, submit(2, problem="other"))
        before = self.ledger.read_bytes()
        with patch("subprocess.Popen", side_effect=AssertionError), \
                patch("socket.socket", side_effect=AssertionError), \
                patch.object(review, "github_json", side_effect=AssertionError):
            result = a.check(self.path, **args)
        self.assertEqual(before, self.ledger.read_bytes())
        self.assertEqual(result["result"], "structure-only")
        self.assertIs(result["submission_hashes_compared"], True)
        self.assertIs(result["verified"], False)
        self.assertIs(result["executed"], False)
        self.assertEqual(result["binding"], dict(
            id=first["id"], problem=first["problem"], round=1, submission=review.digest(first),
            ledger_sha256=hash_bytes(before), status="submitted", receipts_authenticated=False))

    def test_binding_requires_complete_unambiguous_selectors(self):
        args = self.ledger_args(self.first)
        for name in args:
            with self.subTest(missing=name), self.assertRaises(ValueError):
                a.check(self.path, **{k: v for k, v in args.items() if k != name})
        pins = {key: self.m[key] for key in ("statement_sha256", "artifact_sha256")}
        for changes in (pins, dict(statement_sha256=pins["statement_sha256"]),
                        dict(claim="FMR-2"), dict(claim="FMR-01"), dict(submission="0" * 64),
                        dict(round_number=0), dict(round_number=True), dict(round_number=1.0)):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                a.check(self.path, **dict(args, **changes))

    def test_binding_checks_both_files_problem_and_original_payload(self):
        first = self.first
        # Use a fresh, correct submission digest for each mismatched claim.
        for changes in (dict(statement_sha256=first["artifact_sha256"]),
                        dict(artifact_sha256=first["statement_sha256"]),
                        dict(problem=first["problem"] + ".variant")):
            args = self.ledger_args(dict(first, **changes))
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                a.check(self.path, **args)
        args = self.ledger_args(dict(first, credits="Different contributors"))
        with self.assertRaises(ValueError):
            a.check(self.path, **dict(args, submission=review.digest(first)))

    def test_no_crossing_two_accepted_claims_for_one_problem(self):
        # The packet matches a statement in one claim and an artifact in
        # another. Neither claim supports this particular pair of files.
        left = dict(self.first, artifact_sha256="d" * 64)
        right = submit(2, problem=left["problem"], statement_sha256="e" * 64,
                       artifact_sha256=self.first["artifact_sha256"])
        events = accepted(left) + accepted(right)
        self.assertEqual(review.replay(events)["verified"], [left["problem"]])
        args = self.ledger_args(*events)
        for record in (left, right):
            args.update(claim=record["id"], submission=review.digest(record))
            with self.subTest(claim=record["id"]), self.assertRaises(ValueError):
                a.check(self.path, **args)

    def test_binding_replays_challenges_and_reopening(self):
        first = self.first
        events = accepted(first)
        events.append(follow(first, "challenge", 3, "Reader"))
        events.append(follow(first, "reopen", 4, "Author"))
        for size, status in ((2, "in_review"), (3, "verified"), (4, "challenged")):
            result = a.check(self.path, **self.ledger_args(*events[:size]))
            self.assertEqual(result["binding"]["status"], status)
            self.assertIs(result["verified"], False)
        args = self.ledger_args(*events)
        with self.assertRaises(ValueError):
            a.check(self.path, **args)
        binding = a.check(self.path, **dict(args, round_number=2))["binding"]
        self.assertEqual((binding["round"], binding["status"], binding["submission"]),
                         (2, "submitted", review.digest(first)))

    def test_binding_preserves_competing_and_closed_claims(self):
        first = self.first
        other = submit(2, kind="disproof", problem=first["problem"],
                       statement_sha256=first["statement_sha256"])
        known = accepted(first)
        known[1]["novelty"] = "known"
        for status, events in (
                ("reviewed", known),
                ("withdrawn", [first, follow(first, "withdraw", 1, "Author")]),
                ("retracted", accepted(first) + [follow(first, "retract", 3, "A")]),
                ("contested", accepted(other) + accepted(first))):
            with self.subTest(status=status):
                args = self.ledger_args(*events)
                args.update(claim=first["id"], submission=review.digest(first))
                result = a.check(self.path, **args)
                self.assertEqual(result["binding"]["status"], status)
                self.assertIs(result["verified"], False)

    def test_binding_rejects_invalid_tail_even_on_another_issue(self):
        args = self.ledger_args(self.first)
        raw = self.ledger.read_bytes()
        # A valid submission alone, but it contradicts the first author's account ID.
        other = submit(2, actor_id=999)
        duplicate = raw.replace(b'"round":1', b'"round":1,"round":1')
        for data in (b"", raw.rstrip(), raw + encode(other), duplicate):
            self.ledger.write_bytes(data)
            with self.subTest(size=len(data)), self.assertRaises(ValueError):
                a.check(self.path, **args)

    def test_binding_ledger_file_boundaries(self):
        args = self.ledger_args(self.first)
        raw = self.ledger.read_bytes()
        # Leading JSON whitespace preserves the event and isolates the file size limit.
        padded = raw.rjust(4 * 1024 * 1024)
        self.ledger.write_bytes(padded)
        self.assertEqual(a.check(self.path, **args)["binding"]["ledger_sha256"], hash_bytes(padded))
        self.ledger.write_bytes(b" " + padded)
        with self.assertRaises(ValueError):
            a.check(self.path, **args)
        self.ledger.write_bytes(raw)
        alias = self.ledger.with_suffix(".alias")
        alias.symlink_to(self.ledger)
        with self.assertRaises((OSError, ValueError)):
            a.check(self.path, **dict(args, ledger=alias))
        self.ledger.unlink()
        os.mkfifo(self.ledger)
        with self.assertRaises((OSError, ValueError)):
            a.check(self.path, **args)

    def test_isolated_binding_cli(self):
        args = self.ledger_args(self.first)
        (self.path / "review.py").write_text("raise AssertionError('untrusted import')\n")
        command = [sys.executable, "-I", a.__file__, "--check", str(self.path),
                   "--ledger", str(self.ledger), "--claim", args["claim"], "--round", "1",
                   "--submission", args["submission"]]
        result = subprocess.run(command, cwd=self.path, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), a.check(self.path, **args))
        rejected = subprocess.run(command[:-2], cwd=self.path, capture_output=True, text=True)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertEqual(rejected.stdout, "")
        self.assertNotIn("Traceback", rejected.stderr)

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
