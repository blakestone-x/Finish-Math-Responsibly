# Credit register

[Download the register](../dist/credit.json) to trace contributions, sources and changes by problem or public name. You can [request a correction](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml) without preparing JSON. Cite the problem ID, credit event ID, affected version, proposed wording and public evidence. A steward can prepare the entry through a public pull request.

The register and the [mathematical review ledger](REVIEWS.md) serve separate purposes. A documented attribution records what the cited source supports. It gives no proof approval, exclusive priority, identity verification or permission to reuse a work. A gap report, an author's response and the publication of a disputed argument can all have documented authorship.

## Read a correction online

The [contributor directory](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#credits) starts with the bundled history and checks for additions. It rebuilds each decision and checks both indexes before displaying a new edition. Use **Download credit register** for the history on screen. The download contains the parsed records, so use the original files at a fixed commit for byte-level comparisons.

Problem search uses current documented credit names. Earlier, disputed and withdrawn names remain visible in the directory and on profiles with their history. A name may also occur independently in a source byline, guide or research note. A rejected or unavailable update leaves the bundled records in place. Check the public register for later corrections before citing a result.

## Find a history

Run these commands from a checkout with Python 3.10 or later. They use local files.

```sh
python3 -I tools/credit.py --contributor 'Terence Tao'
python3 -I tools/credit.py --problem 'CollatzConjecture.collatz_conjecture'
python3 -I tools/credit.py
```

The first two commands print JSON arrays. A missing label returns an empty array. Read each history's `status` first. A `documented` history points to its current event ID. A `disputed` history preserves the last version while an objection is pending. A `withdrawn` history has no current version. Earlier names remain searchable after a correction. Check the current contribution list before quoting a credit.

In the download, `schema` is 1. Both `byContributor[displayName]` and `byProblem[catalogId]` list root event IDs. Look up each ID in `records`. Its `history` lists **zero-based positions** in `events`, oldest registration first. Its `current` is a position or null. The command-line view expands these positions to complete events and uses event IDs for current versions. Use event IDs in citations. Treat all strings as untrusted text when displaying data.

Display names are exact, case-sensitive labels. Two people can share a name. A label can also refer to a group, alias or tool. The index neither infers identity nor merges different names. The literal `unknown` stays in the event and has no contributor index entry.

## What the dates mean

The starting selection follows the [dossier timelines](../dist/dossiers.json) and their supporting literature. It covers selected contributions and leaves gaps. For example, the [Collatz survey in Tao’s introduction](https://arxiv.org/pdf/1909.03562#page=2) credits Terras and Everett independently. The two entries use their respective publication years. The [Goldbach verification](https://www.ams.org/mcom/2014-83-288/S0025-5718-2013-02787-1/S0025-5718-2013-02787-1.pdf) has an online publication date in 2013 and a print date in 2014. The record explains which one it uses.

Follow the [attribution guide](ATTRIBUTION.md) when comparing versions. Keep independent discoveries separate. Distinguish a later account from a contemporary public record. Preserve the source's author order and credit joint work jointly where the division of labor is unknown. Explain any limits of a date, report an inconclusive search, and avoid inferring priority from list order, registration time or a file digest.

## Append an entry

Start from the latest register. Inspect the cited record, compare the exact statement, check for earlier claims and ask about missing roles. Keep private material out of the public history under the [privacy policy](../PRIVACY.md). Prepare a UTF-8 JSON object in `event.json`. Existing `record` events in the download give working examples of the format.

| Field | Required content |
| --- | --- |
| `id` | New permanent event ID, starting with a lowercase ASCII letter, then lowercase letters, digits or hyphens. Maximum 80 characters. |
| `type` | `record` for a new attribution. Changes use the types below. |
| `problem` | Exact catalog ID, including any variant suffix. Archived IDs remain valid. |
| `recorded` | Date of registration in UTC, YYYY-MM-DD. |
| `date` | Date of the event described, using YYYY, YYYY-MM, YYYY-MM-DD or `unknown`. |
| `basis` | `primary` for a direct source, `secondary` for a retrospective, `attestation` for a public custodian statement or `discussion` for a public thread. |
| `evidence` | Public HTTPS link. Prefer a fixed version or archive. |
| `note` | Scope and limits, including what the date establishes. For changes include the reason, decision reference and remaining uncertainty. |
| `contributions` | Ordered list for `record` and `correct`. Each object gives `name`, `role`, `contribution` and `source` as in the [credit schema](../schemas/credit.json). Cite the version, pages or other locator. |
| `artifact_sha256` | For a fixed artifact, the lowercase SHA-256 of its exact bytes. Omit it for a historical citation without a preserved artifact. |

Use nonempty printable single-line strings, at most 8,000 characters each, without surrounding whitespace. Distinguish an AI tool's specific work from the accountable operator's checks. For a local claim, cite its receipt and compare its problem and artifact digest before merging. The validator checks structure and catalog membership. It cannot judge historical evidence, discover omissions or confirm the contents of an external artifact.

```sh
python3 -I tools/credit.py --append event.json
```

For a separate [version 1 credit file](../schemas/credit.json), leave `contributions` and `artifact_sha256` out of the event. Use the following command in place of the one above. Both files must name the same problem.

```sh
python3 -I tools/credit.py --append event.json --sidecar artifact-credit.json
```

The command validates the existing register, appends the event, rebuilds the indexes and replaces the local file. Review the diff and submit the changed register for review. File order records registration only.

## Correct or contest a record

Every change carries the common fields, the same problem, a new ID and `previous` pointing to the **latest event ID** of that history.

| Type | Effect |
| --- | --- |
| `correct` | Replace the full contribution list for the same artifact. Preserve its digest or its absence. A different artifact needs a new record. |
| `dispute` | Flag an objection or an appeal. Further evidence can extend a pending dispute. |
| `uphold` | End a dispute while retaining the preceding version, including a prior withdrawal. |
| `withdraw` | End a dispute by withdrawing the credit from current display. The earlier events stay visible. |

For an uncontested factual error, cite the public correction directly. An objection puts the attribution in dispute until two uninvolved people with relevant expertise agree under the [governance rules](../GOVERNANCE.md). A subsequent change to an adjudicated credit also requires fresh agreement. Leave disputes pending if independence or agreement is missing. Separately challenge any affected mathematical review.

1. Publish the proposed decision and full evidence for comment. Include the response opportunity, expertise, disclosures and recusals. Prepare the proposed event with the current date in `recorded`. Omit `approvals` for now.
2. Each eligible reviewer checks the history and proposal, then runs `python3 -I tools/credit.py --decision event.json`. Include the same `--sidecar` option if applicable. A reviewer who agrees posts the exact output followed by one line of their own reasons in a new comment on the project issue. Retain the blank lines. Use a fresh comment for any change.
3. Set the final registration date and add an `approvals` array. For each decision include the numeric GitHub user ID in `actor_id`, the full issue comment link in `url` and that comment's exact final line in `reasons`. Append with `python3 -I tools/credit.py --append event.json --online --review-ledger ledger/events.jsonl`, including the same sidecar if used.
4. Link the result from the original discussion. For an appeal append another `dispute` and seek new reviewers. Previous decision makers on this history cannot decide it again.

Keep all approvals for a single decision on the same project issue so readers can see the reasons, objections and recusals together. Both offline replay and online publication reject a split set of approvals. A later appeal may use its own issue. Link the two discussions and retain the original votes.

The approval digest covers the pair of the full prior history and the proposed event, excluding the proposal's eventual `recorded` and `approvals` fields. The validator hashes compact sorted-key UTF-8 JSON with SHA-256. Online checking uses only the project GitHub comments API. It checks the link, unedited text, timing, account ID and user account type. Distinct accounts alone cannot prove that two people are independent, human or qualified. A steward must check those facts and the reasons before publication.

## Check a release

```sh
python3 -m unittest discover -s tests -p 'test_credit*.py'
python3 -I tools/credit.py --review-ledger ledger/events.jsonl
python3 -I tools/credit.py --review-ledger ledger/events.jsonl --base earlier-credit.json --online
```

Use a separate comment for every approval. With `--review-ledger`, the checker replays every review event offline, including challenges and withdrawn claims. A credit decision cannot reuse any of those GitHub comment IDs, even under a different issue number. Separate comments in the same thread are allowed. Ordinary evidence links may cite the original receipt. This rule does not establish that two people are independent.

Without `--review-ledger`, the command checks the credit register alone. The `--online` flag authenticates credit decisions. Run `python3 -I tools/review.py --online` separately to authenticate review comments.

Use a trusted previous download for `--base`. The old events must be an unchanged prefix, allowing insignificant JSON formatting differences. Without a base, validation can only establish internal consistency. For pull requests, run the base commit's `credit.py` and `review.py` together in an isolated directory against the trusted `--catalog` and candidate `--registry`. The validator rejects altered indexes, forks, duplicate IDs, invalid dates and unsupported roles. It never visits arbitrary evidence URLs. A missing decision comment blocks online validation. Preserve the trusted copy and follow the [recovery guidance](AUTOMATION.md).
