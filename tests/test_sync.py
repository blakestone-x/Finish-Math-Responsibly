import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from tools.sync import select_status, new_problems, valid_url, build_index, COLUMNS, load, load_relations, encode, sha, reconcile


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

    def test_registry_identity_and_relations(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "records"
            record = dict(id="fmr-1", issue=1, title="Test", authors=["Author"],
                          ref="https://example.org", fields=["Algebra"])
            for bad in ({}, [record, record], [dict(record, id="fmr-2")]):
                path.write_text(json.dumps(bad))
                with self.assertRaises(ValueError):
                    list(new_problems(path))
            relation = dict(id="left", type="variant-of", target="right", evidence=record["ref"])
            path.write_text(json.dumps([relation]))
            self.assertEqual(load_relations(path)["right"], [["has-variant", "left", record["ref"]]])
            for bad in ([relation, relation], [dict(relation, target="left")],
                        [dict(relation, type="solved")], [dict(relation, evidence="javascript:0")]):
                path.write_text(json.dumps(bad))
                with self.assertRaises(ValueError):
                    load_relations(path)
        load_relations(Path("registry/aliases.json"))

    def test_archive_restore_and_history_integrity(self):
        with TemporaryDirectory() as d:
            out = Path(d)
            rows = [["a", "A", "S", [], "open", "", [], "", None, False, [], [], "",
                     "data/catalog.json", "https://example.org", "open", "", [], False, [], "a"*40, []]]
            meta = dict(inputs={"test": 1}, duplicates=0)
            empty = dict(meta, inputs={"test": 0})
            build_index(rows, meta, "a"*40, out)
            saved = build_index([], empty, "b"*40, out)
            self.assertTrue(saved[0][18])
            self.assertEqual(saved[0][20], "a"*40)
            self.assertEqual(load(out / "manifest.json")["sources"]["S"]["archived"], 1)
            build_index([], empty, "c"*40, out)
            build_index(rows, meta, "d"*40, out)
            history = load(out / "changes.json")["history"]
            self.assertEqual([e["changes"] for e in history], [[["a","open",None]], [["a",None,"open"]]])
            (out / "changes.json").write_text("{}")
            with self.assertRaises(ValueError):
                build_index(rows, meta, "d"*40, out)

    def test_schema_one_migration(self):
        with TemporaryDirectory() as d:
            out = Path(d)
            previous = [["a", "A", "S", [], "open", "", [], "", None, False, [], [], ""],
                        ["b", "B", "S", [], "known", "", [], "", None, False, [], [], ""]]
            header = dict(schema=1, revision="a"*40, total=2)
            payload = gzip.compress(encode(dict(meta=header, columns=COLUMNS[:13], rows=previous)))
            (out / "catalog.json.gz").write_bytes(payload)
            (out / "manifest.json").write_bytes(encode(dict(header, sha256=sha(payload))))
            current = [previous[0] + ["data/catalog.json", "", "open", "", [], False, [], "b"*40, []]]
            result = build_index(current, dict(inputs={"test":1}, duplicates=0), "b"*40, out)
            self.assertEqual(result[1][20], "a"*40)
            self.assertEqual(load(out / "changes.json")["changes"], [["b","known",None]])

    def test_source_merge_and_reproducibility(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            def write(name, data):
                path = root / name
                path.parent.mkdir(exist_ok=True, parents=True)
                raw = encode(data)
                path.write_bytes(gzip.compress(raw) if name.endswith(".gz") else raw)
            base = dict(id="P", title="P", kind="open", source="Test", erdosState="proved")
            variant = dict(base, id="P.variants.case")
            write("data/catalog.json", dict(meta=dict(total=2, upstreamCommit="f"*40),
                                            problems=[base, variant]))
            write("data/extra.json", dict(meta=dict(total=0), problems=[]))
            write("data/extra2.json", dict(meta=dict(total=1), sources=["MathOverflow"],
                                           rows=[["mo-1","Q",0,[],"","https://example.org",[]]]))
            write("data/extra3.json.gz", dict(meta=dict(total=1), rows=[
                [1,"Q",[],[],0,0,0,"","Author",""]]))
            write("data/statements.json", {})
            write("content/open_review.json", {"confirmed":{"P":{}}})
            write("content/community_review.json", {"flagged":{"P":{}}})
            write("data/settled_elsewhere.json", {"entries":{}})
            write("data/settled_elsewhere/a.json", {"entries":{}})
            write("data/status_overrides.json", {"entries":[]})
            write("registry/problems.json", [])
            rev = "a"*40
            rows, meta = reconcile(root, rev, {"other"}, root / "registry/problems.json")
            self.assertEqual([r[4] for r in rows], ["flagged", "open", "unassessed"])
            self.assertIn("Statement both flagged and approved", rows[0][17])
            self.assertEqual(rows[1][16], "P")
            self.assertEqual(rows[2][6], ["Author"])
            self.assertEqual(rows[2][19], ["data/extra3.json.gz"])
            self.assertIn(rev, rows[2][14])
            self.assertEqual(meta["unmatchedProofs"], ["other"])
            for name in ("a", "b"):
                build_index(rows, meta, rev, root / name, "2026-01-01T00:00:00Z")
            for file in ("manifest.json", "catalog.json.gz", "changes.json"):
                self.assertEqual((root / "a" / file).read_bytes(), (root / "b" / file).read_bytes())
