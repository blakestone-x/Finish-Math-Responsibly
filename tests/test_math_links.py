import unittest

from tools.math_links import links


class MathLinksTests(unittest.TestCase):
    def test_names_including_paired_sequences_and_nested_files(self):
        ids = {"oeis-a000033", "OeisA1146.conjecture", "oeis-a377824", "oeis-a350831"}
        paths = ["work/A000033-A001146/Proof.lean", "work/A377824Formal/README.md",
                 "work/OMAStatements/S_oeis_a350831.lean", "work/A123456/check.py"]
        self.assertEqual(links("work", paths, {}, ids), sorted(ids))
        self.assertEqual(links("work", paths[::-1] * 2, {}, ids), sorted(ids))

    def test_titles_but_not_secondary_headings_or_prose(self):
        docs = {"work/a.md": "\ufeff# Erdős problem #614 and MO499788\n\nAlso A000033.",
                "work/b.md": "# A192250 and A192251\n\n## Erdős #132\nA000033",
                "work/c.md": "Other research\n\n# Erdős #132"}
        wanted = {"Erdos614.erdos_614", "mo-499788", "oeis-a192250", "oeis-a192251"}
        ids = wanted | {"oeis-a000033", "erdos-132"}
        self.assertEqual(links("work", list(docs), docs, ids), sorted(wanted))

    def test_no_rank_checkpoint_or_variant_expansion(self):
        ids = {"Erdos616.erdos_616", "Erdos616.erdos_616.variants.lower", "erdos-132",
               "erdos-21", "erdos-731", "erdos-963", "erdos-201", "erdos-157"}
        self.assertEqual(links("Erdos-616-rank-21", [], {}, ids), ["Erdos616.erdos_616"])
        self.assertEqual(links("verify", ["verify/erdos132-bank-mass-731.js"], {}, ids), ["erdos-132"])
        for folder in ("A278211-rook-mobility-963", "Nakamura-123-132", "201-avoiding-ascent-sequences",
                       "graffiti-pc-157", "Erdos-Straus-offset"):
            with self.subTest(folder=folder):
                self.assertEqual(links(folder, [], {}, ids), [])

    def test_erdos_parts_and_unrelated_citations(self):
        folder = "Erdos-709-711-progressions"
        docs = {f"{folder}/README.md": "# Progressions\nhttps://www.erdosproblems.com/709 "
                "and [problem 711](https://www.erdosproblems.com/711).",
                f"{folder}/sub/README.md": "# A lemma\nFrom https://www.erdosproblems.com/650"}
        wanted = {"Erdos709.erdos_709", "Erdos711.erdos_711.parts.i", "Erdos711.erdos_711.parts.ii"}
        ids = wanted | {"Erdos709.erdos_709.variants.lower", "erdos-650", "erdos-710"}
        self.assertEqual(links(folder, list(docs), docs, ids), sorted(wanted))

    def test_question_urls_catalog_urls_and_tables(self):
        docs = {"test/README.md": """# Some questions
[Original](https://mathoverflow.net/q/496222)
[Question](https://math.stackexchange.com/questions/3754342/slug)
[Problem](https://lefttosolve.com/p/CatchUp.value_of_even_mul_succ_self_div_two)
## Calculations
| [OEIS](https://oeis.org/A000033) | solution |
| [OEIS](https://oeis.org/A001146/internal) | other solution |
"""}
        ids = {"mo-496222", "mse-3754342", "CatchUp.value_of_even_mul_succ_self_div_two",
               "oeis-a000033", "OeisA1146.conjecture"}
        self.assertEqual(links("test", list(docs), docs, ids), sorted(ids))

    def test_no_partial_identifiers_source_dumps_or_background_citations(self):
        paths = ["p/FA001146", "p/A0011460", "p/xmo-499788.txt", "p/erdos-132z",
                 "p/prior_A001146.seq", "p/sources/A001146.seq", "p/background/MO499788.md"]
        docs = {"p/README.md": """# Context
https://oeis.org/A001146/paper.pdf
https://mathoverflow.net/questions/499788x
https://lefttosolve.com/p/erdos-132.R1
https://unrelated.org/https://oeis.org/A001146
https://oeis.org.example.com/A001146
https://mathoverflow.net/a/499788
~~~
https://oeis.org/A001146
~~~
## References
https://oeis.org/A001146
https://lefttosolve.com/p/erdos-132
""", "p/background/MO499788.md": "# MO499788"}
        ids = {"OeisA1146.conjecture", "mo-499788", "erdos-132"}
        self.assertEqual(links("p", paths, docs, ids), [])

    def test_catalog_only_includes_variants_or_ambiguous_formalizations(self):
        ids = {"Erdos1.erdos_1.variants.lb", "Mathoverflow34145.rectangles_cover_unit_square",
               "Mathoverflow34145.rectangles_pack_unit_square", "OeisA11545.conjecture2"}
        self.assertEqual(links("Erdos-1", ["MO34145/foo", "A011545/Proof.lean"], {}, ids), [])
        ids.add("MathOverflow434111.restricted_prime_number_theorem")
        self.assertEqual(links("MO434111", [], {}, ids), ["MathOverflow434111.restricted_prime_number_theorem"])

    def test_late_full_id_label_or_question_and_source_url(self):
        docs = {"paper/README.md": """# Arithmetic
## Context
[OEIS A229827](https://oeis.org/A229827/internal)
[Original question](https://mathoverflow.net/questions/496222/franel)
[Earlier lemma](https://mathoverflow.net/q/499788)
[A033333](https://oeis.org/A000033)
"""}
        ids = {"oeis-a229827", "mo-496222", "mo-499788", "oeis-a000033", "oeis-a033333"}
        self.assertEqual(links("paper", list(docs), docs, ids), ["mo-496222", "oeis-a229827"])

    def test_root_and_notes_do_not_inherit_every_url(self):
        for folder in ("", "notes"):
            name = "README.md" if not folder else "notes/a.md"
            docs = {name: "# Index\nhttps://lefttosolve.com/p/erdos-132"}
            self.assertEqual(links(folder, [name], docs, {"erdos-132"}), [])
