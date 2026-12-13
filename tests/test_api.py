import json
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

from tools import api

if __package__:
    from .test_research import event, registry
else:
    from test_research import event, registry


def research_events():
    request = event(1, problem="A.x", kind="request", summary="Please check the lemma on simple groups")
    close = event(2, problem="A.x", kind="close", parent=request["url"],
                  summary="The original source resolved the question")
    return request, close


def fixture(events=None):
    row = dict(id="A.x", title="Example", source="Test", status="open", fields=["Algebra"],
               authors=["Scholar"], url="https://example.org", evidence=[], references=[],
               formal=None, proof=None, parent="")
    catalog = dict(meta=dict(revision="abc"), columns=list(row),
                   rows=[list(row.values()), list(dict(row, id="B", parent="A.x").values())])
    if events is None:
        events = research_events()
    return api.Index(catalog, dict(verified=[], claims=[]), {"A.x":dict(statement="All groups")},
                     registry(*events))


class ApiTests(unittest.TestCase):
    def test_routes(self):
        query = fixture().query
        self.assertEqual(query("/v1/problems?q=GROUPS+lemma&field=algebra")["total"], 1)
        self.assertEqual(query("/v1/problems?offset=1&limit=1")["items"][0]["id"], "B")
        path = "/v1/problems/A.x"
        self.assertEqual(query(path+"/related")["related"][0]["id"], "B")
        self.assertFalse(query(path+"/evidence")["evidence"]["verified"])
        self.assertEqual(query(path+"/assignment")["requests"], [])
        self.assertEqual(len(query(path+"/activity")["activity"]), 2)
        self.assertIsNone(query("/v1/problems/B")["dossier"])
        self.assertIn(path.replace("A.x", "{id}"), query("/openapi.json")["paths"])
        with self.assertRaises(KeyError):
            query(path.lower())

    def test_research_amendments_must_belong_to_the_request_author(self):
        request, close = research_events()
        for kind in ("update", "close"):
            other = dict(close, kind=kind, actor="Helper", actor_id=2)
            with self.subTest(kind=kind), self.assertRaisesRegex(ValueError, "only author"):
                fixture([request, other])

    def test_research_validation_covers_the_entire_catalog(self):
        request, close = research_events()
        for invalid in (dict(close, problem="B"), dict(close, actor_id=True),
                        event(3, problem="missing"), event(1, problem="B")):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                fixture([request, invalid])

    def test_request_updates_preserve_original_receipts_and_search(self):
        request, close = research_events()
        update = event(3, problem="A.x", kind="update", parent=request["url"],
                       summary="Correction to the hypothesis on subgroups")
        path = "/v1/problems/A.x/assignment"
        events = [request, update]
        assignment = fixture(events).query(path)
        self.assertEqual(assignment["requests"], [request])
        self.assertEqual(assignment["activity"], events)
        events.append(close)
        index = fixture(events)
        self.assertEqual(index.query(path)["requests"], [])
        self.assertEqual(index.query(path)["activity"], events)
        self.assertEqual(index.query("/v1/problems?q=@author+correction")["total"], 1)
        self.assertEqual(index.query("/v1/problems?q=correction+subgroups")["total"], 1)

    def test_conflict_filter(self):
        index = fixture()
        query = index.query
        path = "/v1/problems?conflicts="
        self.assertEqual(query(path+"false")["total"], 0)  # legacy data lacks conflict assessment
        index.rows["A.x"].update(conflicts=["Opposing signals"], status="claimed")
        index.rows["B"].update(conflicts=[])
        params = "true&q=example&limit=1&offset=0&source=Test&field=Algebra&status=claimed"
        self.assertEqual(query(path+params)["items"][0]["id"], "A.x")
        self.assertEqual(query(path+"false")["items"][0]["id"], "B")
        self.assertEqual(query(path+"true&status=flagged")["total"], 0)
        index.rows["A.x"]["archived"] = True
        self.assertEqual(query(path+"true")["total"], 0)
        self.assertEqual(query("/v1/problems")["total"], 2)
        for bad in ("", "yes", "1", "true&conflicts=false"):
            with self.assertRaises(ValueError):
                query(path+bad)

    def test_evidence_and_contract(self):
        index = fixture()
        path = "/v1/problems/A.x"
        row = index.rows["A.x"]
        missing = index.query(path+"/evidence")["evidence"]
        self.assertIsNone(missing["proofFilenameMatch"])
        self.assertIsNone(missing["proofFileUrl"])
        row.update(sourceRevision="earlier", proof=True, status="flagged", archived=True,
                   conflicts=["Conflicting statements"],
                   evidence=[["flagged", "content/open_review.json"], ["checked", "content/community_review.json"]])
        evidence = index.query(path+"/evidence")["evidence"]
        self.assertEqual(evidence["status"], "flagged")
        self.assertEqual(evidence["evidence"], row["evidence"])
        self.assertTrue(evidence["archived"])
        self.assertTrue(evidence["proof"] and evidence["proofFilenameMatch"])
        self.assertEqual(evidence["proofFileUrl"], api.UPSTREAM+"earlier/proofs/A.x.lean")
        self.assertEqual([item["url"] for item in evidence["evidenceLinks"]],
                         [api.UPSTREAM+"earlier/"+p for _, p in row["evidence"]])
        self.assertFalse(evidence["verified"])
        self.assertEqual(evidence["verificationStatus"], "no_current_verification")
        self.assertEqual(evidence, index.query(path+"/assignment")["evidence"])
        schema = index.query("/openapi.json")
        self.assertEqual(set(evidence), set(schema["components"]["schemas"]["Evidence"]["properties"]))
        params = schema["paths"]["/v1/problems"]["get"]["parameters"]
        self.assertIn("conflicts", [p["name"] for p in params])
        index.verified.add("A.x")
        row["proof"] = False
        verified = index.query(path)["evidence"]
        self.assertEqual(verified["verificationStatus"], "verified_here")
        self.assertTrue(verified["verified"])
        self.assertFalse(verified["proofFilenameMatch"])
        self.assertIsNone(verified["proofFileUrl"])

    @patch.object(api.Handler, "log_message")
    def test_http(self, _log):
        with api.HTTPServer(("127.0.0.1", 0), api.Handler) as server:
            server.index = fixture()
            server.limiter = api.Limiter(3)
            worker = threading.Thread(target=server.serve_forever, args=(0.01,))
            worker.start()
            try:
                for method, url, code in [("GET","/v1/meta",200), ("POST","/",405),
                                          ("GET","/v1/problems?limit=101",400),
                                          ("GET","/missing",404), ("GET","/v1/meta",429)]:
                    conn = HTTPConnection(*server.server_address, timeout=2)
                    conn.request(method, url)
                    response = conn.getresponse()
                    self.assertEqual(response.status, code)
                    self.assertIsInstance(json.load(response), dict)
                    conn.close()
            finally:
                server.shutdown()
                worker.join()
