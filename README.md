# Finish Math Responsibly

[**Explore the public index**](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/) · [Research archive](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html) · [Two-minute tour](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#demo) · [Run a verification](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/verify.html) · [Roadmap and limitations](ROADMAP.md)

**An open public record of mathematical questions, evidence and corrections.** Follow a conjecture from its original formulation through failed approaches, partial results, competing claims and independent checks. See who did the work, what changed, and which questions remain.

Try [changing one exponent](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/verify.html#euler). For example, [Lander and Parkin’s counterexample](https://doi.org/10.1090/S0002-9904-1966-11654-3) uses four fifth powers. The [linked Lean problem](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/Wikipedia/EulerSumOfPowers.lean#L39-L41) starts at exponent six. That single change explains why a famous counterexample and an open problem can share a name. [Reproduce the bounded search](docs/CERTIFICATE.md).

Free to read, download, contribute to and fork. No advertising, paid ranking or preferred model providers. Browsing is anonymous. Public submissions use a GitHub account. [Our commitments](PRINCIPLES.md) · [Contribute](CONTRIBUTING.md) · [Challenge a record](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml)

## A demonstration in four steps

1. Read [Goldbach’s conjecture](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#p/GoldbachConjecture.goldbach). Follow its connection to a theorem about three primes in the [atlas](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/atlas.html).
2. Compare [competing attempts and corrections](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/history.html?problem=ComplexityTheory.P_ne_NP). Inspect [source disagreements](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/triage.html) and check the precise target before using a label.
3. Run the [finite Ramsey check](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/verify.html). Read the [Euler proof transcript](docs/EULER-LEAN.md) and [compare two Mathlib runs](docs/MATHLIB.md).
4. [Walk through a review](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#review). Challenge the synthetic example, then reopen it. To contribute real work use the [receipt editor](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/submit.html).

**Try a contested case.** [Near-isometries of the cube](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#p/mo-172723) has two different assessments of its formal statement. Move a diagonal through the matrix, check 65,536 inputs in your browser and [reproduce the result in Python](docs/CUBE.md). Both reviews stay visible.

Open [Coverage](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#coverage) to see which edition you are reading. Each refresh checks research, credit and review histories together at one FMR commit. Cite that commit alongside the upstream catalog revision. If GitHub is unavailable, the site keeps its bundled edition.

See the [release checks](docs/PUBLIC-QA.md), [conflict queue format](docs/TRIAGE.md) and [reproducible research briefs](docs/BRIEFS.md).

## Follow public research

The [archive](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html) indexes every tracked path on [blakestone-x/math](https://github.com/blakestone-x/math) main and keeps earlier paths in the [archive history](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?tab=archived). Browse [new commits](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?tab=changes), [manuscripts](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?tab=pdf), [Lean files](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?tab=lean) and [proof sources](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?tab=proof). Read an [Erdős #616 partial result](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?file=Erdos-616-rank-31%2FREADME.md) or follow [a correction to credit](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?file=notes%2FMath_Proofs_Batch10_correction_2026-11-27.md).

For a human-readable starting point, the upstream [ranked research guide](https://github.com/blakestone-x/math#start-here-selected-audited-discoveries--27-december-2026) separates independent internal audits, actual Lean-checked components, conditional results and priority corrections. For example, [the December 27 random k-cycle attribution correction](https://github.com/blakestone-x/math/commit/cc588277e2461f774eb8f42bc5447a8677532121) records earlier author seminar announcements and retains the independent derivation without claiming a new solution. An archive entry alone does not certify the theorem or its novelty.

On a file or folder, **Related problems** checks suggested IDs against this mirror’s catalog. If the sets differ, only IDs present here become links. Even an exact ID match needs a [statement comparison](docs/MATH-ARCHIVE.md#check-suggestions-against-the-catalog) before anyone can credit a result.

Use **File history** to cite a specific edit. Under **About this edition**, the [archive downloads](docs/MATH-ARCHIVE.md#cite-the-index-and-the-manuscript) identify the FMR commit used for the index when GitHub is available. The [version guide](docs/MATH-ARCHIVE.md#verify-an-earlier-version) explains how to compare saved editions and check an earlier manuscript against its own SHA-256. The [import workflow](.github/workflows/math-feed.yml) is scheduled every 15 minutes, subject to GitHub delays. Source claims stay separate from locally verified results.

## What counts as evidence

| Question | Start here |
| --- | --- |
| What is the exact statement and where did it come from? | [Catalog and source coverage](docs/SOURCES.md) · [Data schema](docs/SCHEMA.md) · [Coverage audit](docs/AUDIT.md) |
| Does a formal file exist? Did the statement change? | [Independent Formal Conjectures inventory](docs/FORMAL-INDEX.md) · [Current path comparison](dist/formal-index.json) |
| Was the result checked? | [Review criteria](docs/REVIEWS.md) · [Public ledger](ledger/events.jsonl) · [Formal evidence packets](docs/ATTESTATIONS.md) |
| Who contributed and how can the record be corrected? | [Historical credits](docs/CREDIT-REGISTRY.md) · [Attribution](docs/ATTRIBUTION.md) · [Governance and appeals](GOVERNANCE.md) |
| Can another team reproduce it? | [Lean 4 replay](docs/FORMAL.md) · [Ramsey certificate](docs/COMPUTATION.md) · [Review simulation](docs/QA.md) |

An imported label describes a source’s assessment. A paper, proof filename, vote, compiler run or submission alone cannot close a problem. A complete local review requires separate people to check the target and prior work, then the argument. The ledger excludes participants and declared conflicts by both GitHub login and account ID. Stewards still check independence and possible undisclosed relationships. Opposing approved conclusions on the same statement hash suspend verification. Challenges preserve the evidence and can reopen review.

Use **Compare statements** on an archive file to copy the exact edit for an [offline comparison](docs/SCOPE.md). A reviewer can explain a partial result, record a mismatch or correct a finding while preserving the original report. A later edit needs its own comparison, even if it restores the same bytes.

Check the [receipt history for one problem](docs/QA.md#check-for-pending-receipts) before citing a decision. For Lean and Mathlib evidence, [match the packet to one recorded submission](docs/ATTESTATIONS.md#match-a-recorded-claim) without executing its contents.

## Explore a record

[Goldbach’s conjecture](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#p/GoldbachConjecture.goldbach) connects a finite computation to an open question. Follow the [related results](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/history.html) and inspect the chronology. Compare the [review ledger](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#review) with [source coverage](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#coverage). Each answers a different question.

[Recover an edition offline](docs/RECOVERY.md) · [Run a mirror](docs/DEPLOYMENT.md) · [Present the demo](docs/DEMO.md) · [Download a research brief](docs/BRIEFS.md) · [Check a historical edition](docs/EDITION.md)

## Run the checks

Use Python 3.11 or later and Node.js 22 or later. The offline checks use the standard library. Install `jsonschema` to run optional schema checks. Only the separate compiler replay needs Lean.

```sh
git clone https://github.com/blakestone-x/Finish-Math-Responsibly.git
cd Finish-Math-Responsibly
python3 -m unittest discover -s tests
node --test tests/*.test.cjs
python3 -I tools/audit.py
python3 -I tools/review_status.py
python3 -I tools/api.py --check --dist dist --ledger ledger/events.jsonl
python3 -I tools/formal_index.py --reuse --check
python3 -I tools/credit.py
python3 -I tools/formal.py --check formal/receipt.json
python3 -I tools/certificate.py
python3 -I tools/euler.py --check dist/certificate.json
python3 tools/walkthrough.py
```

The saved Lean transcript check validates the receipt. [Run the compiler](docs/FORMAL.md) to repeat the proof check. Never execute untrusted submissions on a workstation or privileged runner.

## Build on the record

Use the [versioned read API and exports](docs/API.md) or start a local API with `python3 tools/api.py`. Record the Git commit and [manifest](dist/manifest.json) when citing an edition. [Architecture](docs/ARCHITECTURE.md) · [Refresh and CI](docs/AUTOMATION.md) · [Agents](docs/AGENTS.md) · [GitHub Actions](https://github.com/blakestone-x/Finish-Math-Responsibly/actions)

**Development status.** Coverage is partial. The index includes variants, exercises, open questions, settled results and unassessed metadata. The initial published snapshot has 62,810 records. Counts measure records, including duplicates of mathematical ideas across sources. Many entries are links with little history. A selective editorial guide has no authority to certify priority or correctness. The public review walkthrough uses a labeled fixture. Operating a trusted service still requires independent maintainers, human moderation, archival mirrors and an isolated verification service.

Original software uses the [MIT license](LICENSE). Upstream content retains its own rights and attribution requirements. See [source notices](NOTICE.md), [privacy](PRIVACY.md) and [community conduct](CODE_OF_CONDUCT.md).
