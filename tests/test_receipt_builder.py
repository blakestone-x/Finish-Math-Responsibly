"""Compare the browser's local submission generator to the actual Python validator."""
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import unittest

from tools import review

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
STATEMENT = "∀ n ∈ ℕ, n ≤ n.\r\n".encode()
ARTIFACT = bytes(range(256)) + b"\r\n\x00\xff"
VALUES = dict(issue="42", actor="Author-7", participants="Helper, Second-One",
              conflicts="Another, Reviewer", problem="example.λ", title='Café e\u0301 ∑ "A" \\ 𝕂',
              kind="proof", credits="李 · Фёдор · 👩", ai="No AI for this synthetic example.",
              statement="https://example.invalid:443/α?c=1&d=2",
              artifact="https://example.invalid/v1/proof.pdf")

RUNNER = """
const {build} = require('./dist/receipt.js');
const {cases, statement, artifact} = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const file = data => new Blob([Uint8Array.from(data)]);
Promise.all(cases.map(async values => {
  try {
    return await build(values, file(statement), file(artifact));
  } catch (error) {
    return {error: error.message};
  }
})).then(results => process.stdout.write(JSON.stringify(results)));
"""


@unittest.skipUnless(NODE and (ROOT / "dist/receipt.js").is_file(), "requires Node and browser builder")
class ReceiptBuilderTests(unittest.TestCase):
    def generate(self, *cases):
        data = dict(cases=cases, statement=list(STATEMENT), artifact=list(ARTIFACT))
        command = subprocess.run([NODE, "-e", RUNNER], cwd=ROOT, capture_output=True,
                                 input=json.dumps(data), encoding="utf-8", check=True, timeout=15)
        return json.loads(command.stdout)

    def test_exact_receipt(self):
        cases = [dict(VALUES, kind=kind) for kind in ("proof", "disproof", "partial", "formalization")]
        for case, result in zip(cases, self.generate(*cases), strict=True):
            with self.subTest(kind=case["kind"]):
                event = {k: v for k, v in case.items() if k != "issue"}
                event.update(type="submit", id="FMR-42", round=1,
                             participants=["Author-7", "Helper", "Second-One"],
                             conflicts=["Another", "Reviewer"],
                             statement_sha256=sha256(STATEMENT).hexdigest(),
                             artifact_sha256=sha256(ARTIFACT).hexdigest())
                review.validate(event)
                self.assertEqual(result["event"], event)
                self.assertEqual(result["json"].encode(), review.encode(event).encode())
                self.assertEqual(result["comment"].encode(), review.receipt(event).encode())

    def test_existing_submitter_and_unicode_length(self):
        result, = self.generate(dict(VALUES, participants="author-7", conflicts="", title="𝕂" * 8000))
        event = result["event"]
        self.assertEqual(event["participants"], ["author-7"])
        self.assertEqual(event["conflicts"], [])
        review.validate(event)
        self.assertEqual(result["comment"], review.receipt(event))

    def test_invalid_entries(self):
        bad = [dict(issue="01"), dict(issue="0"), dict(issue="#77"), dict(actor="@author"),
               dict(actor="long--name"), dict(conflicts="Name, name"), dict(participants="x,x"),
               dict(title="𝕂" * 8001), dict(title="\u200b"), dict(credits="\n"),
               dict(ai="  "), dict(kind="verified"), dict(problem=""),
               dict(statement="http://example.invalid"), dict(statement="https://@example.invalid"),
               dict(artifact="https://example.invalid:bad"), dict(artifact="https://example.invalid:0"),
               dict(artifact="https://example.invalid/a b"), dict(artifact="javascript:example")]
        results = self.generate(*(dict(VALUES, **updates) for updates in bad))
        for change, result in zip(bad, results, strict=True):
            with self.subTest(fields=list(change)):
                self.assertIn("error", result)
