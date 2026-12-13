"""Credit histories and decisions. Every account and event here is a local fixture."""
from contextlib import redirect_stdout
from copy import deepcopy
import gzip
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import credit as c

ROOT = Path(__file__).resolve().parents[1]
IDS = {"example:x", "example:y"}


def entry(name="Fixture One", **changes):
    return dict(dict(name=name, role="exposition", contribution="Illustrated the test case.",
                     source="Fixture only, version 1."), **changes)


def event(key="example", kind="record", previous=None, **changes):
    data = dict(id=key, type=kind, problem="example:x", recorded="2020-02-02", date="1990",
                basis="secondary", evidence="https://fixture.invalid/history", note="Local test only.")
    if previous:
        data["previous"] = previous
    if kind in ("record", "correct"):
        data["contributions"] = [entry()]
    return dict(data, **changes)


def vote(n, issue=99999):
    return dict(url=f"https://github.com/{c.review.REPO}/issues/{issue}#issuecomment-{n}",
                actor_id=n, reasons=f"Fixture reasoning {n}.")


def contested():
    return [event(), event("challenge", "dispute", "example", basis="discussion")]


def decision(kind="correct", numbers=(1, 2)):
    return event("decision", kind, "challenge", approvals=[vote(n) for n in numbers])


class CreditTests(unittest.TestCase):
    def test_published_register_and_roles(self):
        schema = json.loads((ROOT / "schemas/credit.json").read_bytes())
        role = schema["properties"]["contributions"]["items"]["properties"]["role"]
        self.assertEqual(c.ROLES, set(role["enum"]))
        data = c.review.parse((ROOT / "dist/credit.json").read_bytes())
        catalog = ROOT / "dist/catalog.json.gz"
        if catalog.is_file():
            with gzip.open(catalog) as stream:
                snapshot = json.load(stream)
            index = snapshot["columns"].index("id")
            c.check(data, {row[index] for row in snapshot["rows"]})
        self.assertTrue(data["byProblem"])
        self.assertTrue(data["byContributor"])

    def test_old_and_new_names_retain_full_history(self):
        first = event(contributions=[entry(), entry("unknown"), entry(role="translation")])
        second = event("spelling", "correct", "example", contributions=[entry("Fixture Two")])
        third = event("independent", problem="example:y", contributions=[entry("Fixture Two")])
        result = c.rebuild([first, second, third], IDS)
        self.assertEqual(result["byContributor"], {"Fixture One": ["example"],
                                                 "Fixture Two": ["example", "independent"]})
        old, = c.histories(result, "byContributor", "Fixture One")
        self.assertEqual(old["current"], "spelling")
        self.assertEqual(old["events"], [first, second])
        self.assertEqual(list(c.histories(result, "byProblem", "example:x")), [old])
        self.assertEqual(list(c.histories(result, "byContributor", "fixture one")), [])

    def test_fail_closed_on_invalid_data(self):
        invalid = [event(problem="x"), event(extra=True), event(id="1"), event(type="award"),
                   event(recorded="2999-01-01"), event(recorded="2020-02"), event(date="2019-02-29"),
                   event(date="2020-03"), event(date="2010-01-01T00:00"), event(basis="hearsay"),
                   event(note="\n"), event(evidence="https://host:invalid"), event(evidence="javascript:x"),
                   event(evidence="https://username@host"), event(artifact_sha256="whatever"),
                   event(contributions=[]), event(contributions=[entry(), entry()]),
                   event(contributions=[entry(name=" ")]), event(contributions=[entry(role="winner")]),
                   event(contributions=[entry(source="")]), event(contributions=[entry(hidden=True)]),
                   event(approvals=[]), event("missing", "dispute", "none")]
        for item in invalid:
            with self.subTest(event=item), self.assertRaises(ValueError):
                c.rebuild([item], IDS)
        with self.assertRaisesRegex(ValueError, "duplicate JSON"):
            c.review.parse('{"events":[{"id":"a","id":"b"}]}')
        c.rebuild([event(date="unknown"), event("another", date="2020-01")], IDS)

    def test_semantic_append_only_and_regenerated_indexes(self):
        base = c.rebuild([event(), event("another")], IDS)
        c.check(c.rebuild([*base["events"], event("third")], IDS), IDS, base)
        for changed in ([event()], [event("another"), event()], [event(date="1991"), event("another")]):
            with self.assertRaisesRegex(ValueError, "append-only"):
                c.check(c.rebuild(changed, IDS), IDS, base)
        for field in ("byProblem", "byContributor", "records", "schema"):
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "stale"):
                c.check(dict(base, **{field: True}), IDS)
        tampered = deepcopy(base)
        tampered["records"]["example"]["current"] = False
        with self.assertRaisesRegex(ValueError, "stale"):
            c.check(tampered, IDS)

    def test_chains_reject_forks_cross_links_and_backdating(self):
        for changed in (event(), event("new", "dispute", "example"),
                        event("new", "dispute", "challenge", problem="example:y"),
                        event("new", "dispute", "challenge", recorded="2019-01-01")):
            with self.subTest(event=changed), self.assertRaises(ValueError):
                c.rebuild([*contested(), changed], IDS)
        with self.assertRaisesRegex(ValueError, "pending"):
            c.rebuild([event(), event("close", "withdraw", "example")], IDS)

    def test_disputes_appeals_and_no_unilateral_overwrite(self):
        pending = c.rebuild(contested(), IDS)
        self.assertEqual(pending["records"]["example"]["status"], "disputed")
        for kind, status, index in (("correct", "documented", 2), ("uphold", "documented", 0),
                                    ("withdraw", "withdrawn", None)):
            history = [*contested(), decision(kind)]
            data = c.rebuild(history, IDS)
            self.assertEqual(data["records"]["example"],
                             dict(status=status, current=index, history=[0, 1, 2]))
            with self.assertRaisesRegex(ValueError, "two independent"):
                c.rebuild([*history, event("bypass", "correct", "decision")], IDS)
            history.append(event("appeal", "dispute", "decision"))
            with self.assertRaisesRegex(ValueError, "involved"):
                c.rebuild([*history, event("retry", "correct", "appeal", approvals=[vote(2), vote(3)])], IDS)
            history.append(event("new-review", "uphold", "appeal",
                                 approvals=[vote(3, issue=99998), vote(4, issue=99998)]))
            restored = c.rebuild(history, IDS)["records"]["example"]
            self.assertEqual((restored["status"], restored["current"]), (status, index))

    def test_approvals_are_distinct_accounts_and_receipts(self):
        for approvals in ([], [vote(1)], [vote(1), vote(1)], [vote(1), dict(vote(2), actor_id=True)],
                          [vote(1), dict(vote(2), url=vote(1)["url"])],
                          [vote(1), dict(vote(2), reasons="")],
                          [vote(1), dict(vote(2), url="https://fixture.invalid")]):
            with self.subTest(approvals=approvals), self.assertRaises(ValueError):
                c.rebuild([*contested(), dict(decision(), approvals=approvals)], IDS)

    @patch.object(c.review, "fetch_comment")
    def test_one_issue_per_decision_even_with_authentic_comments(self, fetch):
        history = contested()
        proposal = dict(decision(), approvals=[vote(1), vote(2, issue=99998)])
        prefix = c.decision_heading(c.rebuild(history, IDS), proposal)
        stamp = "2020-02-02T00:00:00Z"
        comments = {str(v["actor_id"]): dict(html_url=v["url"], created_at=stamp, updated_at=stamp,
                                             user=dict(type="User", id=v["actor_id"]),
                                             body=prefix + v["reasons"]) for v in proposal["approvals"]}
        fetch.side_effect = comments.__getitem__
        for online in (False, True):
            with self.subTest(online=online), self.assertRaisesRegex(ValueError, "same issue"):
                c.rebuild([*history, proposal], IDS, online)

    @patch.object(c.review, "fetch_comment")
    def test_online_votes_bind_history_reason_neutrality_and_proposal(self, fetch):
        history = contested()
        proposal = decision()
        prefix = c.decision_heading(c.rebuild(history, IDS), proposal)
        comments = {}
        for v in proposal["approvals"]:
            n = v["actor_id"]
            comments[str(n)] = dict(html_url=v["url"], created_at="2020-02-02T00:00:00Z",
                                    updated_at="2020-02-02T00:00:00Z", user=dict(type="User", id=n),
                                    body=prefix + v["reasons"])
        fetch.side_effect = comments.__getitem__
        c.rebuild([*history, dict(proposal, recorded="2020-02-03")], IDS, True)
        self.assertEqual(fetch.call_count, 2)
        for i in range(3):
            forged = deepcopy([*history, proposal])
            forged[i]["note"] = "Unapproved change."
            with self.assertRaisesRegex(ValueError, "agreement"):
                c.rebuild(forged, IDS, True)
        original = comments["1"]
        for override in (dict(user=dict(type="Bot", id=1)), dict(user=dict(type="User", id=3)),
                         dict(user=dict(type="User", id=True)), dict(user=dict(type="User", id=1.0)),
                         dict(updated_at="2020-02-03T00:00:00Z"), dict(body=prefix + "Different reason"),
                         dict(body=prefix), dict(html_url=vote(3)["url"])):
            comments["1"] = dict(original, **override)
            with self.subTest(override=override), self.assertRaises(ValueError):
                c.rebuild([*history, proposal], IDS, True)

    def test_artifact_is_fixed_and_credit_file_is_strict(self):
        metadata = event()
        del metadata["contributions"]
        companion = dict(version=1, problem="example:x", artifact_sha256="a"*64, contributions=[entry()])
        first = c.with_sidecar(metadata, companion)
        c.rebuild([first, event("same", "correct", "example", artifact_sha256="a"*64)], IDS)
        for changes in (dict(version=True), dict(version=2), dict(problem="example:y"), dict(extra="x")):
            with self.assertRaises(ValueError):
                c.with_sidecar(metadata, dict(companion, **changes))
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            c.with_sidecar(event(), companion)
        for change in ({}, {"artifact_sha256": "b"*64}):
            with self.assertRaisesRegex(ValueError, "different artifact"):
                c.rebuild([first, event("swap", "correct", "example", **change)], IDS)

    def test_cli_indexes_sidecar_and_preserves_file_on_bad_append(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            path, base, cat, sidecar, source = (folder / n for n in
                                               ("register.json", "base.json", "cat.gz", "credits.json", "event.json"))
            cat.write_bytes(gzip.compress(b'{"columns":["title","id"],"rows":[["X","example:x"]]}'))
            for dest in (path, base):
                c.write(dest, c.rebuild([], IDS))
            metadata = event()
            del metadata["contributions"]
            source.write_text(json.dumps(metadata))
            sidecar.write_text(json.dumps(dict(version=1, problem="example:x", artifact_sha256="a"*64,
                                               contributions=[entry()])))

            def cli(*opts):
                out = StringIO()
                args = ["credit.py", "--catalog", str(cat), "--registry", str(path), "--base", str(base)]
                with patch.object(c.sys, "argv", [*args, *map(str, opts)]), redirect_stdout(out):
                    c.main()
                return out.getvalue()

            cli("--append", source, "--sidecar", sidecar)
            stored = path.read_bytes()
            self.assertEqual(json.loads(cli("--contributor", "Fixture One")),
                             json.loads(cli("--problem", "example:x")))
            self.assertEqual(json.loads(cli("--problem", "none")), [])
            with self.assertRaisesRegex(ValueError, "duplicate event"):
                cli("--append", source, "--sidecar", sidecar)
            self.assertEqual(stored, path.read_bytes())
