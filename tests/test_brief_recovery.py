"""Offline recovery of a frozen collection across research intake."""
from hashlib import sha256
import json
import subprocess
import sys
import unittest

from tools import brief, research

if __package__:
    from . import test_brief
    from .test_research import event, registry
else:
    import test_brief
    from test_research import event, registry

ID = test_brief.ID


class BriefRecoveryTests(unittest.TestCase):
    def setUp(self):
        fixture = test_brief.BriefTests()
        self.addCleanup(fixture.doCleanups)
        fixture.setUp()
        self.dist, self.out = fixture.dist, fixture.out
        self.research = self.dist / "research.json"
        self.request = event(1, problem=ID, kind="request")
        self.other = event(2, problem="retired", kind="request")

    def record(self, *events):
        # Match research.py --record, including key order and non-ASCII text.
        fields = [*research.KEYS, "actor", "actor_id", "at", "url"]
        rows = [{key: e[key] for key in fields} for e in events]
        raw = json.dumps(registry(*rows), indent=2, ensure_ascii=False)
        self.research.write_bytes(raw.encode("utf-8") + b"\n")

    def write(self, document):
        self.out.write_bytes(brief.encode(document) + b"\n")

    def publish(self):
        document = brief.export(*brief.load(self.dist))
        self.write(document)
        return document

    def write_rehashed(self, document):
        for item in document["assignments"].values():
            item["brief"]["snapshot"] = document["snapshot"]
            item["sha256"] = sha256(brief.encode(item["brief"])).hexdigest()
        document["assignmentsSha256"] = sha256(brief.encode(document["assignments"])).hexdigest()
        self.write(document)
        self.assertEqual(brief.verify(self.out), len(document["assignments"]))

    def test_bootstrap_and_first_append(self):
        self.research.write_bytes(b'{"schema":1,"events":[]}\n')
        self.publish()
        self.assertEqual(brief.recover(self.out, self.dist), dict(
            state="current", published_events=0, pending_events=0, briefs=1))
        self.record(self.other)
        self.assertEqual(brief.recover(self.out, self.dist), dict(
            state="pending", published_events=0, pending_events=1, briefs=1))

    def test_global_prefix_includes_uncurated_activity_and_preserves_open_requests(self):
        prefix = [self.request, self.other, event(3, problem=ID)]
        self.record(*prefix)
        published = self.publish()
        self.assertEqual(published["assignments"][ID]["brief"]["requests"], [self.request])
        self.assertEqual(brief.recover(self.out, self.dist), dict(
            state="current", published_events=3, pending_events=0, briefs=1))
        self.record(*prefix, event(4, problem="retired", kind="close", parent=self.other["url"]),
                    event(5, problem=ID, kind="close", parent=self.request["url"]),
                    event(6, problem="retired"))
        before = {p: p.read_bytes() for p in self.dist.iterdir()}
        self.assertEqual(brief.recover(self.out, self.dist), dict(
            state="pending", published_events=3, pending_events=3, briefs=1))
        self.assertEqual({p: p.read_bytes() for p in self.dist.iterdir()}, before)
        with self.assertRaises(ValueError):
            brief.verify(self.out, self.dist)
        refreshed = self.publish()
        self.assertEqual(refreshed["assignments"][ID]["brief"]["requests"], [])
        self.assertEqual(brief.verify(self.out, self.dist), 1)
        self.assertEqual(brief.recover(self.out, self.dist), dict(
            state="current", published_events=6, pending_events=0, briefs=1))

    def test_invalid_registry_rejected_even_with_matching_snapshot(self):
        self.record(self.other)
        document = self.publish()
        self.record(dict(self.other, actor_id=True))
        document["snapshot"]["sha256"]["research.json"] = sha256(self.research.read_bytes()).hexdigest()
        self.write_rehashed(document)
        with self.assertRaises(ValueError):
            brief.verify(self.out, self.dist)
        with self.assertRaises(ValueError):
            brief.recover(self.out, self.dist)

    def test_invalid_tail_rejected_even_outside_curated_ids(self):
        self.record(self.request)
        self.publish()
        for bad in (dict(self.other, problem="unknown"), dict(self.other, actor_id=2),
                    dict(self.other, actor="Other", actor_id=201),
                    dict(self.other, kind="close", parent=self.request["url"])):
            with self.subTest(bad=bad):
                self.record(self.request, bad)
                with self.assertRaises(ValueError):
                    brief.recover(self.out, self.dist)

    def test_rewritten_reordered_or_truncated_prefix_rejected(self):
        self.record(self.request, self.other)
        self.publish()
        # The second event is invisible in the only curated brief.
        changed = dict(self.other, summary="Check an entirely different edition")
        for events in ([self.request, changed, event(3, problem=ID)],
                       [self.other, self.request], [self.request]):
            with self.subTest(events=events):
                self.record(*events)
                with self.assertRaises(ValueError):
                    brief.recover(self.out, self.dist)

    def test_rehashed_brief_must_replay_at_the_published_prefix(self):
        self.record(self.request)
        document = self.publish()
        document["assignments"][ID]["brief"].update(requests=[], activity=[])
        self.write_rehashed(document)
        self.record(self.request, event(2, problem=ID, kind="close", parent=self.request["url"]))
        with self.assertRaises(ValueError):
            brief.recover(self.out, self.dist)

    def test_equal_events_cannot_replace_the_published_registry_digest(self):
        self.record(self.request)
        self.research.write_bytes(self.research.read_bytes() + b"\n")
        self.publish()
        self.record(self.request, self.other)
        with self.assertRaises(ValueError):
            brief.recover(self.out, self.dist)

    def test_other_snapshot_inputs_must_still_match_byte_for_byte(self):
        self.record(self.request)
        self.publish()
        self.record(self.request, self.other)
        for name in ("catalog.json.gz", "manifest.json", "reviews.json", "dossiers.json"):
            with self.subTest(name=name):
                path = self.dist / name
                original = path.read_bytes()
                path.write_bytes(original + b"\n")
                with self.assertRaises(ValueError):
                    brief.recover(self.out, self.dist)
                path.write_bytes(original)

    def test_single_brief_and_noncanonical_collection_rejected(self):
        self.record(self.request)
        document = self.publish()
        self.write(document["assignments"][ID])
        self.assertEqual(brief.verify(self.out, self.dist), 1)
        with self.assertRaises(ValueError):
            brief.recover(self.out, self.dist)
        self.out.write_bytes(brief.encode(document) + b"\n\n")
        with self.assertRaises(ValueError):
            brief.recover(self.out, self.dist)

    def test_rehashed_subset_is_not_a_full_collection(self):
        dossiers = self.dist / "dossiers.json"
        data = json.loads(dossiers.read_bytes())
        data["retired"] = dict(statement="An archived dossier")
        dossiers.write_bytes(brief.encode(data))
        self.record(self.request)
        document = self.publish()
        self.assertEqual(brief.recover(self.out, self.dist)["briefs"], 2)
        del document["assignments"]["retired"]
        self.write_rehashed(document)
        with self.assertRaises(ValueError):
            brief.recover(self.out, self.dist)

    def test_isolated_cli_reports_pending_and_rejects_invalid_tail(self):
        self.record(self.request)
        self.publish()
        self.record(self.request, self.other)
        command = [sys.executable, "-I", brief.__file__, "--recover", self.out, "--dist", self.dist]
        result = subprocess.run(command, cwd=self.dist, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), dict(
            state="pending", published_events=1, pending_events=1, briefs=1))
        self.record(self.request, self.request)
        failure = subprocess.run(command, cwd=self.dist, capture_output=True)
        self.assertNotEqual(failure.returncode, 0)
        self.assertEqual(failure.stdout, b"")
