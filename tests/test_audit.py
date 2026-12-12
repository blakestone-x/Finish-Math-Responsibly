import gzip
import io
from contextlib import redirect_stdout
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import unittest

from tools import audit, sync


class AuditTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.out = self.root / "current"
        self.before = self.root / "previous"
        self.revision = "a"*40
        for name in ("aliases.json", "problems.json", "data/catalog.json"):
            path = self.root / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b"[]")
        digest = sync.sha(b"[]")
        self.meta = dict(inputs={"data/catalog.json": 1}, declared={"data/catalog.json": 1},
                         upstreamFiles={"data/catalog.json": digest}, communityHash=digest,
                         aliasesHash=digest, duplicates=0, proofFiles=None, unmatchedRelations=[])
        self.row = ["one", "Test", "Source", [], "open", "", [], "", None, False, [], [], "",
                    "data/catalog.json", f"{sync.UP}/blob/{self.revision}/data/catalog.json",
                    "open", "", [], False, [], self.revision, []]

    def build(self):
        with redirect_stdout(io.StringIO()):
            sync.build_index([self.row], self.meta, self.revision, self.out)

    def test_offline_inputs(self):
        self.build()
        result = audit.audit(self.out, self.root, upstream=self.root, examples=0)
        self.assertTrue(result["ok"])
        self.assertEqual(result["findings"]["No original or formal link"], dict(count=1, examples=[]))
        (self.root / "data/catalog.json").write_text("[1]")
        with self.assertRaisesRegex(ValueError, "Input hash"):
            audit.audit(self.out, self.root, upstream=self.root)
        (self.out / "catalog.json.gz").write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            audit.audit(self.out, self.root)

    def test_bad_classification_or_link(self):
        self.row[15] = "unformalized"
        self.build()
        with self.assertRaisesRegex(ValueError, "Status inconsistent"):
            audit.audit(self.out, self.root)
        self.row[5] = "javascript:alert(1)"
        self.build()
        with self.assertRaisesRegex(ValueError, "Malformed"):
            audit.audit(self.out, self.root)

    def test_registry_target(self):
        self.build()
        (self.root / "aliases.json").write_bytes(sync.encode([
            dict(id="one", type="related", target="missing", evidence="https://example.org")
        ]))
        with self.assertRaisesRegex(ValueError, "unknown ID"):
            audit.audit(self.out, self.root)

    def test_history_prefix_and_warning(self):
        self.build()
        self.row[4] = self.row[15] = "known"
        self.build()
        shutil.copytree(self.out, self.before)
        self.row[4] = self.row[15] = "open"
        self.build()
        result = audit.audit(self.out, self.root, previous=self.before)
        self.assertEqual(result["findings"]["Result or concern returned to unresolved status"]["examples"],
                         ["one"])
        path = self.out / "changes.json"
        journal = sync.load(path)
        journal["history"].pop(0)
        path.write_bytes(sync.encode(journal))
        manifest = self.out / "manifest.json"
        manifest.write_bytes(sync.encode(dict(sync.load(manifest), changesHash=sync.sha(path.read_bytes()))))
        with self.assertRaisesRegex(ValueError, "rewritten"):
            audit.audit(self.out, self.root, previous=self.before)

    def test_schema_one_migration(self):
        self.out.mkdir()
        header = dict(schema=1, revision=self.revision, total=1, counts={"open": 1})
        raw = gzip.compress(sync.encode(dict(meta=header, columns=sync.COLUMNS[:13], rows=[self.row[:13]])))
        (self.out / "catalog.json.gz").write_bytes(raw)
        (self.out / "manifest.json").write_bytes(sync.encode(dict(**header, **self.meta, sha256=sync.sha(raw))))
        (self.out / "changes.json").write_bytes(sync.encode(dict(revision=self.revision, changes=[])))
        self.assertEqual(audit.audit(self.out, self.root)["schema"], 1)
        shutil.copytree(self.out, self.before)
        self.build()
        self.assertTrue(audit.audit(self.out, self.root, previous=self.before)["ok"])
