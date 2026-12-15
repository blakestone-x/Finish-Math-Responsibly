"""Offline statement targets use exact catalog IDs and path-specific archive evidence."""
import gzip
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import api, audit, math_feed, sync
from tools.scope_pins import Pins

if __package__:
    from .test_math_continuity import edition
else:
    from test_math_continuity import edition


class PublishedPinsTests(unittest.TestCase):
    def test_published_historical_bytes_and_compressed_digests(self):
        dist = Path(__file__).resolve().parents[1] / "dist"
        path = "201-avoiding-ascent-sequences/README.md"
        first = "36a249cb5e78a6c9c22d5414767563377b2e1f8d"
        second = "f71c9c8db7908b6d348fa1bafada609549d35b9f"
        with (patch.object(audit, "snapshot", wraps=audit.snapshot) as catalog,
              patch.object(math_feed, "read_pair", wraps=math_feed.read_pair) as feed):
            pins = Pins(dist, "arxiv-2109.09928", path)
            self.assertEqual(pins.edit(first), dict(
                path=path, commit=first, size=3481,
                sha256="c827ab3dc8fd15671fb9d6c585952a8d7cfa74644eecb72ad038f311a85d2ffa"))
            self.assertLess(pins.order(first), pins.order(second))
            catalog.assert_called_once_with(dist)
            feed.assert_called_once_with(dist)
        self.assertEqual(pins.catalog_sha256, sha256((dist / "catalog.json.gz").read_bytes()).hexdigest())
        self.assertEqual(pins.feed_sha256, sha256((dist / math_feed.BODY).read_bytes()).hexdigest())


class ScopePinsTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dist = Path(temp.name)
        self.write_catalog()
        self.feed = edition()
        self.commits = [row[0] for row in self.feed["commits"]]
        self.feed["commits"][0][1] = 0  # The newest commit has the earliest timestamp.
        self.write_feed()

    def write_catalog(self, **updates):
        revision = "a" * 40
        row = ["id", "Title", "Source", [], "open", "", [], "", None, False, [], [], "",
               "data/catalog.json", "https://example.org/metadata", "open", "", [], False, [], revision, []]
        for key, value in updates.items():
            row[sync.COLUMNS.index(key)] = value
        meta = dict(schema=2, revision=revision, total=1, counts={row[4]: 1})
        raw = gzip.compress(sync.encode(dict(meta=meta, columns=sync.COLUMNS, rows=[row])))
        journal = sync.encode(dict(revision=revision, changes=[]))
        (self.dist / "catalog.json.gz").write_bytes(raw)
        (self.dist / "changes.json").write_bytes(journal)
        (self.dist / "manifest.json").write_bytes(sync.encode(
            dict(meta, sha256=sync.sha(raw), changesHash=sync.sha(journal))))

    def write_feed(self):
        raw = gzip.compress(math_feed.encode(self.feed))
        (self.dist / math_feed.BODY).write_bytes(raw)
        (self.dist / math_feed.MANIFEST).write_bytes(math_feed.encode(math_feed.manifest(self.feed, raw)))

    def test_only_target_fields_are_pinned(self):
        pid = "id.variants.part"
        self.write_catalog(id=pid, archived=True, variant=True, parent="id")
        before = Pins(self.dist, pid, "paper.md")
        self.assertEqual(before.target, dict(problem=pid, url="", formal="", parent="id", variant=True,
                                             archived=True, recommendedReference="https://example.org/metadata",
                                             sourceMismatch=False))
        self.write_catalog(id=pid, archived=True, variant=True, parent="id", status="reported")
        after = Pins(self.dist, pid, "paper.md")
        self.assertEqual(before.target, after.target)
        self.assertNotEqual(before.catalog_sha256, after.catalog_sha256)

    def test_correction_retains_imported_reference(self):
        pid = "GoldbachConjecture.goldbach"
        self.write_catalog(id=pid, url=api.TWIN_ANCHOR)
        target = Pins(self.dist, pid, "paper.md").target
        self.assertEqual(target["url"], api.TWIN_ANCHOR)
        self.assertEqual(target["recommendedReference"], "https://arxiv.org/abs/1312.7748v1")
        self.assertIs(target["sourceMismatch"], True)

    def test_clocks_deletions_unrelated_edits_and_archived_paths(self):
        latest, deletion, second, unrelated, first = self.commits
        pins = Pins(self.dist, "id", "paper.md")
        self.assertLess(pins.order(first), pins.order(second))
        self.assertLess(pins.order(second), pins.order(latest))
        self.assertEqual(pins.edit(second)["sha256"], sha256(b"second").hexdigest())
        for invalid in (deletion, unrelated, latest[:12], "f" * 40, None, []):
            with self.subTest(commit=invalid):
                for lookup in (pins.edit, pins.order):
                    with self.assertRaises(ValueError):
                        lookup(invalid)
        archived = Pins(self.dist, "id", "archive.md")
        self.assertEqual(archived.edit(second)["sha256"], sha256(b"archive").hexdigest())
        with self.assertRaises(ValueError):
            archived.edit(latest)

    def test_legacy_prior_edits_never_inherit_latest_bytes(self):
        del self.feed["priorVersions"]
        self.write_feed()
        pins = Pins(self.dist, "id", "paper.md")
        self.assertEqual(pins.edit(self.commits[0])["sha256"], sha256(b"latest").hexdigest())
        with self.assertRaisesRegex(ValueError, "digest"):
            pins.edit(self.commits[-1])

    def test_unknown_ids_invalid_paths_and_malformed_targets(self):
        for path in ("", "../paper.md", "/paper.md", r"dir\paper.md", "./paper.md", "Paper.md", None):
            with self.subTest(path=path), self.assertRaises(ValueError):
                Pins(self.dist, "id", path)
        with self.assertRaises(ValueError):
            Pins(self.dist, "ID", "paper.md")
        for key, bad in (("variant", 0), ("archived", 1), ("url", "file:///bad"), ("formal", None),
                         ("metadataUrl", ""), ("parent", [])):
            self.write_catalog(**{key: bad})
            with self.subTest(key=key), self.assertRaises(ValueError):
                Pins(self.dist, "id", "paper.md")

    def test_corrupt_inputs_are_rejected(self):
        for name in ("catalog.json.gz", "manifest.json", "changes.json", math_feed.BODY, math_feed.MANIFEST):
            path = self.dist / name
            raw = path.read_bytes()
            path.write_bytes(b"{}")
            with self.subTest(name=name), self.assertRaises(ValueError):
                Pins(self.dist, "id", "paper.md")
            path.write_bytes(raw)
