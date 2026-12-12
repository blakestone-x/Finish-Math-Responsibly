import json
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

from tools import api


def fixture():
    row = dict(id="A.x", title="Example", source="Test", status="open", fields=["Algebra"],
               authors=["Author"], url="https://example.org", evidence=[], references=[],
               formal=None, proof=None, parent="")
    catalog = dict(meta=dict(revision="abc"), columns=list(row),
                   rows=[list(row.values()), list(dict(row, id="B", parent="A.x").values())])
    events = [dict(problem="A.x", kind="request", summary="Resolve lemma", url="test"),
              dict(problem="A.x", kind="close", summary="Resolved", parent="test")]
    return api.Index(catalog, dict(verified=[], claims=[]), {"A.x":dict(statement="All groups")},
                     {"events":events})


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
