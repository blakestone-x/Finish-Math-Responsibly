"""Offline regression cases for evidence attached to the wrong mathematical target."""
import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from tools import research, review, sync, walkthrough


def approved(number, kind, novelty="new", problem="X"):
    """Produce an independent synthetic claim issue with two role receipts."""
    events = walkthrough.payloads()[:3]
    for step, event in enumerate(events, 1):
        event.update(id=f"FMR-{number}", actor_id=step, at=f"2020-01-01T00:00:0{step}Z",
                     url=f"{research.BASE}{number}#issuecomment-{number}{step}",
                     artifact_sha256=sync.sha(f"artifact {number}".encode()))
    events[0].update(kind=kind, problem=problem)
    events[1]["novelty"] = novelty
    for event in events[1:]:
        event["submission"] = review.digest(events[0])
    return events


class ReviewIntegrity(unittest.TestCase):
    def test_opposite_conclusions_suspend_credit_and_preserve_both_reports(self):
        proof = approved(1, "proof")
        for novelty in ("new", "known", "uncertain"):
            disproof = approved(2, "disproof", novelty)
            for events in (proof + disproof, disproof + proof):
                with self.subTest(novelty=novelty, first=events[0]["kind"]):
                    result = review.replay(events)
                    self.assertEqual(result["verified"], [])
                    self.assertEqual([c["status"] for c in result["claims"]], ["contested"] * 2)
                    self.assertEqual([e for c in result["claims"] for e in c["events"]], events)

    def test_retraction_resolves_conflict_and_other_problems_stay_separate(self):
        proof = approved(1, "proof")
        disproof = approved(2, "disproof")
        other = approved(3, "disproof", problem="X.variant")
        events = proof + disproof + other
        self.assertEqual(review.replay(events)["verified"], ["X.variant"])
        retract = dict(disproof[2], type="retract", at="2020-01-01T00:00:04Z",
                       url=research.BASE + "2#issuecomment-24")
        for field in ("independent", "human", "method"):
            del retract[field]
        result = review.replay(events + [retract])
        self.assertEqual(result["verified"], ["X", "X.variant"])
        self.assertEqual(result["claims"][1]["status"], "retracted")

    def test_partial_work_does_not_reverse_a_solution(self):
        result = review.replay(approved(1, "proof") + approved(2, "partial"))
        self.assertEqual(result["verified"], ["X"])


class ResearchIntegrity(unittest.TestCase):
    def test_offer_requires_a_live_request(self):
        def event(number, kind, parent=""):
            return dict(actor="Helper" if kind == "offer" else "Owner",
                        actor_id=2 if kind == "offer" else 1, kind=kind, role="editor",
                        problem="X", parent=parent, evidence="", url=research.BASE + str(number),
                        at=f"2020-01-01T00:00:0{number}Z", summary=f"Check the source edition {number} for errors.")

        request = event(1, "request")
        offer = event(3, "offer", request["url"])
        close = event(2, "close", request["url"])
        research.check(dict(schema=1, events=[request, offer]), {"X"})
        for events in ([dict(offer, parent="")], [event(1, "interest"), offer], [request, close, offer]):
            with self.subTest(events=events), self.assertRaises(ValueError):
                research.check(dict(schema=1, events=events), {"X"})


class CatalogIntegrity(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.write("data/extra.json", dict(meta=dict(total=0), problems=[]))
        for name in ("extra2.json", "extra3.json.gz"):
            self.write("data/" + name, dict(meta=dict(total=0), rows=[]))
        self.write("data/statements.json", {})
        self.write("content/open_review.json", {})
        self.write("content/community_review.json", {})
        self.write("data/settled_elsewhere.json", dict(entries={}))
        self.write("data/settled_elsewhere/a.json", dict(entries={}))
        self.write("data/status_overrides.json", dict(entries=[]))
        self.write("registry/problems.json", [dict(id="fmr-4", issue=4, title="Question",
                                                  authors=["Author"], ref="https://example.org",
                                                  fields=["Algebra"])])

    def write(self, path, obj):
        dest = self.root / path
        dest.parent.mkdir(exist_ok=True, parents=True)
        raw = sync.encode(obj)
        dest.write_bytes(gzip.compress(raw) if path.endswith(".gz") else raw)

    def snapshot(self, proofs=None):
        keys = ("X", "X.variant", "X.variant_theta", "X.variants.case", "X.invariant")
        problems = [dict(id=key, title=key, source="Test", kind="open", erdosState="proved")
                    for key in keys]
        self.write("data/catalog.json", dict(meta=dict(total=len(keys), upstreamCommit="a" * 40),
                                             problems=problems))
        rows, _ = sync.reconcile(self.root, "b" * 40, proofs, self.root / "registry/problems.json")
        return {r[0]: dict(zip(sync.COLUMNS, r, strict=True)) for r in rows}

    def test_variant_never_inherits_an_erdos_settlement(self):
        rows = self.snapshot()
        self.assertEqual(rows["X"]["status"], "known")
        self.assertFalse(rows["X.invariant"]["variant"])
        for key in ("X.variant", "X.variant_theta", "X.variants.case"):
            with self.subTest(key=key):
                self.assertEqual(rows[key]["parent"], "X")
                self.assertEqual(rows[key]["status"], "open")
                self.assertEqual(rows[key]["evidence"], [])

    def test_local_namespace_excludes_upstream_assessments_and_artifacts(self):
        self.assertEqual(self.snapshot()["fmr-4"]["status"], "unassessed")
        for path, data in (("content/open_review.json", {"confirmed": {"fmr-4": {}}}),
                           ("data/statements.json", {"fmr-4": {}})):
            self.write(path, data)
            with self.subTest(path=path), self.assertRaises(ValueError):
                self.snapshot()
            self.write(path, {})
        with self.assertRaises(ValueError):
            self.snapshot({"fmr-4"})
