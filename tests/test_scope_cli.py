"""Exercise the offline statement comparison workflow through the public CLI."""
from contextlib import redirect_stdout
from hashlib import sha256
import json
import os
import subprocess
import sys
import unittest

from tools import math_feed, sync

if __package__:
    from . import test_math_feed
else:
    import test_math_feed


SOURCE = "https://fixture.invalid/statement-v1"
PATH = "A000033/Bound #1.md"
COPY = "A000033/copy.md"
PROBLEM = "oeis-a000033"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


class ScopeCliTests(unittest.TestCase):
    def setUp(self):
        f = self.fixture = test_math_feed.MathFeedTests()
        self.addCleanup(f.doCleanups)
        f.setUp()
        self.root = f.dist.parent
        self.dist = self.root / "edition"
        self.statement = self.root / "statement.txt"
        self.statement.write_bytes("For every integer n ≥ 1, n² ≥ n.\r\n".encode())

        # Two IDs share a source, and two paths share bytes and edit commits.
        # None of these coincidences should let a report change its subject.
        rev, origin = "a" * 40, "data/catalog.json"
        rows = [[key, "Bound", "Fixture", [], "open", SOURCE, [], "", None, False,
                 [], [], "", origin, f"{sync.UP}/blob/{rev}/{origin}", "open", "", [],
                 False, [], rev, []] for key in (PROBLEM, "oeis-a000034")]
        meta = dict(inputs={origin: 2}, duplicates=0, upstreamFiles={origin: "b" * 64})
        with redirect_stdout(None):
            sync.build_index(rows, meta, rev, self.dist)
        self.first = self.edit("partial", "For every even integer n ≥ 1, n² ≥ n.\n".encode())
        self.second = self.edit("revised", "For every n in ℕ, n² ≥ n. Here ℕ starts at 1.\n".encode())
        math_feed.publish(f.repo, self.dist)

    def edit(self, name, data):
        artifact = self.root / (name + ".md")
        artifact.write_bytes(data)
        for path in (PATH, COPY):
            self.fixture.write(path, data)
        return self.fixture.commit(name), artifact

    def cli(self, action, commit, *entries, artifact=None, problem=PROBLEM, path=PATH,
            source=SOURCE, expect=None, fail=False):
        command = [sys.executable, "-IB", test_math_feed.ROOT / "tools/scope.py", action,
                   "--dist", self.dist, "--problem", problem, "--path", path, "--commit", commit,
                   "--statement", self.statement, "--source", source]
        if artifact is not None:
            command.extend(["--artifact", artifact])
        if expect is not None:
            command.extend(["--expect-report", expect])
        for report, saved in entries:
            command.extend(["--entry", report, saved])
        result = subprocess.run(command, cwd=self.root, capture_output=True,
                                env={**os.environ, "PATH": ""})
        if fail:
            self.assertNotEqual(result.returncode, 0, result.stdout)
            self.assertEqual(result.stdout, b"")
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        if action == "check":
            self.assertIs(data["report_pin_checked"], expect is not None)
            for key in ("approval", "executed", "reviewer_authenticated", "statement_equivalence_checked"):
                self.assertIs(data[key], False, key)
        return data

    def report(self, edit, finding, *entries):
        commit, artifact = edit
        draft = self.cli("prepare", commit, *entries, artifact=artifact)
        self.assertEqual(draft["statement_sha256"], digest(self.statement))
        self.assertEqual(draft["previous"], digest(entries[-1][0]) if entries else None)
        self.assertEqual(draft["source"], SOURCE)
        self.assertEqual(draft["target"]["problem"], PROBLEM)
        self.assertEqual(draft["edit"], dict(path=PATH, commit=commit, sha256=digest(artifact),
                                             size=artifact.stat().st_size))
        for key in ("ai", "finding", "domains", "hypotheses", "conclusion", "limitations"):
            self.assertEqual(draft[key], "", key)
        draft.update(reviewer="FixtureReader", ai="none", finding=finding,
                     domains="The target quantifies over all positive integers.",
                     hypotheses="The paper requires even n." if finding == "partial"
                                else "The revised statement drops the parity restriction.",
                     conclusion="Both statements compare n squared with n using ≥.",
                     limitations={
                         "partial": "The paper omits all positive odd integers.",
                         "mismatch": "I read ℕ as including zero, outside the target domain.",
                         "exact": "The paper explicitly starts ℕ at one. I have not checked the proof.",
                         "uncertain": "The convention for the first natural number needs review.",
                     }[finding])
        report = self.root / f"{len(entries)}-{finding}.json"
        report.write_bytes((json.dumps(draft, indent=2, ensure_ascii=False) + "\n").encode())
        return report, artifact

    def test_prepare_leaves_the_comparison_to_the_reviewer(self):
        commit, artifact = self.first
        draft = self.cli("prepare", commit, artifact=artifact)
        path = self.root / "draft.json"
        path.write_bytes(json.dumps(draft).encode())
        self.cli("check", commit, (path, artifact), fail=True)
        self.cli("check", commit, fail=True)
        self.cli("prepare", commit, fail=True)
        self.cli("prepare", commit, artifact=artifact, source="http://fixture.invalid/", fail=True)

    def test_partial_mismatch_and_correction_preserve_each_finding(self):
        before = {p: p.read_bytes() for p in self.dist.iterdir()}
        partial = self.report(self.first, "partial")
        mismatch = self.report(self.second, "mismatch", partial)
        correction = self.report(self.second, "exact", partial, mismatch)
        entries = [partial, mismatch, correction]
        tip = digest(correction[0])
        checked = self.cli("check", self.second[0], *entries, expect=tip)
        self.assertEqual([(item["commit"], item["finding"], item["report_sha256"])
                          for item in checked["history"]],
                         [(self.first[0], "partial", digest(partial[0])),
                          (self.second[0], "mismatch", digest(mismatch[0])),
                          (self.second[0], "exact", tip)])
        # A trusted digest also detects truncation to an otherwise valid prefix.
        self.cli("check", self.second[0], partial, mismatch, expect=tip, fail=True)
        self.assertEqual(before, {p: p.read_bytes() for p in self.dist.iterdir()})

    def test_a_revert_to_identical_bytes_needs_its_own_report(self):
        exact = self.report(self.second, "exact")
        earlier = self.cli("check", self.second[0], exact)
        changed = self.edit("changed", self.first[1].read_bytes())
        reverted = self.edit("reverted", self.second[1].read_bytes())
        math_feed.publish(self.fixture.repo, self.dist)
        current = self.cli("check", self.second[0], exact)
        self.assertNotEqual(earlier["feed_sha256"], current["feed_sha256"])
        self.assertEqual(earlier["history"], current["history"])
        for commit, _ in (changed, reverted):
            with self.subTest(commit=commit):
                self.cli("check", commit, exact, fail=True)
        fresh = self.report(reverted, "uncertain", exact)
        checked = self.cli("check", reverted[0], exact, fresh)
        self.assertEqual([item["finding"] for item in checked["history"]], ["exact", "uncertain"])

    def test_history_replay_requires_all_original_reports_and_artifacts(self):
        partial = self.report(self.first, "partial")
        mismatch = self.report(self.second, "mismatch", partial)
        commit, artifact = self.second
        self.cli("check", commit, partial, mismatch)
        self.cli("check", commit, mismatch, fail=True)
        self.cli("prepare", self.first[0], partial, mismatch, artifact=self.first[1], fail=True)
        self.cli("check", commit, (partial[0], artifact), mismatch, fail=True)
        # Whitespace leaves the JSON value intact but changes the linked bytes.
        partial[0].write_bytes(partial[0].read_bytes() + b"\n")
        self.cli("check", commit, partial, mismatch, fail=True)
        self.cli("prepare", commit, partial, mismatch, artifact=artifact, fail=True)

    def test_target_source_statement_and_artifact_are_independently_bound(self):
        commit, artifact = self.first
        partial = self.report(self.first, "partial")
        self.cli("check", commit, partial)
        for change in (dict(problem="oeis-a000034"), dict(path=COPY),
                       dict(source="https://fixture.invalid/statement-v2")):
            with self.subTest(change=change):
                self.cli("check", commit, partial, **change, fail=True)
        original = artifact.read_bytes()
        artifact.write_bytes(original.replace(b"even", b"odd "))
        self.cli("check", commit, partial, fail=True)
        self.cli("prepare", commit, artifact=artifact, fail=True)
        artifact.write_bytes(original)
        self.statement.write_bytes(self.statement.read_bytes().replace(b"\r\n", b"\n"))
        self.cli("check", commit, partial, fail=True)
