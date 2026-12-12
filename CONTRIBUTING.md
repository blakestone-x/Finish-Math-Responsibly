# Contribute to Finish Math Responsibly

Anyone can read, reuse and improve the project. No payment, sponsorship or institutional affiliation is required. Please read the [code of conduct](CODE_OF_CONDUCT.md). If you work with a model, see the [agent guide](docs/AGENTS.md).

## Choose a contribution

| I want to… | Start here |
| --- | --- |
| Add a missing problem | [Propose a question](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=new-problem.yml) with its source and best available status evidence. |
| Record a proof, counterexample, partial result or formalization | [Submit a result](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=proof.yml) with a stable version and an argument others can check. |
| Check a specific version | [Post a review](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=review.yml) and follow the [review procedure](docs/REVIEWS.md). |
| Flag an error, challenge a claim or restore credit | [Request a correction](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml). A precise objection is enough. |
| Improve the software or docs | Search [issues](https://github.com/blakestone-x/Finish-Math-Responsibly/issues) and open a focused pull request. |

Use one issue per contribution. Search for aliases, earlier results and equivalent statements first. If a finding is already under discussion, add new evidence there. When two people independently reach a result, keep both receipts and link them.

## Preserve the record

1. **Cite the question.** Give the original source, its version or date, and the catalog ID. If a problem has several formulations, identify the one you addressed.
2. **Freeze your work.** Link the statement and artifact at fixed versions. Hash the exact files, for example with `sha256sum statement.txt proof.pdf`. A branch link can change. State any restrictions on reuse.
3. **Credit each role.** Distinguish who asked the question, found the proof, wrote it up, formalized it and checked it. Cite relevant earlier versions, independent work and tools. Describe what people personally verified.
4. **Keep the receipt.** The issue URL and GitHub creation time document when a submission arrived. The issue body is editable. Preserve the original version, record changes separately and link each revision. Neither review order nor merge order determines priority.
5. **Bind the review.** Follow [the ledger instructions](docs/REVIEWS.md) for the account-bound evidence comment and event. Maintainers check the evidence before merging. Issue closure, passing software tests and imported statuses cannot certify a result.

Two independent people assess a result, one checking the intended statement and prior work, the other checking the argument. Disclose conflicts and recuse yourself from approving work you helped produce. Explain any failed checks. If the evidence changes, link a correction and preserve the earlier decision. A new statement or artifact needs fresh review.

## Code and data changes

Fork the project, create a branch, run the checks in the [README](README.md) and explain the effect of your change. Include a regression test for changed classification or review rules. For a source change, document provenance, reuse terms, stable IDs, how to recognize partial downloads, and the effect on counts. Keep generated files reproducible from their inputs.

Contribute original project code under the [MIT license](LICENSE). A software license does not transfer rights to third-party content. Preserve source-specific attribution and terms. If permission is unclear, submit a reference to the work and your own explanation. Keep ads, tracking scripts and paid ranking out of the project.
