"""Offline regression tests for the public math archive and its poll history."""
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from tools import math_feed as feed


ROOT = Path(__file__).resolve().parents[1]
NOTICE = ROOT / "notices/math-APACHE-2.0.txt"


class CommittedEditionTests(unittest.TestCase):
    def test_offline_replay_needs_only_the_two_distribution_files(self):
        with TemporaryDirectory() as folder:
            for name in (feed.BODY, feed.MANIFEST):
                shutil.copyfile(ROOT / "dist" / name, Path(folder) / name)
            result = subprocess.check_output(
                [sys.executable, "-IB", str(ROOT / "tools/math_feed.py"), "--check", "--dist", "."],
                cwd=folder, env={**os.environ, "PATH": ""})
            meta = json.loads(result)
            self.assertEqual(meta, json.loads((Path(folder) / feed.MANIFEST).read_bytes()))
            self.assertEqual(meta["source"], "blakestone-x/math")
            self.assertGreater(meta["counts"]["active"], 0)
            self.assertEqual(sha256(NOTICE.read_bytes()).hexdigest(), feed.LICENSE_HASH)


class MathFeedTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name) / "source"
        self.dist = Path(temp.name) / "dist"
        self.repo.mkdir()
        self.dist.mkdir()
        self.git("init", "-q", "--initial-branch=main", "--object-format=sha1")
        shutil.copyfile(NOTICE, self.repo / "LICENSE")
        self.write("README.md", b"# Overview\n")
        self.write("A000033/README.md", b"# Divisors\n\nA partial result.\n")
        self.initial = self.commit("Initial research")
        self.catalog("oeis-a000033")

    def catalog(self, *ids):
        catalog = {"columns": ["title", "id"], "rows": [["Title", key] for key in ids]}
        (self.dist / "catalog.json.gz").write_bytes(gzip.compress(json.dumps(catalog).encode()))

    def repack(self, body, meta):
        raw = gzip.compress(feed.encode(body), mtime=0)
        meta.update(sha256=sha256(raw).hexdigest(), size=len(raw))
        (self.dist / feed.BODY).write_bytes(raw)
        (self.dist / feed.MANIFEST).write_bytes(feed.encode(meta))

    def cli_status(self):
        return subprocess.check_output(
            [sys.executable, "-IB", str(ROOT / "tools/math_feed.py"), "--catalog-status",
             "--dist", str(self.dist)], env={**os.environ, "PATH": ""}, text=True).strip()

    def git(self, *args):
        return subprocess.check_output([
            "git", "-C", str(self.repo), "-c", "user.name=Fixture", "-c", "user.email=test@example.org",
            "-c", "commit.gpgSign=false", "-c", "core.autocrlf=false", "-c", "core.hooksPath=/dev/null",
            *args]).decode().strip()

    def write(self, path, data):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def snapshot(self):
        return [(self.dist / name).read_bytes() for name in (feed.MANIFEST, feed.BODY)]

    def read(self):
        with gzip.open(self.dist / feed.BODY, "rt", encoding="utf-8") as stream:
            return json.load(stream)

    def assert_refused(self, message):
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, message):
            feed.publish(self.repo, self.dist)
        self.assertEqual(self.snapshot(), before)

    def test_repeated_polls_are_byte_identical_and_only_index_committed_files(self):
        pdf = b"%PDF-1.7\n\x00\xff"
        self.write("attachments/sub/Paper #1.pdf", pdf)
        self.write("A000033/Proof.lean", b"-- A synthetic source\n")
        self.write("A000033/Proof.tex", b"\\title{A short proof}\n")
        tip = self.commit("Add sources and manuscript")
        self.write("README.md", b"# Uncommitted changes")
        self.write("draft.txt", b"Not in Git")
        bare = self.repo.parent / "source.git"
        self.git("clone", "-q", "--bare", str(self.repo), str(bare))
        meta = feed.publish(self.repo, self.dist)
        first = self.snapshot()
        self.assertEqual(feed.publish(bare, self.dist), meta)
        self.assertEqual(self.snapshot(), first)
        self.assertEqual(feed.check(self.dist), meta)
        self.assertEqual(meta["revision"], tip)
        self.assertEqual(meta["counts"], dict(active=6, archived=0, folders=2, commits=2,
                                              pdf=1, lean=1, linkedFolders=1))
        body = self.read()
        files = {row[0]: row for row in body["files"]}
        self.assertNotIn("draft.txt", files)
        self.assertEqual(files["README.md"][4], "Overview")
        self.assertEqual(files["A000033/Proof.tex"][4], "A short proof")
        self.assertEqual(files["attachments/sub/Paper #1.pdf"][1:3], [sha256(pdf).hexdigest(), len(pdf)])
        cards = {row["folder"]: row for row in body["cards"]}
        self.assertEqual(cards["A000033"]["related"], ["oeis-a000033"])
        self.assertIsNone(cards["attachments"]["entry"])

    def test_catalog_change_relinks_unchanged_source_without_rewriting_history(self):
        self.catalog("erdos-1")
        feed.publish(self.repo, self.dist)
        old = self.read()
        self.assertFalse(any(c["related"] for c in old["cards"]))
        self.catalog("oeis-a000033", "erdos-1")
        before = self.snapshot()
        self.assertEqual(feed.catalog_status(self.dist), "rebuild")
        self.assertEqual(self.cli_status(), "rebuild")
        self.assertEqual(self.snapshot(), before)
        meta = feed.publish(self.repo, self.dist)
        new = self.read()
        for field in ("revision", "commits", "files"):
            self.assertEqual(new[field], old[field])
        card = next(c for c in new["cards"] if c["folder"] == "A000033")
        self.assertEqual(card["related"], ["oeis-a000033"])
        expected = sha256(feed.encode(["erdos-1", "oeis-a000033"])).hexdigest()
        self.assertEqual(new["catalogIdsSha256"], expected)
        self.assertEqual(meta["catalogIdsSha256"], expected)
        self.catalog("erdos-1", "oeis-a000033")
        self.assertEqual(feed.catalog_status(self.dist), "current")
        self.assertEqual(self.cli_status(), "current")
        self.assertEqual(feed.publish(self.repo, self.dist), meta)
        self.catalog("erdos-1")
        self.assertEqual(feed.catalog_status(self.dist), "rebuild")
        self.assertEqual(feed.publish(self.repo, self.dist)["counts"]["linkedFolders"], 0)

    def test_legacy_pair_remains_readable_and_requests_one_rebuild(self):
        meta = feed.publish(self.repo, self.dist)
        body = self.read()
        del body["catalogIdsSha256"]
        del meta["catalogIdsSha256"]
        self.repack(body, meta)
        self.assertEqual(feed.check(self.dist), meta)
        self.assertEqual(feed.catalog_status(self.dist), "rebuild")
        self.assertEqual(feed.publish(self.repo, self.dist)["revision"], self.initial)
        self.assertEqual(feed.catalog_status(self.dist), "current")

    def test_invalid_or_inconsistent_catalog_fingerprint_is_not_legacy(self):
        meta = feed.publish(self.repo, self.dist)
        body = self.read()
        for invalid in ("bad", "", None):
            with self.subTest(invalid=invalid):
                meta["catalogIdsSha256"] = body["catalogIdsSha256"] = invalid
                self.repack(body, meta)
                with self.assertRaises(ValueError):
                    feed.check(self.dist)
        del body["catalogIdsSha256"]
        meta["catalogIdsSha256"] = "0" * 64
        self.repack(body, meta)
        with self.assertRaises(ValueError):
            feed.check(self.dist)

    def test_invalid_catalog_ids_cannot_mask_drift_or_replace_the_feed(self):
        feed.publish(self.repo, self.dist)
        before = self.snapshot()
        for ids in (("oeis-a000033", "oeis-a000033"), (), (" ",), (" padded",), (None,)):
            with self.subTest(ids=ids):
                self.catalog(*ids)
                with self.assertRaises(ValueError):
                    feed.catalog_status(self.dist)
                with self.assertRaises(ValueError):
                    feed.publish(self.repo, self.dist)
                self.assertEqual(self.snapshot(), before)

    def test_stale_catalog_manifest_is_an_error_even_if_ids_match(self):
        feed.publish(self.repo, self.dist)
        (self.dist / "manifest.json").write_bytes(feed.encode({"sha256": "0" * 64}))
        with self.assertRaisesRegex(ValueError, "Catalog SHA-256"):
            feed.catalog_status(self.dist)
        self.assert_refused("Catalog SHA-256")

    def test_bad_links_rejected_even_after_recomputing_archive_digest(self):
        meta = feed.publish(self.repo, self.dist)
        body = self.read()
        card = next(c for c in body["cards"] if c["folder"] == "A000033")
        for links in ([""], ["oeis-a000033", "oeis-a000033"]):
            with self.subTest(links=links):
                card["related"] = links
                self.repack(body, meta)
                with self.assertRaises(ValueError):
                    feed.check(self.dist)
        card["related"] = ["oeis-a000034"]
        self.repack(body, meta)
        self.assertEqual(feed.check(self.dist), meta)
        with self.assertRaises(ValueError):
            feed.catalog_status(self.dist)

    def test_edits_removals_between_polls_and_later_restoration(self):
        feed.publish(self.repo, self.dist)
        old = "A000033/README.md"
        brief = "notes/short-lived.md"
        amended = b"# Corrected result\n\nRevised.\n"
        self.write(old, amended)
        self.write(brief, b"# A temporary note\n")
        change = self.commit("Amend and add a note")
        (self.repo / old).unlink()
        (self.repo / brief).unlink()
        removal = self.commit("Remove both before the next poll")
        meta = feed.publish(self.repo, self.dist)
        self.assertEqual(meta["counts"]["archived"], 2)
        self.assertEqual(meta["counts"]["folders"], 0)
        files = {row[0]: row for row in self.read()["files"]}
        self.assertEqual(files[old][1:], [sha256(amended).hexdigest(), len(amended),
                                          [-1, 1, 2], "Corrected result"])
        self.assertEqual(files[brief][3], [-1, 1])
        self.write("notes/new.md", b"# Another note\n")
        addition = self.commit("Add a different note")
        self.assertEqual(feed.publish(self.repo, self.dist)["counts"]["archived"], 2)
        self.write(old, b"# Restored\n")
        restored = self.commit("Restore the first project")
        meta = feed.publish(self.repo, self.dist)
        self.assertEqual(meta["counts"]["archived"], 1)
        body = self.read()
        self.assertEqual([row[0] for row in body["commits"]],
                         [restored, addition, removal, change, self.initial])
        files = {row[0]: row for row in body["files"]}
        self.assertEqual(files[old][3:], [[0, -3, 3, 4], "Restored"])
        self.assertEqual(files[brief][3:], [[-3, 3], "A temporary note"])

    def test_first_parent_merge_indexes_only_what_reached_main(self):
        feed.publish(self.repo, self.dist)
        self.git("switch", "-qc", "work")
        self.write("private-draft.md", b"# Not merged\n")
        self.commit("Draft on a side branch")
        (self.repo / "private-draft.md").unlink()
        self.write("final.md", b"# Merged note\n")
        self.commit("Retain final version only")
        self.git("switch", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "Merge work", "work")
        meta = feed.publish(self.repo, self.dist)
        self.assertEqual(meta["counts"]["commits"], 2)
        files = {row[0]: row for row in self.read()["files"]}
        self.assertNotIn("private-draft.md", files)
        self.assertEqual(files["final.md"][3], [0])

    def test_divergent_and_shallow_repositories_leave_prior_edition_intact(self):
        self.write("paper.md", b"# First paper\n")
        self.commit("Publish")
        feed.publish(self.repo, self.dist)
        shallow = self.repo.parent / "shallow.git"
        self.git("clone", "-q", "--bare", "--depth=1", self.repo.as_uri(), str(shallow))
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, "shallow"):
            feed.publish(shallow, self.dist)
        self.assertEqual(before, self.snapshot())
        self.git("switch", "-qc", "replacement", self.initial)
        self.write("paper.md", b"# Alternate history\n")
        self.commit("Diverge from the common base")
        self.git("branch", "-f", "main", "HEAD")
        self.catalog("erdos-1")
        self.assertEqual(feed.catalog_status(self.dist), "rebuild")
        self.assert_refused("diverged")

    def test_changed_or_missing_license_preserves_last_good_edition(self):
        feed.publish(self.repo, self.dist)
        self.write("LICENSE", b"Different license\n")
        self.commit("Replace license")
        self.assert_refused("license")
        (self.repo / "LICENSE").unlink()
        self.commit("Delete license")
        self.assert_refused("license")

    def test_symlink_is_rejected_even_when_removed_between_polls(self):
        feed.publish(self.repo, self.dist)
        link = self.repo / "alias.md"
        link.symlink_to("README.md")
        self.commit("Add symbolic link")
        self.assert_refused("Unsupported")
        link.unlink()
        self.commit("Remove symbolic link")
        self.assert_refused("Unsupported")

    def test_control_character_in_git_path_is_rejected(self):
        feed.publish(self.repo, self.dist)
        self.write("notes/bad\nname.md", b"# Two lines\n")
        self.commit("Invalid path")
        self.assert_refused("path")

    def test_tampered_body_and_manifest_are_not_silently_replaced(self):
        meta = feed.publish(self.repo, self.dist)
        body = self.dist / feed.BODY
        original = body.read_bytes()
        body.write_bytes(original + b"unexpected")
        self.assert_refused("digest")
        body.write_bytes(original)
        meta["counts"]["active"] += 1
        (self.dist / feed.MANIFEST).write_bytes(feed.encode(meta))
        self.assert_refused("manifest")

    def test_recomputed_digest_cannot_bypass_path_and_history_validation(self):
        meta = feed.publish(self.repo, self.dist)
        body = self.read()
        entry = next(row for row in body["files"] if row[0] == "A000033/README.md")
        for path, edits in [("../bad.md", [0]), ("A000033/../bad.md", [0]), ("/absolute", [0]),
                            (r"notes\bad.md", [0]), ("A000033/README.md", [0, 0]),
                            ("A000033/README.md", [1]), ("A000033/README.md", [-1])]:
            with self.subTest(path=path, edits=edits):
                entry[0], entry[3] = path, edits
                self.repack(body, meta)
                with self.assertRaisesRegex(ValueError, "Invalid (file|edits|change)"):
                    feed.check(self.dist)
