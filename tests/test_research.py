import io
import json
import unittest
from unittest.mock import patch

from tools import research as r


def event(n=1, **changes):
    return dict(dict(problem="x", kind="interest", role="editor", summary=f"Inspect source edition {n} for typos",
                     parent="", evidence="", actor="Author", actor_id=1,
                     at="2020-01-01T00:00:00Z", url=r.BASE + str(n)), **changes)


def registry(*args):
    return {"schema": 1, "events": list(args)}


class ResearchTests(unittest.TestCase):
    def test_nonexclusive_and_help(self):
        request = event(3, kind="request")
        helper = event(4, actor="Helper", actor_id=2, kind="offer", parent=request["url"])
        r.check(registry(event(), event(2, actor="Helper", actor_id=2), request, helper,
                         event(5, kind="close", parent=event()["url"]), event(6)), {"x"})

    def test_rejections(self):
        for bad in (event(), event(2), event(2, problem="wrong"),
                    event(2, kind="attempt", evidence="https://example.org:bad"),
                    event(2, kind="update"), event(2, kind="attempt", evidence="http://example.org"),
                    event(2, kind="close", actor_id=2, parent=event()["url"]),
                    event(2, kind="request", summary=event()["summary"])):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                r.check(registry(event(), bad), {"x"})
        with self.assertRaisesRegex(ValueError, "invalid registry"):
            r.check({"schema": True, "events": []}, {"x"})
        with self.assertRaisesRegex(ValueError, "append-only"):
            r.check(registry(), {"x"}, base=registry(event()))
        with self.assertRaisesRegex(ValueError, "daily"):
            r.check(registry(*(event(n, kind="request") for n in range(1, 12))), {"x"})

    @patch.object(r, "build_opener")
    def test_github_issue(self, opener):
        e = event()
        body = "\n\n".join(f"### {h}\n\n{e[k] or '_No response_'}" for h, k in zip(r.HEADINGS, r.KEYS))
        issue = dict(html_url=e["url"], user=dict(login="Author", id=1, type="User"),
                     body=body, created_at=e["at"])
        opener.return_value.open.side_effect = lambda *a, **kw: io.BytesIO(json.dumps(issue).encode())
        r.check(registry(e), {"x"}, online=True)
        issue["user"]["id"] = 5
        with self.assertRaisesRegex(ValueError, "differs"):
            r.check(registry(e), {"x"}, online=True)
