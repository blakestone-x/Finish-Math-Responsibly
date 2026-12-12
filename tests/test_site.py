"""Offline navigation and asset checks for the published static pages."""
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
REPO_DOC = "https://github.com/blakestone-x/Finish-Math-Responsibly/blob/main/"


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.refs, self.labels, self.scripts, self.ids = [], [], [], Counter()
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if values.get("id"):
            self.ids[values["id"]] += 1
        for key in ("for", "aria-labelledby", "aria-describedby", "aria-controls"):
            self.labels.extend(values.get(key, "").split())
        for key in ("src", "href"):
            if values.get(key):
                self.refs.append((tag, values[key]))
        if tag == "script" and values.get("src"):
            self.scripts.append(values["src"])


class SiteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages = {path.name: Page(path.read_text(encoding="utf-8"))
                     for path in DIST.glob("*.html")}

    def test_static_navigation(self):
        self.assertIn("index.html", self.pages)
        routes = {"index", "saved", "coverage", "review", "methods", "demo", "checks", "credits",
                  "sources", "reports", "policies", "p", "person", "receipt"}
        for name, page in self.pages.items():
            for tag, ref in page.refs:
                with self.subTest(page=name, ref=ref):
                    url = urlsplit(ref)
                    if url.scheme or url.netloc:
                        self.assertEqual(tag, "a", "page assets must be bundled")
                        self.assertEqual(url.scheme, "https")
                        if ref.startswith(REPO_DOC):
                            target = unquote(url.path.split("/blob/main/", 1)[1])
                            self.assertTrue((ROOT / target).is_file(), target)
                        continue
                    path = unquote(url.path) or name
                    target = (DIST / path).resolve()
                    if target.is_dir():
                        target /= "index.html"
                    self.assertTrue(target.is_relative_to(DIST))
                    self.assertTrue(target.is_file(), target)
                    if url.fragment and target.suffix == ".html":
                        fragment = unquote(url.fragment)
                        if target.name == "index.html" and re.split(r"[/?]", fragment)[0] in routes:
                            continue
                        self.assertIn(fragment, self.pages[target.name].ids)

    def test_labels_and_scripts(self):
        for name, page in self.pages.items():
            with self.subTest(page=name):
                self.assertEqual([key for key, count in page.ids.items() if count > 1], [])
                # Some dialogs and guide sections create their headings on demand.
                missing = set(page.labels) - page.ids.keys()
                if missing:
                    scripts = "\n".join((DIST / script).read_text(encoding="utf-8")
                                         for script in page.scripts)
                    dynamic = re.findall(r"""\bid\s*=\s*['"]([\w-]+)['"]""", scripts)
                    self.assertEqual(missing - set(dynamic), set())
                self.assertEqual(len(page.scripts), len(set(page.scripts)))
        for page, script in (("index.html", "app.js"), ("history.html", "history.js")):
            scripts = self.pages[page].scripts
            self.assertLess(scripts.index("vendor/katex.min.js"), scripts.index(script))
        scripts = self.pages["index.html"].scripts
        self.assertLess(scripts.index("credits.js"), scripts.index("app.js"))

    def test_local_fonts_and_data_dependencies(self):
        for css in DIST.glob("*.css"):
            for ref in re.findall(r"""url\(\s*['"]?([^"')\s]+)""", css.read_text(encoding="utf-8")):
                if not ref.startswith(("data:", "#")):
                    target = (DIST / urlsplit(ref).path).resolve()
                    self.assertTrue(target.is_relative_to(DIST) and target.is_file(), (css.name, ref))
        for script in DIST.glob("*.js"):
            source = script.read_text(encoding="utf-8")
            # Direct data loads only. Generated downloads need not exist on disk.
            for name in re.findall(r"""\b(?:fetch|get|load|file)\(['"]([\w.-]+\.(?:json(?:\.gz)?|txt))['"]""", source):
                self.assertTrue((DIST / name).is_file(), (script.name, name))
