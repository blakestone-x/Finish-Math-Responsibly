# How a claim becomes verified

A public issue records when someone shared their work. Every review concerns one fixed statement and one fixed artifact. [The ledger](../ledger/events.jsonl) records the account, time, evidence and decision for each action. Both independent reviewers and a maintainer are responsible for checking the evidence.

A receipt can reach the ledger before the next published review snapshot. On the [review page](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#review) and individual problem pages, check the publication notice before relying on a result. If receipts are pending or comparison fails, read the ledger for challenges, retractions and later decisions on the exact claim. [Compare a downloaded edition](QA.md#check-for-pending-receipts) to see which problem IDs would lose verification.

## Two independent checks

1. **Statement and prior work.** Compare the claimed result with the original source, including definitions, quantifiers, exceptional cases, nontriviality and any extra assumptions. For a disproof, check that the counterexample meets every hypothesis. Cite a dated search for earlier work, related formulations and independent submissions. Use `uncertain` if the evidence is incomplete. A finding of `new` means the reviewer found no prior resolution after a documented search. It cannot guarantee priority.
2. **Argument.** A different person checks the entire proof or counterexample, including any computation it depends on. Publish the reasoning and reproducible evidence. For a formal proof, compare against an independently prepared target. Record the pinned compiler, dependencies, permitted axioms, exact commands and replay logs. For untrusted Lean submissions, use an isolated environment without credentials or network access and [Lean's comparator and external checker guidance](https://lean-lang.org/doc/reference/latest/ValidatingProofs/). Investigate every additional axiom. An unresolved placeholder, changed target or unreviewed assumption blocks approval.

Each reviewer must be a human independent of the authors and of the other review. Recuse yourself for authorship, material assistance, shared incentives or another conflict. A maintainer must check identities, independence, prior work, source equivalence, hashes and reports before merging. Role declarations and reproducibility links are public. The software authenticates GitHub receipts and checks the sequence of decisions. It cannot identify alternate accounts, establish human independence, determine mathematical truth, fetch arbitrary artifacts or run a proof checker.

For work indexed in the research archive, use the [offline comparison guide](SCOPE.md) to document the exact file and statement reviewed. Keep disagreements and corrections. A local finding cannot substitute for the two public reviews.

## Record a submission

1. Open a [claim issue](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=proof.yml). Preserve any earlier discussion, attribution, independent submissions and artifact license. The claim identifier is `FMR-` followed by the issue number.
2. Save an event in a local file called `event.json`. Replace every illustrative value below. Use a catalog ID, permanent public HTTPS links at fixed versions, and the lowercase SHA-256 digests of the exact bytes reviewed. Compute the hashes with `sha256sum statement.txt proof.pdf`. Include the submitter and all contributors with accounts in `participants` and other known conflicted accounts in `conflicts`. Credit contributors without accounts by role in `credits`. Account names omit the @ sign.

```json
{
  "type": "submit",
  "id": "FMR-42",
  "actor": "Author",
  "round": 1,
  "problem": "example-id",
  "title": "Example claim",
  "kind": "proof",
  "credits": "Source and proposer, proof authors, formalizers, related work and licenses",
  "participants": ["Author"],
  "conflicts": [],
  "ai": "Describe models and roles, or write none",
  "statement": "https://example.org/v1/statement.txt",
  "statement_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "artifact": "https://example.org/v1/proof.pdf",
  "artifact_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
}
```

3. Run `python3 tools/review.py --receipt event.json`. Inspect the output, then post it verbatim as a new comment **on the original claim issue** using the named account. The first line includes the submission digest. Keep the comment unedited. Text fields must each fit on one line. Link to a longer report if needed.
4. Copy the comment permalink. Run the following command with that URL, then open a pull request adding the new line to the ledger. Anyone can record a public receipt. Only the actor can post it under their account.

```sh
python3 tools/review.py --record 'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/42#issuecomment-12345' >> ledger/events.jsonl
python3 tools/review.py
```

For a submission, `--record` looks up the other participants and conflicted accounts on GitHub and adds their numeric IDs as [ledger metadata](SCHEMA.md#review-account-ids). Leave `excluded_ids` out of your receipt. The check bars approvals by the submitter or any listed account, including under a different login. The ledger and browser check that each login and numeric ID stay paired throughout the review history, including listed participants and conflicts. A conflict applies to the particular submission. It does not disqualify that account from independent review elsewhere. If a rename breaks consistency, preserve the receipts and flag the mismatch for review.

The lookup records who holds each login at intake. It cannot establish who held it earlier or who controls the account. Check the intended accounts before merging. A missing account blocks intake. On each `--online` replay, an unavailable lookup or changed binding stops publication. Investigate renames and reused logins before proceeding. Preserve the original record.

A submission can be a `proof`, `disproof`, `formalization` or `partial` result. A different statement or artifact requires a new claim issue and new reviews. Cross-link versions, record an objection or withdrawal against the old version when appropriate and preserve its history.

## Record a review or objection

Publish a [review](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=review.yml) or [correction](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml) first. Report doubts even if you cannot complete a full review. Only an affirmative review uses a `statement` or `proof` event. Use a `challenge` to raise a concrete objection.

For each new event, repeat steps 3 and 4 above. Reuse the claim ID, artifact hash and statement hash. Use the current round and the original **submission digest** shown on the submit receipt, even after reopening. Link your full report in `evidence`. Each reviewer posts their own comment on the claim issue.

```json
{
  "type": "statement",
  "id": "FMR-42",
  "actor": "Reviewer",
  "round": 1,
  "submission": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  "statement_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "artifact_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "ai": "none",
  "human": true,
  "independent": true,
  "notes": "Explain exactly which implications, assumptions and boundary cases you checked.",
  "evidence": "https://example.org/review/1",
  "novelty": "uncertain",
  "prior_work": "Record search date, sources, relevant findings and citations."
}
```

| Event | Fields to change from the statement example | Effect |
| --- | --- | --- |
| `statement` | Set `novelty` to `new`, `known` or `uncertain` and explain `prior_work`. | Approves the statement within its declared scope. |
| `proof` | Replace `novelty` and `prior_work` with `method` set to `manuscript`, `formal` or `computational`. | Approves the argument and links the full check. |
| `challenge` | Remove `human`, `independent`, `novelty` and `prior_work`. | Anyone can flag a concrete problem. Recording this event suspends the claim's verified status. |
| `reopen` | Same fields as a challenge. Author links a response to all objections. | Starts a new round with zero approvals, retaining earlier events. Use the old round on the reopen event. |
| `withdraw` | Same fields as a challenge. Author explains why. | Ends a claim before acceptance. |
| `retract` | Same fields as a challenge. Author or one of the current approving reviewers explains why. | Ends an accepted claim, including one under challenge. |

A claim starts as `submitted` and becomes `in_review` with its first approval. Two distinct valid approvals yield `verified` only for a proof or disproof with `new` as the prior-work finding. Other approved work is `reviewed`. Multiple verified claims for a single problem remain visible and count once. Timestamps and merge order never assign priority. Open objections deserve prompt human attention. The published status changes after an event merges and the site refreshes.

If both a proof and a disproof earn two approvals for the same problem ID and statement digest, their summary status becomes `contested`. The problem leaves the verified count even if reviewers disagree about novelty. Both sets of receipts stay visible. Investigate the contradiction and record a challenge or retraction as appropriate. The next replay recomputes the status from the active approvals. Different statement digests still need human comparison.

## Maintainer checks

Use Python 3.11 or later. From a trusted checkout, compare the proposed ledger byte for byte with the base revision's prefix. Check it against one exact catalog ID per line in `ids.txt`. Require these checks before publication. Never grant write credentials to pull request code.

```sh
python3 -m unittest discover -s tests -p 'test_review.py'
python3 tools/review.py --ledger candidate.jsonl --base previous.jsonl --ids ids.txt --online --output dist/reviews.json
```

`--online` checks every event against [GitHub's issue comment API](https://docs.github.com/en/rest/issues/comments#get-an-issue-comment), including the permalink, account ID, login, original creation time, unedited body, and digest over the full public payload. Set `GITHUB_TOKEN` to a read-only token with issue access for higher rate limits. The command rejects a nonempty public export without online checks and an ID list. Offline replay only checks structure. Review publication needs GitHub to remain available. If a receipt disappears, is edited or changes identity, stop publication, flag the affected claim for investigation and preserve the earlier record. A digest is a reproducible content identifier. Authentication relies on GitHub and on the integrity of the trusted checkout and protected branch.
