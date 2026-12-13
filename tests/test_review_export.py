"""Offline checks for exported review histories, with and without the source ledger."""
import unittest

if __package__:
    from .test_review import accepted, follow, submit
else:
    from test_review import accepted, follow, submit
from tools import review as r


IDS = {"test", "other"}


def export(events):
    # A downloaded export shares no mutable objects with the local ledger.
    return r.parse(r.encode(r.replay(events)))


class ReviewExportTests(unittest.TestCase):
    def test_empty_export(self):
        empty = {"claims": [], "verified": []}
        self.assertEqual(r.check_export(empty, set(), []), empty)
        with self.assertRaises(ValueError):
            r.check_export(empty, IDS, iter([submit()]))
        with self.assertRaises(ValueError):
            r.check_export(export([submit()]), IDS, [])

    def test_malformed_exports_fail_with_value_error(self):
        for summary in ({}, {"claims": None, "verified": []},
                        {"claims": [None], "verified": []},
                        {"claims": [{"events": [None]}], "verified": []}):
            with self.subTest(summary=summary), self.assertRaises(ValueError):
                r.check_export(summary, IDS)

    def test_interleaved_claims_keep_submission_order_and_per_claim_history(self):
        left = accepted(submit(2))
        right = accepted(submit(1, problem="other"))
        events = [left[0], right[0], right[1], left[1], left[2], right[2]]
        for ledger in (None, events):
            with self.subTest(source=ledger is not None):
                checked = r.check_export(export(events), IDS, ledger)
                self.assertEqual(checked, r.replay(events))
                self.assertEqual([c["events"] for c in checked["claims"]], [left, right])
                self.assertEqual(checked["verified"], ["other", "test"])

    def test_derived_fields_must_match_receipts_exactly(self):
        events = accepted(submit())
        for key, value in (("status", "reviewed"), ("approvals", {}), ("novelty", "known"),
                           ("round", True), ("round", 1.0), ("author", "Other")):
            with self.subTest(field=key, value=value), self.assertRaises(ValueError):
                summary = export(events)
                summary["claims"][0][key] = value
                r.check_export(summary, IDS)

    def test_verified_list_cannot_be_forged(self):
        for events, forged in (([submit()], ["test"]), (accepted(submit()), []),
                               (accepted(submit()), ["test", "test"])):
            with self.subTest(verified=forged), self.assertRaises(ValueError):
                r.check_export(dict(export(events), verified=forged), IDS)

    def test_unknown_problem_even_when_catalog_is_empty(self):
        summary = export([submit()])
        for ids in ({"other"}, set()):
            with self.subTest(ids=ids), self.assertRaises(ValueError):
                r.check_export(summary, ids)

    def test_receipts_must_belong_to_their_claim(self):
        summary = export(accepted(submit()) + [submit(2)])
        first, second = summary["claims"]
        # Flattening these lists would still yield exactly the original ledger.
        second["events"].insert(0, first["events"].pop())
        with self.assertRaises(ValueError):
            r.check_export(summary, IDS)

    def test_identity_must_be_consistent_across_claims(self):
        summary = export([submit(), submit(2)])
        summary["claims"][1]["events"][0]["actor_id"] = 999
        with self.assertRaises(ValueError):
            r.check_export(summary, IDS)

    def test_excluded_logins_and_ids_must_agree_across_claims(self):
        left = export([submit()])
        for name, uid in (("Helper", 301), ("SomeoneElse", 201)):
            second = submit(2, participants=["Author", name],
                            excluded_ids={name.lower(): uid, "labmate": 202})
            right = export(accepted(second))
            combined = dict(claims=left["claims"] + right["claims"], verified=["test"])
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "inconsistent GitHub identity"):
                r.check_export(combined, IDS)

    def test_actor_and_exclusion_must_agree_in_either_order(self):
        solo = submit(2, participants=["Author"], conflicts=[])
        del solo["excluded_ids"]
        for login, uid in (("HELPER", 301), ("Other", 202)):
            history = [solo, follow(solo, "challenge", 1, login, actor_id=uid)]
            for events in ([submit()] + history, history + [submit()]):
                with self.subTest(login=login, first=events[0]["id"]), self.assertRaisesRegex(
                        ValueError, "inconsistent GitHub identity"):
                    r.replay(events)

    def test_exclusion_is_local_but_identity_is_shared(self):
        first = submit()
        other = submit(2, participants=["Author"], excluded_ids={"labmate": 202})
        events = [first, follow(first, "challenge", 1, "Helper", actor_id=201),
                  other, follow(other, "statement", 1, "HELPER", actor_id=201),
                  follow(other, "proof", 2, "B")]
        self.assertEqual(r.replay(events)["verified"], ["test"])

    def test_boolean_attestation_cannot_be_an_integer(self):
        events = accepted(submit())
        summary = export(events)
        summary["claims"][0]["events"][1]["human"] = 1
        for ledger in (None, events):
            with self.subTest(source=ledger is not None), self.assertRaises(ValueError):
                r.check_export(summary, IDS, ledger)

    def test_source_ledger_detects_omitted_claim_or_challenge(self):
        events = accepted(submit())
        summary = export(events)
        self.assertEqual(r.check_export(summary, IDS)["verified"], ["test"])
        for omitted in (submit(2), follow(events[0], "challenge", 3, "Reader")):
            with self.subTest(omitted=omitted["type"]), self.assertRaises(ValueError):
                r.check_export(summary, IDS, events + [omitted])

    def test_contested_claims_and_challenges_survive_export(self):
        proof = accepted(submit())
        disproof = accepted(submit(2, kind="disproof"))
        events = proof + disproof
        checked = r.check_export(export(events), IDS)
        self.assertEqual([c["status"] for c in checked["claims"]], ["contested"] * 2)
        self.assertEqual(checked["verified"], [])

        challenge = follow(disproof[0], "challenge", 3, "Reader")
        events.append(challenge)
        checked = r.check_export(export(events), IDS, events)
        self.assertEqual([c["status"] for c in checked["claims"]], ["verified", "challenged"])
        self.assertEqual(checked["claims"][1]["events"], disproof + [challenge])
        self.assertEqual(checked["verified"], ["test"])


if __name__ == "__main__":
    unittest.main()
