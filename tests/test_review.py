"""Synthetic, offline ledger fixtures. These examples are never published."""
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import call, patch

from tools import review as r


def submit(number=1, **fields):
    event = dict(id=f"FMR-{number}", type="submit", actor="Author", actor_id=100,
                 at="2020-01-01T00:00:00Z", round=1, problem="test",
                 url=f"https://github.com/{r.REPO}/issues/{number}#issuecomment-{number}0",
                 title="Test case", kind="proof", credits="Author and helper",
                 participants=["Author", "Helper"], conflicts=["LabMate"], ai="none",
                 excluded_ids={"helper": 201, "labmate": 202},
                 statement_sha256="a" * 64, artifact_sha256="b" * 64,
                 artifact="https://example.org/proof", statement="https://example.org/source")
    return dict(event, **fields)


def follow(first, kind, step, actor, **fields):
    identity = {"author": 100, "a": 101, "b": 102}.get(actor.lower(), 103)
    event = dict(id=first["id"], type=kind, actor=actor, actor_id=identity, round=1,
                 at=f"2020-01-01T00:00:{step:02d}Z", ai="none", submission=r.digest(first),
                 url=first["url"][:-1] + str(step), notes="Synthetic test only",
                 evidence="https://example.org/report",
                 statement_sha256=first["statement_sha256"],
                 artifact_sha256=first["artifact_sha256"])
    if kind in ("statement", "proof"):
        event.update(independent=True, human=True)
    if kind == "statement":
        event.update(novelty="new", prior_work="Synthetic search")
    elif kind == "proof":
        event.update(method="manuscript")
    return dict(event, **fields)


def accepted(first):
    return [first, follow(first, "statement", 1, "A"), follow(first, "proof", 2, "B")]


class LedgerTest(unittest.TestCase):
    @patch.object(r, "fetch_user")
    @patch.object(r, "fetch_comment")
    def test_publication_rechecks_accounts_and_preserves_last_good_edition(self, fetch, lookup):
        import sys
        import contextlib

        first, second = submit(), submit(2)
        events = {event["url"].split("#issuecomment-")[1]: event for event in (first, second)}

        def comment(number):
            event = events[number]
            return dict(html_url=event["url"], created_at=event["at"], updated_at=event["at"],
                        user=dict(login=event["actor"], type="User", id=event["actor_id"]),
                        body=r.receipt(event))

        fetch.side_effect = comment
        bindings = dict(first["excluded_ids"])
        lookup.side_effect = lambda name: dict(login=name, type="User", id=bindings[name])
        with tempfile.TemporaryDirectory() as folder:
            ids, ledger, output = (Path(folder) / name for name in ("ids", "ledger", "output"))
            ids.write_text("test\n")
            ledger.write_text("".join(r.encode(e) + "\n" for e in events.values()))
            command = ["review.py", "--ledger", str(ledger), "--ids", str(ids),
                       "--online", "--output", str(output)]
            with patch.object(sys, "argv", command), contextlib.redirect_stdout(io.StringIO()):
                r.main()
                before = output.read_bytes()
                self.assertEqual(lookup.call_args_list, [call("helper"), call("labmate")])
                for c in r.parse(before)["claims"]:
                    self.assertEqual(c["events"][0]["excluded_ids"], bindings)
                    self.assertNotIn("excluded_ids", c)
                bindings["helper"] = 888  # login reassigned since first publication
                with self.assertRaisesRegex(ValueError, "event 1: receipt mismatch"):
                    r.main()
                self.assertEqual(output.read_bytes(), before)
                lookup.side_effect = OSError("simulated network failure")
                with self.assertRaisesRegex(ValueError, "event 1: cannot confirm.*@helper"):
                    r.main()
                self.assertEqual(output.read_bytes(), before)

    def test_summary(self):
        self.assertEqual(r.replay([]), {"claims": [], "verified": []})
        events = accepted(submit())
        for size, status in enumerate(["submitted", "in_review", "verified"], 1):
            result = r.replay(events[:size])
            self.assertEqual(result["claims"][0]["status"], status)
            self.assertEqual(result["verified"], ["test"] if size == 3 else [])
        result = r.replay(events + accepted(submit(2)))
        self.assertEqual(result["verified"], ["test"])
        self.assertEqual(len(result["claims"]), 2)

    def test_credit_without_new_result(self):
        for kind in ("partial", "formalization"):
            events = accepted(submit(kind=kind))
            self.assertEqual(r.replay(events)["claims"][0]["status"], "reviewed")
            self.assertEqual(r.replay(events)["verified"], [])
        for novelty in ("uncertain", "known"):
            events = accepted(submit())
            events[1]["novelty"] = novelty
            self.assertEqual(r.replay(events)["verified"], [])
        first = submit(kind="disproof")
        events = [first, follow(first, "proof", 1, "B"), follow(first, "statement", 2, "A")]
        self.assertEqual(r.replay(events)["verified"], ["test"])

    def test_no_self_or_conflicted_review(self):
        first = submit()
        for actor in ("author", "hELPer", "LabMate"):
            with self.assertRaisesRegex(ValueError, "conflicted"):
                r.replay([first, follow(first, "statement", 1, actor)])
        for fields in ({"independent": False}, {"human": 1}, {"novelty": "yes"},
                       {"prior_work": ""}, {"evidence": "javascript:bad"}):
            with self.assertRaises(ValueError):
                r.replay([first, follow(first, "statement", 1, "A", **fields)])

    def test_https_ports_checked_before_publishing_receipts(self):
        for url in ("https://example.org:bad", "https://example.org:65536",
                    "https://example.org:0/report", "https://example.org:/proof"):
            first = submit()
            for event in (submit(statement=url), submit(artifact=url),
                          follow(first, "proof", 1, "B", evidence=url)):
                with self.subTest(url=url, kind=event["type"]), self.assertRaises(ValueError):
                    r.validate(r.payload(event))
        r.validate(r.payload(submit(statement="https://example.org:443/statement")))

    def test_no_duplicate_role_or_identity(self):
        first, review, proof = accepted(submit())
        for other in (follow(first, "statement", 2, "B"), follow(first, "proof", 2, "a"),
                      dict(proof, actor_id=101), dict(proof, url=review["url"])):
            with self.assertRaises(ValueError):
                r.replay([first, review, other])

    def test_bound_to_problem_and_artifacts(self):
        first, review, proof = accepted(submit())
        with self.assertRaisesRegex(ValueError, "unknown problem"):
            r.replay([first], {"different"})
        for fields in ({"artifact_sha256": "c" * 64}, {"statement_sha256": "c" * 64},
                       {"submission": r.digest(submit(problem="different"))}, {"round": 2},
                       {"url": proof["url"].replace("/1#", "/2#")}, {"at": first["at"]},
                       {"type": "verified"}, {"status": "verified"}, {"actor_id": False}):
            with self.assertRaises(ValueError):
                r.replay([first, review, dict(proof, **fields)])

    def test_challenge_resets_reviews(self):
        events = accepted(submit())
        first = events[0]
        events.append(follow(first, "challenge", 3, "Reader"))
        self.assertEqual(r.replay(events)["verified"], [])
        with self.assertRaises(ValueError):
            r.replay(events + [follow(first, "reopen", 4, "A")])
        events.append(follow(first, "reopen", 4, "Author"))
        claim = r.replay(events)["claims"][0]
        self.assertEqual((claim["round"], claim["approvals"]), (2, {}))
        with self.assertRaises(ValueError):
            r.replay(events + [follow(first, "proof", 5, "B")])
        events += [follow(first, "proof", 5, "B", round=2),
                   follow(first, "statement", 6, "A", round=2)]
        self.assertEqual(r.replay(events)["verified"], ["test"])
        self.assertEqual(len(r.replay(events)["claims"][0]["events"]), 7)

    def test_withdraw_and_retract(self):
        first = submit()
        for events, kind, actor, status in [
            ([first], "withdraw", "Author", "withdrawn"),
            (accepted(first), "retract", "A", "retracted"),
        ]:
            with self.assertRaises(ValueError):
                r.replay(events + [follow(first, kind, 3, "Reader")])
            closed = events + [follow(first, kind, 3, actor)]
            self.assertEqual(r.replay(closed)["claims"][0]["status"], status)
            self.assertEqual(r.replay(closed)["verified"], [])
            with self.assertRaises(ValueError):
                r.replay(closed + [follow(first, "reopen", 4, "Author")])

    def test_append_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / "base"
            candidate = Path(tmp) / "candidate"
            base.write_text(r.encode(submit()) + "\n")
            candidate.write_text(base.read_text() + r.encode(submit(2)) + "\n")
            self.assertEqual(len(r.ledger(candidate, base)), 2)
            for content in ("", r.encode(submit(2)) + "\n", base.read_text().rstrip()):
                candidate.write_text(content)
                with self.assertRaises(ValueError):
                    r.ledger(candidate, base)
            with self.assertRaisesRegex(ValueError, "duplicate JSON key"):
                r.parse('{"actor":"A","actor":"B"}')

    def test_excluded_account_cannot_review_under_a_new_name(self):
        first = submit()
        reopened = [first, follow(first, "challenge", 1, "A"), follow(first, "reopen", 2, "Author")]
        for user in (201, 202):
            for role in ("statement", "proof"):
                for history, round_no in (([first], 1), (reopened, 2)):
                    event = follow(first, role, 3, "NewLogin", actor_id=user, round=round_no)
                    with self.subTest(user=user, role=role, round=round_no), self.assertRaisesRegex(
                            ValueError, "conflicted reviewer"):
                        r.replay(history + [event])
        # Eligibility affects approvals, not a contributor's ability to raise an objection.
        challenge = follow(first, "challenge", 1, "Helper", actor_id=201)
        self.assertEqual(r.replay([first, challenge])["claims"][0]["status"], "challenged")

    def test_exact_exclusions_are_metadata_only(self):
        first = submit()
        missing = first.copy()
        del missing["excluded_ids"]
        self.assertEqual(r.digest(missing), r.digest(first))
        self.assertEqual(r.receipt(missing), r.receipt(first))
        self.assertNotIn("excluded_ids", r.payload(first))
        with self.assertRaisesRegex(ValueError, "excluded_ids"):
            r.replay([missing])
        solo = dict(missing, participants=["Author"], conflicts=[])
        self.assertEqual(r.replay(accepted(solo))["verified"], ["test"])
        with self.assertRaisesRegex(ValueError, "unexpected excluded_ids"):
            r.replay([dict(solo, excluded_ids={})])
        with self.assertRaisesRegex(ValueError, "unexpected excluded_ids"):
            r.replay([first, follow(first, "proof", 1, "A", excluded_ids={"helper": 201})])
        invalid = [None, [], {}, {"helper": 201}, {"Helper": 201, "labmate": 202},
                   dict(first["excluded_ids"], author=100)]
        invalid.extend({"helper": bad, "labmate": 202}
                       for bad in (True, None, 0, -1, 201.0, "201", 100, 202, 2**53))
        for ids in invalid:
            with self.subTest(ids=ids), self.assertRaises(ValueError):
                r.replay([dict(first, excluded_ids=ids)])
        for actor_id in (True, 0, 2**53, 100.0):
            with self.assertRaisesRegex(ValueError, "invalid GitHub account ID"):
                r.replay([dict(first, actor_id=actor_id)])
        self.assertTrue(r.safe_id(2**53 - 1))

    @patch.object(r, "build_opener")
    def test_user_lookup_is_get_and_never_redirects(self, opener):
        user = dict(login="Helper", type="User", id=201)
        opener.return_value.open.return_value = io.BytesIO(r.encode(user).encode())
        self.assertEqual(r.fetch_user("helper"), user)
        opener.assert_called_once_with(r.NoRedirect)
        request, = opener.return_value.open.call_args.args
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.full_url, "https://api.github.com/users/helper")
        with self.assertRaisesRegex(ValueError, "redirected"):
            r.NoRedirect().redirect_request(None, None, 301, "", {}, "https://example.org")
        for name in ("", "../Helper", "helper?x", "helper#other"):
            with self.assertRaisesRegex(ValueError, "invalid GitHub login"):
                r.fetch_user(name)
        self.assertEqual(opener.call_count, 1)

    @patch.object(r, "fetch_user")
    @patch.object(r, "fetch_comment")
    def test_recorder_checks_names_and_reauthenticates_bindings(self, fetch, lookup):
        first = submit(conflicts=["Author", "heLPer", "LabMate"])
        fetch.return_value = dict(html_url=first["url"], created_at=first["at"], updated_at=first["at"],
                                  body=r.receipt(first), user=dict(login="Author", type="User", id=100))
        users = {"helper": dict(login="Helper", id=201, type="User"),
                 "labmate": dict(login="LabMate", id=202, type="User")}
        lookup.side_effect = users.__getitem__
        self.assertEqual(r.record(first["url"]), first)
        self.assertEqual(lookup.call_args_list, [call("helper"), call("labmate")])
        forged = dict(first, excluded_ids={"helper": 301, "labmate": 202})
        with self.assertRaisesRegex(ValueError, "receipt mismatch"):
            r.replay([forged], online=True)
        self.assertEqual(lookup.call_count, 4)
        original = users["helper"]
        for change in (dict(login="Other"), dict(type="Bot"), dict(id=False), dict(id=2**53),
                       dict(id=100), dict(id=202)):
            users["helper"] = dict(original, **change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                r.record(first["url"])
        lookup.reset_mock()
        solo = submit(participants=["Author"], conflicts=[])
        del solo["excluded_ids"]
        fetch.return_value["body"] = r.receipt(solo)
        self.assertEqual(r.record(solo["url"]), solo)
        lookup.assert_not_called()

    @patch.object(r, "fetch_user")
    @patch.object(r, "fetch_comment")
    def test_authenticate_receipts(self, fetch, lookup):
        lookup.side_effect = lambda name: dict(login=name, type="User", id=submit()["excluded_ids"][name])
        event = submit()
        user = {"login": "Author", "type": "User", "id": 100}
        comment = dict(html_url=event["url"], created_at=event["at"], updated_at=event["at"],
                       body=r.receipt(event), user=user)
        fetch.return_value = comment
        self.assertEqual(r.record(event["url"]), event)
        r.replay([event], {"test"}, online=True)
        for fields in ({"user": dict(user, login="Other")}, {"user": dict(user, type="Bot")},
                       {"user": dict(user, id=999)}, {"updated_at": "2024-01-01T00:00:00Z"},
                       {"body": r.receipt(submit(title="Other"))},
                       {"body": comment["body"].replace("Test case", "Altered")},
                       {"html_url": "https://example.org/"}):
            fetch.return_value = dict(comment, **fields)
            with self.assertRaises(ValueError):
                r.replay([event], {"test"}, online=True)
        fetch.reset_mock()
        with self.assertRaises(ValueError):
            r.record("https://example.org/receipt")
        fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
