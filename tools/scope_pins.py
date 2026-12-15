"""Resolve catalog targets and exact file edits from one offline distribution."""
from pathlib import Path
import sys
import zlib

if __package__:
    from . import api, audit, math_feed, sync
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import api
    import audit
    import math_feed
    import sync


def _target(dist, problem):
    catalog, rows, _ = audit.snapshot(dist)
    audit.require(type(catalog["schema"]) is int and catalog["schema"] == 2,
                  "Statement comparison requires a schema 2 catalog")
    audit.require(isinstance(problem, str) and problem.strip() and problem.isprintable()
                  and problem in rows, "Unknown problem ID")
    row = dict(zip(sync.COLUMNS, rows[problem], strict=True))
    reference = api.reference(row)
    audit.require(all(url == "" or sync.valid_url(url) for url in (row["url"], row["formal"]))
                  and sync.valid_url(reference["recommendedReference"])
                  and isinstance(row["parent"], str) and row["parent"].isprintable()
                  and type(row["variant"]) is bool and type(row["archived"]) is bool,
                  "Invalid catalog target")
    return catalog["sha256"], dict(problem=problem, url=row["url"], formal=row["formal"],
                                   parent=row["parent"], variant=row["variant"],
                                   archived=row["archived"], **reference)


class Pins:
    """Keep snapshot digests separate from the fields that identify the target."""

    def __init__(self, dist: Path, problem: str, path: str):
        audit.require(math_feed.path_ok(path), "Invalid archive path")
        try:
            self.catalog_sha256, self.target = _target(dist, problem)
            manifest, feed = math_feed.read_pair(dist)
            self.feed_sha256 = manifest["sha256"]
            history = math_feed.file_history(feed, path)
        except (KeyError, IndexError, TypeError, AttributeError, EOFError, zlib.error) as exc:
            raise ValueError("Malformed catalog or math archive") from exc
        self._path = path
        # file_history follows first-parent order, newest first. Clocks can go backwards.
        self._edits = {edit["commit"]: (i, edit) for i, edit in enumerate(reversed(history))}

    def _lookup(self, commit):
        audit.require(isinstance(commit, str) and commit in self._edits,
                      "Expected an exact edit commit for this archive path")
        order, event = self._edits[commit]
        audit.require(not event["deleted"], "Archive edit is a deletion")
        audit.require(event["sha256"] is not None, "No digest recorded for this archive edit")
        return order, event

    def edit(self, commit: str) -> dict:
        _, event = self._lookup(commit)
        return dict(path=self._path, commit=commit, sha256=event["sha256"], size=event["size"])

    def order(self, commit: str) -> int:
        return self._lookup(commit)[0]
