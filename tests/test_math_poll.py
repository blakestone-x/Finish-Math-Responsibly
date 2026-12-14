"""Run the workflow's poll and publication guards against synthetic Git trees."""
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest


WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/math-feed.yml"


class MathPollTests(unittest.TestCase):
    def test_only_known_unrelated_pushes_can_reuse_the_schedule_check(self):
        workflow = WORKFLOW.read_text()
        trigger = workflow.split("  push:", 1)[1].split("permissions:", 1)[0]
        self.assertIn("branches: [main]", trigger)
        self.assertNotIn("paths", trigger)
        self.assertIn("fetch-depth: 2", workflow)
        self.assertIn("BEFORE: ${{ github.event.before }}", workflow)
        start = workflow.index("          poll=false")
        stop = workflow.index('          if test "$poll"', start)
        script = textwrap.dedent(workflow[start:stop]) + 'echo "$poll"'
        start = workflow.index('            git diff --quiet', workflow.index("  publish:"))
        stop = workflow.index('            git checkout --detach', start)
        publication = textwrap.dedent(workflow[start:stop]) + 'echo "publish"'
        with tempfile.TemporaryDirectory() as folder:
            def git(*args):
                return subprocess.check_output(["git", *args], cwd=folder, text=True).strip()

            def push(path):
                before = git("rev-parse", "HEAD")
                target = Path(folder, path)
                target.parent.mkdir(exist_ok=True, parents=True)
                target.write_text("fixture")
                git("add", path)
                git("commit", "-qm", "fixture")
                return before

            def poll(event, before):
                env = dict(os.environ, GITHUB_EVENT_NAME=event, BEFORE=before)
                return subprocess.check_output(["sh", "-eu", "-c", script], env=env,
                                               cwd=folder, text=True).strip()

            def can_publish(before):
                env = dict(os.environ, GITHUB_SHA=before, base=git("rev-parse", "HEAD"))
                output = subprocess.check_output(["sh", "-eu", "-c", publication], env=env,
                                                 cwd=folder, text=True)
                return "publish" in output.splitlines()

            git("init", "-q")
            git("config", "user.name", "Test")
            git("config", "user.email", "test@example.invalid")
            git("commit", "-qm", "start", "--allow-empty")
            base = push("README.md")
            self.assertEqual(poll("push", base), "true")
            self.assertTrue(can_publish(base))
            self.assertEqual(poll("schedule", ""), "true")
            self.assertEqual(poll("workflow_dispatch", ""), "false")
            for path in ("tools/math_feed.py", "tools/math_cards.py", "tools/math_links.py",
                         "dist/math-feed.json.gz", "dist/math-feed.json", "tests/test_math_poll.py",
                         ".github/workflows/math-feed.yml", "dist/math-data.js", "dist/math.js",
                         "dist/math-related.js", "dist/continuity.js", "dist/math.html",
                         "tests/archive-catalog.test.cjs", "tests/archive-backlinks.test.cjs"):
                with self.subTest(path=path):
                    before = push(path)
                    self.assertEqual(poll("push", before), "false")
                    self.assertFalse(can_publish(before))
            push("ROADMAP.md")
            self.assertEqual(poll("push", base), "false")
