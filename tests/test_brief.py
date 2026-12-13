"""Offline tests for per-ID assignment exports and independent archive checks."""
import gzip
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from urllib.parse import parse_qs, urljoin, urlsplit

from tools import credit, api, brief, review

if __package__:
    from .test_credit import contested, decision
    from .test_research import event
    from .test_review import accepted, submit
else:
    from test_credit import contested, decision
    from test_research import event
    from test_review import accepted, submit

ID = "A.β+&?#"
OLD = "c" * 40


class BriefTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dist = Path(tmp.name)
        self.out = self.dist / "assignments.json"
        self.snapshot("a" * 40)

    def snapshot(self, revision):
        row = dict(id=ID, title="An example", authors=["Author"], fields=["Algebra"],
                   source="Source", url="https://example.org", metadataUrl="https://example.org/data",
                   formal="", proof=True, origin="data/catalog.json", sourceRevision=revision,
                   variant=False, parent="", archived=False, status="open", evidence=[], references=[],
                   conflicts=[])
        archive = dict(row, id="retired", parent=ID, variant=True, archived=True,
                       proof=None, status="unassessed", sourceRevision=OLD, conflicts=["check"])
        meta = dict(schema=2, revision=revision, synced="2026-01-01T00:00:00Z", total=2)
        catalog = dict(meta=meta, columns=list(row), rows=[list(r.values()) for r in (row, archive)])
        raw = gzip.compress(brief.encode(catalog), mtime=0)
        (self.dist / "catalog.json.gz").write_bytes(raw)
        request = event(1, problem=ID, kind="request")
        events = [request, event(2, problem=ID, kind="close", parent=request["url"])]
        proof = accepted(submit(actor_id=1, problem="retired"))
        disproof = accepted(submit(2, actor_id=1, problem="retired", kind="disproof", artifact_sha256="d" * 64))
        files = {"manifest.json": dict(**meta, sha256=sha256(raw).hexdigest()),
                 "credit.json": credit.rebuild([], set()),
                 "reviews.json": review.replay(proof + disproof),
                 "dossiers.json": {ID: dict(statement="An editorial summary", remaining="Check all cases")},
                 "research.json": dict(schema=1, events=events)}
        for name, data in files.items():
            (self.dist / name).write_bytes(brief.encode(data))

    def test_api_equivalence_and_encoded_intake(self):
        index, pin = brief.load(self.dist)
        single = brief.export(index, pin, ID)
        self.assertEqual(brief.export(index, pin)["assignments"], {ID: single})
        self.assertEqual(brief.check(single), 1)
        data = single["brief"]
        self.assertEqual(single["sha256"], sha256(brief.encode(data)).hexdigest())
        self.assertFalse(data["exclusive"])
        self.assertEqual(data["requests"], [])
        self.assertEqual(len(data["activity"]), 2)
        self.assertTrue(data["flags"]["sourceLinkShared"])
        self.assertEqual(data["sourceLinkCount"], 2)
        self.assertIn("/proofs/A.%CE%B2%2B%26%3F%23.lean", data["evidence"]["proofUrl"])
        original = index.detail(ID, "assignment")
        for key in ("statement", "remaining", "steps", "related", "requests", "activity"):
            self.assertEqual(data[key], original[key])
        for key, link in data["submit"].items():
            self.assertEqual(urljoin(data["githubOrigin"], link), original["submit"][key])
            self.assertEqual(parse_qs(urlsplit(link).query), {"template": [key + ".yml"], "problem": [ID]})

    def test_archived_id_retains_source_and_unknowns(self):
        index, pin = brief.load(self.dist)
        item = brief.export(index, pin, "retired")
        self.assertEqual(brief.check(item), 1)
        data = item["brief"]
        self.assertTrue(data["archived"])
        self.assertEqual(data["sourceRevision"], OLD)
        self.assertNotEqual(data["revision"], OLD)
        self.assertIsNone(data["statement"])
        self.assertIsNone(data["evidence"]["proofUrl"])
        self.assertFalse(data["evidence"]["verified"])
        self.assertEqual([c["status"] for c in data["evidence"]["claims"]], ["contested"] * 2)
        for key in ("statusUnknown", "catalogConflict", "proofPresenceUnknown",
                    "contestedReview", "statementMissing", "formalLinkMissing"):
            self.assertTrue(data["flags"][key], key)
        with self.assertRaisesRegex(ValueError, "unknown problem ID"):
            brief.export(index, pin, "Retired")

    def test_standalone_activity_and_open_requests_must_agree(self):
        for change in ("other author", "different problem", "stale request", "omitted closure"):
            with self.subTest(change=change):
                item = brief.export(*brief.load(self.dist), ID)
                b = item["brief"]
                request, close = b["activity"]
                if change == "other author":
                    close.update(actor="Helper", actor_id=2)
                elif change == "different problem":
                    request.update(problem="retired")
                elif change == "stale request":
                    b["requests"] = [request]
                else:
                    b["activity"].pop()
                item["sha256"] = sha256(brief.encode(b)).hexdigest()
                with self.assertRaises(ValueError):
                    brief.check(item)

    def test_research_identities_agree_with_reviewers_and_declared_conflicts(self):
        path = self.dist / "research.json"
        for actor, user in (("AUTHOR", 5), ("NewLogin", 101), ("LabMate", 99), ("Other", 201)):
            with self.subTest(actor=actor):
                activity = [event(problem=ID, actor=actor, actor_id=user)]
                path.write_bytes(brief.encode(dict(schema=1, events=activity)))
                with self.assertRaisesRegex(ValueError, "inconsistent GitHub identity"):
                    brief.load(self.dist)

    def test_load_rejects_forged_review_summaries(self):
        path = self.dist / "reviews.json"
        original = path.read_bytes()
        forged = json.loads(original)
        forged["verified"] = [ID]
        tampered = json.loads(original)
        tampered["claims"][0]["status"] = "reviewed"
        for field, reviews in (("verified", forged), ("status", tampered)):
            with self.subTest(field=field):
                path.write_bytes(brief.encode(reviews))
                with self.assertRaises(ValueError):
                    brief.load(self.dist)

    def test_verified_claim_cannot_move_to_another_brief(self):
        summary = review.replay(accepted(submit(actor_id=1, problem=ID)))
        (self.dist / "reviews.json").write_bytes(brief.encode(summary))
        index, snapshot = brief.load(self.dist)
        valid = brief.export(index, snapshot, ID)
        self.assertTrue(valid["brief"]["evidence"]["verified"])
        self.assertEqual(brief.check(valid), 1)
        other = brief.export(index, snapshot, "retired")
        other["brief"]["evidence"].update(claims=summary["claims"], verified=True,
                                          verificationStatus="verified_here")
        other["sha256"] = sha256(brief.encode(other["brief"])).hexdigest()
        with self.assertRaisesRegex(ValueError, "invalid review evidence"):
            brief.check(other)

    def test_rehashed_standalone_brief_cannot_invent_a_verification(self):
        for changes in (dict(verified=True, verificationStatus="verified_here"),
                        dict(verificationStatus="verified_here"), dict(verified=0)):
            with self.subTest(changes=changes):
                item = brief.export(*brief.load(self.dist), ID)
                item["brief"]["evidence"].update(changes)
                item["sha256"] = sha256(brief.encode(item["brief"])).hexdigest()
                with self.assertRaises(ValueError):
                    brief.check(item)

    def test_api_rejects_duplicate_keys_and_a_summary_missing_a_later_receipt(self):
        ledger = self.dist / "events.jsonl"
        command = [sys.executable, "-I", api.__file__, "--dist", str(self.dist), "--check",
                   "--ledger", str(ledger)]
        path = self.dist / "reviews.json"
        events = [e for c in json.loads(path.read_bytes())["claims"] for e in c["events"]]
        ledger.write_bytes(b"".join(brief.encode(e) + b"\n" for e in events))
        self.assertIn(b"full ledger", subprocess.check_output(command))
        with ledger.open("ab") as stream:
            stream.write(brief.encode(submit(3, actor_id=1, problem=ID)) + b"\n")
        self.assertIn(b"differs from replay", subprocess.run(command, capture_output=True).stderr)
        self.assertIn(b"embedded histories", subprocess.check_output(command[:-2]))
        path.write_bytes(b'{"verified":["forged"],"verified":[],"claims":[]}')
        with self.assertRaisesRegex(ValueError, "duplicate JSON key"):
            api.load(self.dist)

    def test_api_checks_cross_problem_credit_receipts_before_serving(self):
        path = self.dist / "credit.json"
        path.unlink()
        with self.assertRaises(FileNotFoundError):
            api.load(self.dist)
        for number in (112, 12):
            events = [dict(e, problem=ID) for e in [*contested(), decision(numbers=(5, number))]]
            path.write_bytes(brief.encode(credit.rebuild(events, {ID})))
            if number == 112:
                api.load(self.dist)
            else:
                with self.assertRaisesRegex(ValueError, "reused approval"):
                    api.load(self.dist)

    def test_old_collection_remains_checkable_after_refresh(self):
        old = brief.export(*brief.load(self.dist))
        self.out.write_bytes(brief.encode(old) + b"\n")
        self.assertEqual(brief.verify(self.out, self.dist), 1)
        self.snapshot("b" * 40)
        self.assertEqual(brief.verify(self.out), 1)
        with self.assertRaisesRegex(ValueError, "differ"):
            brief.verify(self.out, self.dist)
        self.assertNotEqual(brief.export(*brief.load(self.dist))["assignments"][ID]["sha256"],
                            old["assignments"][ID]["sha256"])

    def test_modified_record_digest_intake_and_inputs(self):
        item = brief.export(*brief.load(self.dist), ID)
        item["brief"]["title"] = "Changed"
        with self.assertRaisesRegex(ValueError, "digest"):
            brief.check(item)
        item["brief"]["submit"]["proof"] = "//example.org/problem"
        item["sha256"] = sha256(brief.encode(item["brief"])).hexdigest()
        with self.assertRaisesRegex(ValueError, "invalid intake"):
            brief.check(item)
        (self.dist / "catalog.json.gz").write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "catalog SHA-256"):
            brief.load(self.dist)

    def test_cli_reproducible_and_unknown_id_cannot_replace_output(self):
        command = [sys.executable, "-I", brief.__file__, "--dist", str(self.dist)]
        subprocess.run(command + [ID, "-o", str(self.out)], check=True)
        self.assertEqual(self.out.read_bytes(), subprocess.check_output(command + [ID]))
        failure = subprocess.run(command + ["unknown", "-o", str(self.out)], capture_output=True)
        self.assertNotEqual(failure.returncode, 0)
        self.assertIn(b"unknown problem ID", failure.stderr)
        self.assertEqual(brief.verify(self.out, self.dist), 1)

    def test_shipped_edition_is_self_contained(self):
        path = api.ROOT / "dist/assignments.json"
        self.assertGreater(brief.verify(path), 0)
        document = json.loads(path.read_bytes())
        dossiers = path.with_name("dossiers.json").read_bytes()
        if sha256(dossiers).hexdigest() == document["snapshot"]["sha256"]["dossiers.json"]:
            self.assertEqual(document["assignments"].keys(), json.loads(dossiers).keys())
