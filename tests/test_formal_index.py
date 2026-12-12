"""Offline checks for the path audit. No Git downloads or Lean execution."""
import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import formal_index as audit


PIN = "a" * 40
BASE = f"{audit.REPOSITORY}/blob/{PIN}/{audit.PREFIX}"


def entry(path, oid="1", mode="100644"):
    return f"{mode} blob {oid * 40}\t{path}\0".encode()


class FormalIndexTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dist = Path(folder.name)
        self.out = self.dist / "formal-index.json"

    def snapshot(self, rows, pin=PIN):
        meta = dict(schema=2, revision="b" * 40, total=len(rows),
                    active=sum(not row[0] for row in rows))
        data = dict(meta=meta, columns=["archived", "origin", "id", "formal"], rows=rows)
        raw = gzip.compress(audit.encode(data), mtime=0)
        (self.dist / "catalog.json.gz").write_bytes(raw)
        manifest = dict(**meta, sha256=audit.sha(raw), formalRevision=pin)
        (self.dist / "manifest.json").write_bytes(audit.encode(manifest))

    def test_catalog_columns_archives_and_shared_paths(self):
        url = BASE + "Test/%CE%B2.lean#L1"
        src = "data/catalog.json"
        self.snapshot([[True, src, "old", url.replace(PIN, "c" * 40)],
                       [False, src, "B", url], [False, src, "A", url + "0"],
                       [False, "other", "other", audit.REPOSITORY + ".invalid/B.lean"],
                       [False, src, "missing", ""]])
        info, links = audit.catalog(self.dist)
        self.assertEqual(links, {"Test/β.lean": ["A", "B"]})
        self.assertEqual(info["withoutFormalLink"], ["missing"])
        self.assertEqual(info["idPathSha256"], audit.sha(audit.encode(
            [["A", "Test/β.lean"], ["B", "Test/β.lean"]])))

    def test_catalog_and_link_integrity(self):
        row = [False, "data/catalog.json", "A", BASE + "Test/A.lean#L1"]
        self.snapshot([row])
        (self.dist / "catalog.json.gz").write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "hash mismatch"):
            audit.catalog(self.dist)
        self.snapshot([row, row])
        with self.assertRaisesRegex(ValueError, "duplicate ID"):
            audit.catalog(self.dist)
        for url in (row[3].replace(PIN, "b" * 40), BASE + "../A.lean#L1",
                    BASE + "X.lean#L0", BASE + "A%2FB.lean#L9", BASE + "A.txt#L9"):
            with self.subTest(url=url), self.assertRaisesRegex(ValueError, "formal link"):
                self.snapshot([row[:3] + [url]])
                audit.catalog(self.dist)
        with patch.object(audit, "git") as git, self.assertRaisesRegex(ValueError, "invalid"):
            audit.fetch("--untrusted")
        git.assert_not_called()

    def trees(self, extra=b"", license_bytes=b"license"):
        def read(repo, *args):
            if args[:2] == ("cat-file", "-t"):
                return b"commit\n"
            if args[0] == "rev-parse":
                return b"b" * 40 + b"\n"
            if args[:2] == ("cat-file", "blob"):
                return license_bytes
            self.assertEqual(args[:2], ("ls-tree", "-rz"))
            self.assertEqual(args[3:], ("--", "LICENSE", audit.PREFIX))
            first = args[2] == PIN
            return (entry("LICENSE") + entry("FormalConjectures/Notes.md")
                    + entry("FormalConjectures/T/Shared.lean", "1" if first else "2")
                    + entry("FormalConjectures/T/Same.lean")
                    + entry("FormalConjectures/T/" + ("Old" if first else "New") + ".lean")
                    + extra)

        with patch.object(audit, "git", read), patch.object(audit, "LICENSE_SHA256", audit.sha(b"license")):
            return audit.inventory(self.dist, PIN)

    def test_compare_exact_paths_and_blob_changes(self):
        links = {"T/Shared.lean": ["a", "b"], "T/Old.lean": ["old"], "T/same.lean": ["case"]}
        report = audit.compare({}, links, *self.trees())
        self.assertEqual(report["counts"], dict(
            linkedIds=4, linkedPaths=3, citedPaths=3, directPaths=3, linkedCitedPaths=2,
            linkedDirectPaths=1, unlinkedCitedPaths=1, unlinkedDirectPaths=2,
            changedLinkedPaths=1, changedLinkedIds=2))
        self.assertEqual(report["missingAtCited"], {"T/same.lean": ["case"]})
        self.assertEqual(report["missingAtDirect"], {"T/same.lean": ["case"], "T/Old.lean": ["old"]})
        self.assertEqual(report["files"]["linked"]["changed"], ["T/Shared.lean"])
        self.assertEqual(report["files"]["unlinked"]["directOnly"], ["T/New.lean"])

    def test_tree_safety(self):
        with self.assertRaisesRegex(ValueError, "license"):
            self.trees(license_bytes=b"different license")
        with self.assertRaisesRegex(ValueError, "regular file"):
            self.trees(extra=entry("FormalConjectures/Link.lean", mode="120000"))
        with self.assertRaisesRegex(ValueError, "invalid Lean path"):
            self.trees(extra=entry("FormalConjectures/../Invalid.lean"))

    def test_reuse_recomputes_links_and_rejects_stale_or_damaged_inventory(self):
        upstream = self.trees()
        old = audit.compare({}, {}, *upstream)
        self.out.write_bytes(audit.encode(old))
        with patch.object(audit, "git", side_effect=AssertionError("unexpected Git call")):
            cached = audit.reuse(self.out, PIN)
        links = {"T/New.lean": ["new"]}
        self.assertEqual(audit.compare({}, links, *cached), audit.compare({}, links, *upstream))
        with self.assertRaisesRegex(ValueError, "pins changed"):
            audit.reuse(self.out, "f" * 40)
        old["files"]["unlinked"]["same"].clear()
        self.out.write_bytes(audit.encode(old))
        with self.assertRaisesRegex(ValueError, "invalid cached inventory"):
            audit.reuse(self.out, PIN)

    def test_published_audit_replays_offline(self):
        out = audit.DIST / "formal-index.json"
        info, links = audit.catalog(audit.DIST)
        report = audit.compare(info, links, *audit.reuse(out, info["formalRevision"]))
        self.assertEqual(audit.sha(out.read_bytes()), audit.sha(audit.encode(report) + b"\n"))
