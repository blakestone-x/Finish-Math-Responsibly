"""Exercise the public-source preflight on inert API response fixtures."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import unittest


WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/math-feed.yml"


class SourceVisibilityTests(unittest.TestCase):
    def test_credentials_scoped_to_metadata(self):
        build = WORKFLOW.read_text().split("  publish:", 1)[0]
        before, importer = build.split("      - name: Index the public bare main branch", 1)
        self.assertIn("persist-credentials: false", before)
        self.assertEqual(before.count("${{ github.token }}"), 1)
        self.assertIn('--header "Authorization: Bearer $GITHUB_TOKEN"', before)
        self.assertNotIn("--location", before)
        self.assertNotIn("github.token", importer)
        self.assertIn('test -z "${GITHUB_TOKEN:-}"', importer)
        self.assertIn("http.followRedirects=false", importer)
        self.assertIn("credential.helper=", importer)

    @unittest.skipUnless(shutil.which("jq"), "workflow preflight requires jq")
    def test_only_unambiguous_public_metadata_passes(self):
        rule = re.search(r"jq -es '([^']+)'", WORKFLOW.read_text())[1]
        public = dict(full_name="blakestone-x/math", private=False, visibility="public")
        for payload in ([public], [], [public, public], [{}], [dict(public, private=True)],
                        [dict(public, private=0)], [dict(public, full_name="other/math")],
                        [dict(public, visibility="internal")], [dict(public, visibility=None)]):
            with self.subTest(payload=payload):
                result = subprocess.run(["jq", "-es", rule], text=True, capture_output=True,
                                        input="\n".join(map(json.dumps, payload)))
                self.assertEqual(result.returncode == 0, len(payload) == 1 and payload[0] is public)
