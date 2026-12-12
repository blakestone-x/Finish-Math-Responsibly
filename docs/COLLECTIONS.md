# Competition, prize and formal sources

[collections.json](../dist/collections.json) is a hand-curated set of links. Open it alongside the [catalog](../dist/catalog.json.gz). It contains no copied papers, no imported solutions and no review votes. A source can document a question, illustrate a technique or supply an argument to check. Inclusion alone changes no status or count.

| Source | Selection and use |
| --- | --- |
| [Clay Mathematics Institute](https://www.claymath.org/millennium-problems/) | All seven Millennium Prize Problems, including the historical Poincaré problem. Follow the named official description for the precise formulation. Separate the whole-space and periodic Navier–Stokes cases. CMI administers its own [prize rules](https://www.claymath.org/millennium-problems/rules/). |
| [International Mathematical Olympiad](https://www.imo-official.org/problems/) | English papers and shortlists with solutions for 2022–2025. Cite the competition year and question number. A shortlist code identifies a different ordering. |
| [Mathematical Association of America](https://maa.org/maa-putnam-archive/) | Putnam papers and published solutions for 2022–2025. Compare independent arguments against the original question before reading the solutions. |
| [Mathlib contributors](https://github.com/leanprover-community/mathlib4) | Pinned Lean files for the Riemann hypothesis statement, Mersenne and Fermat number lemmas, and six IMO formalizations. File authors receive implementation credit. Consult each file for further acknowledgments. |

## Try a comparison

Read [IMO 2024, problem 5](https://www.imo-official.org/assets/documents/problems/2024/2024_eng.pdf#page=2). Compare what the player knows, how a move works and what counts as success with [Joseph Myers’s Lean file](https://github.com/leanprover-community/mathlib4/blob/c023b122913af98d2d33f8f20ace221de3b6688b/Archive/Imo/Imo2024Q5.lean). Inspect `Imo2024Q5.result` and the underlying strategy definitions. Check that the bound is both attainable and necessary. No local proof replay is asserted.

For a contrast, [the RiemannHypothesis declaration](https://leanprover-community.github.io/mathlib4_docs/Mathlib/NumberTheory/LSeries/RiemannZeta.html#RiemannHypothesis) defines a proposition. Its presence says nothing about whether that proposition has been proved. Similarly, a primality test for individual numbers leaves the question of infinitude open to separate investigation.

## Read or extend the file

Each collection gives its publisher or project, home URL, scope, reuse note, manual check date and records. Each record gives a title, source URL, scope note and optional catalog ID. Join a nonempty `id` exactly to the catalog's `id` column. It identifies the relevant question. Read `note` to distinguish a supporting lemma from the question itself. A blank ID means no match has been asserted. A single file may contain several relevant declarations.

The catalog refresh does not synchronize these links. To update a collection, check the publisher's index and each destination. Record the edition or full commit, contributor credit, limits of the match and reuse terms. Advance `checked` only after rechecking the group. Cite superseded links in the pull request. Run `python3 -m unittest discover -s tests -p 'test_collections.py'` against the current snapshot. The checks are offline. They cannot establish mathematical equivalence or detect an unavailable source.

To propose a missing question, use the [contribution guide](../CONTRIBUTING.md). Keep practice material distinct from unsolved research. A local claim must pass the [normal review process](REVIEWS.md). These references imply no endorsement or right to reproduce the linked works.
