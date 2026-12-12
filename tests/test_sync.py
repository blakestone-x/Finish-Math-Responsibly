from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from tools.sync import select_status, new_problems, valid_url, build_index, COLUMNS, load


class IndexSafety(unittest.TestCase):
    def test_distinguish_review_paths(self):
        p = {"kind":"open"}
        for tags, proof, expected in [
            ([], False, "open"), ([], True, "pending"), (["checked"], True, "pending"),
            (["confirmed"], True, "reported"), (["confirmed"], False, "pending"),
            (["confirmed", "flagged"], True, "flagged"), (["confirmed", "known"], True, "known"),
            (["confirmed", "elsewhere"], True, "pending"), (["solved"], False, "known"),
            (["claimed"], True, "claimed"), (["claimed", "solved"], True, "claimed"),
        ]:
            self.assertEqual(select_status(p, tags, proof), expected)

    def test_unassessed_does_not_become_open(self):
        self.assertEqual(select_status({"kind":"unformalized"}, set(), False), "unassessed")
        self.assertEqual(select_status({"kind":"warmup"}, set(), True), "exercise")
        self.assertEqual(select_status({"kind":"known"}, set(), True), "known")

    def test_bad_links(self):
        for v in [None, "javascript:alert(1)", "https://ex.com@foo.test", "//example.com", "data:text/plain,hello"]:
            self.assertFalse(valid_url(v))

    def test_community_inputs(self):
        list(new_problems(Path("registry/problems.json")))
        with TemporaryDirectory() as folder:
            file = Path(folder) / "records"
            record = dict(id="fmr-32", title="Example", fields=["Topology"], ref="https://example.org",
                          authors=["Example"], issue=32)
            file.write_text(json.dumps([record]))
            self.assertEqual(list(new_problems(file))[0]["kind"], "unformalized")
            file.write_text(json.dumps([dict(record, status="verified")]))
            with self.assertRaises(ValueError):
                list(new_problems(file))

    def test_preserve_last_good_snapshot(self):
        with TemporaryDirectory() as d:
            target = Path(d)
            meta = dict(inputs={"test": 10}, duplicates=0, communityHash="hash")
            rows = [[str(i), "title", "source", [], "open"] + [""]*(len(COLUMNS)-5) for i in range(10)]
            build_index(rows, meta, "a"*40, target)
            with self.assertRaises(ValueError):
                build_index(rows[:1], dict(meta, inputs={"test": 1}), "b"*40, target)
            self.assertEqual(load(target / "manifest.json")["total"], 10)
            rows[2][4] = "pending"
            build_index(rows, meta, "c"*40, target)
            self.assertEqual(load(target / "changes.json")["changes"], [["2","open","pending"]])
