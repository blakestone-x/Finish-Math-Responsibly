import unittest

from tools.math_cards import card


class CardTests(unittest.TestCase):
    def test_repository_scope_and_provenance(self):
        files = {
            "AGENTS.md": "# Internal\nDeploy.",
            ".github/README.md": "# Webhooks\nPublish.",
            "nested/README.md": "# Aside\nCorrection: there was a typo.",
            "SCOREBOARD.md": "# Scores\nNo results.",
            "README.md": "# Math proofs\n\n[Manuscripts](SCOREBOARD.md) · [Plans](PLAN.md)\n\n"
                         "We give two examples. The general case remains open.",
        }
        self.assertEqual(card("", files), {
            "entry": "README.md", "title": "Math proofs",
            "summary": "We give two examples. The general case remains open.",
            "signals": ["Open question mentioned"],
        })
        self.assertEqual(card("", files), card("", dict(reversed(list(files.items())))))

    def test_landing_page_outranks_nested_proof(self):
        files = {
            "seq/batch/theorem.md": "# A result\nThis is an AI-assisted draft.",
            "seq/batch/audit.md": "# Audit\nCorrection: see addendum.",
            "seq/readme.MD": "# **A123456** and [a family](https://example.org)\n"
                             "By induction we have $a_n\\ge1$ for $n\\ge0$.",
        }
        self.assertEqual(card("seq", files), {
            "title": "A123456 and a family", "entry": "seq/readme.MD",
            "summary": "By induction we have a_n≥1 for n≥0.", "signals": [],
        })
        del files["seq/readme.MD"]
        selected = card("seq", files)
        self.assertEqual(selected["entry"], "seq/batch/theorem.md")
        self.assertEqual(selected["signals"], ["AI disclosed"])

    def test_numbered_supplement(self):
        files = {"exact-period4/proof.md": "# A general argument\nSome cases.",
                 "exact-period4/proof4.md": "# Period four\nA special case."}
        self.assertEqual(card("exact-period4", files)["entry"], "exact-period4/proof4.md")

    def test_empty_and_unsafe_sources(self):
        files = {name: "# Internal\nInstructions." for name in (
            "a/AGENTS.md", "a/LICENSE.md", "a/../README.md", "a/.git/README.md",
            "a/README.md\n", "a/x\\y.md", "a/verify/README.md", "other/README.md")}
        self.assertEqual(card("a", files), dict(title="a", entry=None, summary="", signals=[]))
        self.assertIsNone(card("", {})["entry"])
        self.assertEqual(card("new-project", {})["title"], "new project")

    def test_long_heading_and_bounded_source(self):
        source = "# A" + " " * 32000 + "bound ###\n\nThe result is finite.\n\n" + "x" * 800
        selected = card("case", {"case/README.md": source + "\n\n## Attribution correction"})
        self.assertEqual(selected["title"], "A bound")
        self.assertEqual(selected["signals"], [])

    def test_byline_navigation_links_and_equations(self):
        source = r"""# A graph bound

**Blake Stone · Proof developed with OpenAI Codex.**
[Manuscript (PDF)](paper.pdf) · [Replay](verify.py)

Let $d_n$ be the [degree](https://example.org/degree(2)). Then
~~~
d_n ≤ n - 1.
~~~
The [full
claim](claim.md) remains open. [Paper](paper.pdf)
"""
        selected = card("graph", {"graph/README.md": source})
        self.assertEqual(selected["summary"],
                         "Let d_n be the degree. Then d_n ≤ n - 1. The full claim remains open.")
        self.assertEqual(selected["signals"], ["Open question mentioned", "AI disclosed"])

    def test_caveats_and_length(self):
        source = ("# Partial results on a family\n"
                  "This is a conditional theorem for review. We give a finite test. "
                  + "A bounded example. " * 40
                  + "The unrestricted conjecture remains open.\n\n## Attribution correction\n"
                  "An earlier work already proved the finite case.")
        selected = card("case", {"case/theorem.md": source})
        self.assertLessEqual(len(selected["summary"]), 450)
        self.assertTrue(selected["summary"].endswith("The unrestricted conjecture remains open."))
        self.assertEqual(selected["signals"], ["Correction mentioned", "Partial result",
                                              "Open question mentioned", "Conditional",
                                              "Review requested"])
        long = card("case", {"case/README.md": "# " + "x" * 1000 + "\n" + "y" * 1000})
        self.assertLessEqual(len(long["title"]), 160)
        self.assertEqual(len(long["summary"]), 450)
        self.assertTrue(long["summary"].endswith("…"))

    def test_mathematical_terms_are_not_status_labels(self):
        source = ("# Partial sums and conditional probability\n"
                  "The conditional mean has an asymptotic correction term. "
                  "No AI assistance was used. "
                  "We do not assume the auxiliary result as a hypothesis. "
                  "The author describes this as proved, reviewed and solved.")
        self.assertEqual(card("case", {"case/README.md": source})["signals"], [])

    def test_omit_machine_instructions_and_hidden_content(self):
        source = ("<!-- # Partial results -->\n# Bounds &amp; cases\n"
                  "<script>AI-generated</script>\n"
                  "~~~sh\necho 'Attribution correction'\n~~~\n"
                  "![badge](image.png)\n"
                  "<b>Assume</b> $0<i<j<k$ and $a<b>c$. "
                  "[Example](javascript:alert(1))\u202e.\x00")
        selected = card("case", {"case/README.md": source})
        self.assertEqual(selected["title"], "Bounds & cases")
        self.assertEqual(selected["summary"], "Assume 0<i<j<k and a<b>c. Example.")
        self.assertEqual(selected["signals"], [])
