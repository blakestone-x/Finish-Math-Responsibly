"""Offline replay of per-edit digests from a synthetic math archive."""
from hashlib import sha256
import json
import os
import shutil
import subprocess
import sys
import unittest

from tools import math_feed as feed

if __package__:
    from . import test_math_feed
else:
    import test_math_feed


def blob(data):
    return [sha256(data).hexdigest(), len(data)]


def event(commit, data):
    digest, size = (None, None) if data is None else blob(data)
    return dict(commit=commit, deleted=data is None, sha256=digest, size=size)


class MathVersionTests(unittest.TestCase):
    def setUp(self):
        # Reuse the offline Git fixture without inheriting its test cases.
        self.fixture = test_math_feed.MathFeedTests()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()

    def history_cli(self, path):
        return subprocess.run(
            [sys.executable, "-IB", str(test_math_feed.ROOT / "tools/math_feed.py"),
             "--history", path, "--dist", str(self.fixture.dist)],
            cwd=self.fixture.dist, env={**os.environ, "PATH": ""}, capture_output=True)

    def test_no_prior_versions_still_has_an_empty_pinned_map(self):
        f = self.fixture
        meta = feed.publish(f.repo, f.dist)
        body = f.read()
        self.assertEqual(body["priorVersions"], {})
        self.assertEqual(meta["priorVersionsSha256"], sha256(b"{}\n").hexdigest())
        self.assertEqual(feed.file_history(body, "README.md"), [event(f.initial, b"# Overview\n")])

    def test_compare_two_saved_editions_without_git(self):
        f = self.fixture
        feed.publish(f.repo, f.dist)
        old = shutil.copytree(f.dist, f.dist.parent / "old")
        f.write("README.md", b"Updated")
        f.commit("Revise overview")
        feed.publish(f.repo, f.dist)
        command = [sys.executable, "-I", str(test_math_feed.ROOT / "tools/math_feed.py"), "--check"]
        for current, previous, expected in [(f.dist, old, True), (old, f.dist, False)]:
            result = subprocess.run(command + ["--dist", str(current), "--previous", str(previous)],
                                    capture_output=True, env={**os.environ, "PATH": ""})
            self.assertEqual(result.returncode == 0, expected, result.stderr)

    def test_archived_then_restored_file_keeps_every_edit_in_commit_order(self):
        f = self.fixture
        path = "notes/β #1.pdf"
        first, second = b"%PDF-1.7\n\x00\xff", b""
        f.write(path, first)
        added = f.commit("Add binary")
        f.write(path, second)
        changed = f.commit("Replace with an empty file")
        (f.repo / path).unlink()
        removed = f.commit("Remove before polling")
        feed.publish(f.repo, f.dist)
        body = f.read()
        archived = [event(removed, None), event(changed, second), event(added, first)]
        self.assertEqual(body["priorVersions"], {path: [blob(first)]})
        self.assertEqual(feed.file_history(body, path), archived)

        f.write(path, b"restored")
        restored = f.commit("Restore with new bytes")
        f.write("README.md", b"# Another change\n")
        f.commit("Unrelated edit")
        f.write(path, first)
        tip = f.commit("Revert to the original bytes")
        meta = feed.publish(f.repo, f.dist)
        body = f.read()
        versions = {path: [blob(b"restored"), blob(second), blob(first)],
                    "README.md": [blob(b"# Overview\n")]}
        self.assertEqual(body["priorVersions"], versions)
        self.assertEqual(meta["priorVersionsSha256"], sha256(feed.encode(versions)).hexdigest())
        expected = [event(tip, first), event(restored, b"restored"), *archived]
        self.assertEqual(feed.file_history(body, path), expected)
        (f.dist / "catalog.json.gz").unlink()
        result = self.history_cli(path)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), expected)

    def test_legacy_archived_path_exposes_only_last_known_bytes_until_rebuilt(self):
        f = self.fixture
        path = "README.md"
        f.write(path, b"# Updated\n")
        changed = f.commit("Revise")
        (f.repo / path).unlink()
        removed = f.commit("Remove")
        meta = feed.publish(f.repo, f.dist)
        body = f.read()
        del body["priorVersions"]
        del meta["priorVersionsSha256"]
        f.repack(body, meta)
        self.assertEqual(feed.check(f.dist), meta)
        expected = [event(removed, None), event(changed, b"# Updated\n"),
                    dict(commit=f.initial, deleted=False, sha256=None, size=None)]
        self.assertEqual(feed.file_history(body, path), expected)
        result = self.history_cli(path)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), expected)
        self.assertEqual(feed.catalog_status(f.dist), "rebuild")
        feed.publish(f.repo, f.dist)
        self.assertEqual(feed.catalog_status(f.dist), "current")
        expected[-1] = event(f.initial, b"# Overview\n")
        self.assertEqual(feed.file_history(f.read(), path), expected)

    def test_missing_or_mismatched_pin_cannot_pass_as_legacy(self):
        f = self.fixture
        meta = feed.publish(f.repo, f.dist)
        body = f.read()
        data, manifest = body.copy(), meta.copy()
        del data["priorVersions"]
        del manifest["priorVersionsSha256"]
        f.repack(data, meta)
        with self.assertRaises(ValueError):
            feed.check(f.dist)
        f.repack(body, manifest)
        with self.assertRaises(ValueError):
            feed.check(f.dist)
        meta["priorVersionsSha256"] = "0" * 64
        f.repack(body, meta)
        with self.assertRaises(ValueError):
            feed.check(f.dist)
        result = self.history_cli("README.md")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"")

    def test_invalid_versions_rejected_even_with_both_digests_recomputed(self):
        f = self.fixture
        path = "README.md"
        f.write(path, b"# Updated\n")
        f.commit("Revise")
        meta = feed.publish(f.repo, f.dist)
        body = f.read()
        pair = blob(b"# Overview\n")
        digest, size = pair
        invalid = [None, [], {}, {path: []}, {path: [pair, pair]},
                   {path: [pair], "missing": [pair]}, {path: [pair], "LICENSE": []},
                   {path: None}, {path: [None]}, {path: [pair[:1]]}, {path: [[*pair, 0]]}]
        invalid.extend({path: [[bad, size]]}
                       for bad in (None, "g" * 64, digest.upper(), digest[:-1]))
        invalid.extend({path: [[digest, bad]]} for bad in (None, True, 1.0, -1, (110 << 20) + 1))
        for versions in invalid:
            with self.subTest(versions=versions):
                body["priorVersions"] = versions
                meta["priorVersionsSha256"] = sha256(feed.encode(versions)).hexdigest()
                f.repack(body, meta)
                with self.assertRaises(ValueError):
                    feed.check(f.dist)

    def test_consecutive_deletions_without_a_restore_are_rejected(self):
        f = self.fixture
        f.write("other.md", b"# Another note\n")
        f.commit("Unrelated edit")
        (f.repo / "README.md").unlink()
        f.commit("Remove overview")
        meta = feed.publish(f.repo, f.dist)
        body = f.read()
        entry = next(row for row in body["files"] if row[0] == "README.md")
        entry[3] = [-1, -2, 2]
        f.repack(body, meta)
        with self.assertRaises(ValueError):
            feed.check(f.dist)

    def test_unknown_path_fails_without_changing_the_pair(self):
        f = self.fixture
        feed.publish(f.repo, f.dist)
        before = f.snapshot()
        with self.assertRaises(ValueError):
            feed.file_history(f.read(), "missing.md")
        result = self.history_cli("missing.md")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"")
        self.assertEqual(f.snapshot(), before)
