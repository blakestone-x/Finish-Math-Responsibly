"""Continuity between independently valid editions of the math archive."""
import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import math_feed as feed


def version(data):
    return [feed.sha(data), len(data)]


def edition(advanced=False):
    # The next poll adds three commits. It edits paper twice, restores archive,
    # deletes notes, adds new and both adds and removes brief between polls.
    if advanced:
        files = [
            ["LICENSE", feed.LICENSE_HASH, 10, [7], ""],
            ["archive.md", *version(b"restored"), [1, -4, 5], ""],
            ["brief.md", *version(b"temporary"), [-1, 2], ""],
            ["new.md", *version(b"new"), [0], ""],
            ["notes.md", *version(b"notes"), [-3, 6], ""],
            ["paper.md", *version(b"final"), [0, 2, 3, -5, 5, 7], ""],
        ]
        prior = {"archive.md": [version(b"archive")],
                 "paper.md": [version(b"draft"), version(b"latest"),
                              version(b"second"), version(b"first")]}
    else:
        files = [
            ["LICENSE", feed.LICENSE_HASH, 10, [4], ""],
            ["archive.md", *version(b"archive"), [-1, 2], ""],
            ["notes.md", *version(b"notes"), [3], ""],
            ["paper.md", *version(b"latest"), [0, -2, 2, 4], ""],
        ]
        prior = {"paper.md": [version(b"second"), version(b"first")]}
    commits = [[f"{i:040x}", 1700000000 + i, f"Revision {i}"]
               for i in range(8 if advanced else 5, 0, -1)]
    return dict(schema=1, source=feed.SOURCE, revision=commits[0][0], commits=commits,
                columns=["path", "sha256", "size", "edits", "title"], files=files,
                priorVersions=prior, catalogIdsSha256=feed.sha(feed.encode(["id"])),
                cards=[dict(folder="", title="Overview", summary="", entry="paper.md",
                            signals=[], related=[])])


def record(body, path):
    return next(row for row in body["files"] if row[0] == path)


class MathContinuityTests(unittest.TestCase):
    def assert_refused(self, previous, current):
        # A malformed edition would test validation instead of continuity.
        feed.validate(previous)
        feed.validate(current)
        with self.assertRaises(ValueError):
            feed.check_continuity(previous, current)

    def test_new_changes_and_reindexed_metadata_are_allowed_even_from_legacy(self):
        for advanced in (False, True):
            for legacy in (False, True):
                with self.subTest(advanced=advanced, legacy=legacy):
                    previous, current = edition(), edition(advanced)
                    if legacy:
                        del previous["priorVersions"]
                    record(current, "paper.md")[4] = "Revised title"
                    current["cards"][0].update(title="New card", related=["another-id"])
                    current["catalogIdsSha256"] = feed.sha(feed.encode(["another-id"]))
                    feed.validate(previous)
                    feed.validate(current)
                    feed.check_continuity(previous, current)

    def test_previous_commits_must_be_an_exact_suffix_in_every_field(self):
        for field, value in enumerate(("f" * 40, 42, "Different subject")):
            with self.subTest(field=field):
                current = edition(True)
                current["commits"][-2][field] = value
                self.assert_refused(edition(), current)
        current = edition(True)
        current["commits"].append(["f" * 40, 42, "Extra ancestor"])
        self.assert_refused(edition(), current)
        self.assert_refused(edition(True), edition())

    def test_no_lost_or_backdated_paths(self):
        for path in ("notes.md", "archive.md"):
            with self.subTest(lost=path):
                current = edition()
                current["files"].remove(record(current, path))
                self.assert_refused(edition(), current)
        for edits in ([3], [0, 3]):
            with self.subTest(backdated=edits):
                current = edition(True)
                record(current, "new.md")[3] = edits
                if len(edits) == 2:
                    current["priorVersions"]["new.md"] = [version(b"older")]
                self.assert_refused(edition(), current)

    def test_changed_edits_including_deletions_at_the_previous_tip(self):
        for path, edits in (("archive.md", [1, 5]), ("archive.md", [1, -5, 5]),
                            ("paper.md", [0, 2, 3, 5, 7]),
                            ("paper.md", [0, 2, 3, -5, 6, 7]),
                            ("paper.md", [0, 2, 3, -5, 5, -7, 7])):
            with self.subTest(path=path, edits=edits):
                current = edition(True)
                record(current, path)[3] = edits
                self.assert_refused(edition(), current)
        # The same commits still touched archive, but the old deletion is now an edit.
        current = edition(True)
        record(current, "archive.md")[3] = [1, 3, 5]
        current["priorVersions"]["archive.md"].insert(0, version(b"extra"))
        self.assert_refused(edition(), current)

    def test_older_versions_are_bound_to_their_commits_by_digest_and_size(self):
        for field, value in enumerate(("f" * 64, 999)):
            with self.subTest(field=field):
                current = edition(True)
                current["priorVersions"]["paper.md"][-1][field] = value
                self.assert_refused(edition(), current)
        current = edition()
        current["priorVersions"]["paper.md"].reverse()
        self.assert_refused(edition(), current)

    def test_previous_latest_bytes_survive_new_edits_deletions_and_restorations(self):
        for path in ("paper.md", "archive.md", "notes.md"):
            for advanced in (False, True):
                for field, value in enumerate(("f" * 64, 999), 1):
                    with self.subTest(path=path, advanced=advanced, field=field):
                        previous, current = edition(), edition(advanced)
                        record(previous, path)[field] = value
                        self.assert_refused(previous, current)
                        del previous["priorVersions"]
                        self.assert_refused(previous, current)

    def test_catalog_pin_can_be_added_but_not_dropped(self):
        for advanced in (False, True):
            with self.subTest(advanced=advanced):
                previous, current = edition(), edition(advanced)
                legacy_previous, legacy_current = previous.copy(), current.copy()
                del legacy_previous["catalogIdsSha256"]
                del legacy_current["catalogIdsSha256"]
                self.assert_refused(previous, legacy_current)
                feed.validate(legacy_previous)
                feed.validate(current)
                feed.check_continuity(legacy_previous, legacy_current)
                feed.check_continuity(legacy_previous, current)

    def test_cannot_drop_prior_versions(self):
        current = edition(True)
        del current["priorVersions"]
        self.assert_refused(edition(), current)
        # An empty map still marks a versioned edition.
        previous = edition()
        previous["priorVersions"].clear()
        record(previous, "paper.md")[3] = [0]
        current = previous.copy()
        del current["priorVersions"]
        self.assert_refused(previous, current)

    def test_publish_preserves_both_files_when_rehashed_history_disagrees(self):
        # Supply only Git's reads. Exercise the real build, replay and publish paths.
        license_id, first, latest = ("a" * 40, "b" * 40, "c" * 40)
        blobs = {license_id: b"license", first: b"first", latest: b"latest"}
        commits = edition()["commits"][:2]
        history = {"LICENSE": [(1, license_id)], "paper.md": [(0, latest), (1, first)]}
        tree = (f"100644 blob {license_id}\tLICENSE\0"
                f"100644 blob {latest}\tpaper.md\0").encode()

        def git(repo, command, *args):
            if command == "rev-parse":
                return b"false" if "--is-shallow-repository" in args else commits[0][0].encode()
            self.assertEqual(command, "ls-tree")
            return tree

        with (TemporaryDirectory() as folder,
              patch.object(feed, "LICENSE_HASH", feed.sha(blobs[license_id])),
              patch.object(feed, "git", git),
              patch.object(feed, "read_history", return_value=(commits, history)),
              patch.object(feed, "blobs", lambda repo, ids: ((i, blobs[i]) for i in ids))):
            dist = Path(folder)
            catalog = dict(columns=["id"], rows=[["id"]])
            (dist / "catalog.json.gz").write_bytes(gzip.compress(feed.encode(catalog)))
            feed.publish(None, dist)
            meta, body = feed.read_pair(dist)
            body["priorVersions"]["paper.md"][0] = version(b"forged")
            raw = gzip.compress(feed.encode(body), mtime=0)
            meta.update(sha256=feed.sha(raw), size=len(raw),
                        priorVersionsSha256=feed.sha(feed.encode(body["priorVersions"])))
            manifest = feed.encode(meta)
            (dist / feed.BODY).write_bytes(raw)
            (dist / feed.MANIFEST).write_bytes(manifest)
            self.assertEqual(feed.read_pair(dist), (meta, body))
            self.assertEqual(feed.catalog_status(dist), "current")
            with self.assertRaises(ValueError):
                feed.publish(None, dist)
            self.assertEqual((dist / feed.BODY).read_bytes(), raw)
            self.assertEqual((dist / feed.MANIFEST).read_bytes(), manifest)
