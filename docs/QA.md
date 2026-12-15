# Reproduce the review walkthrough

For a full snapshot including the real ledger, use the [offline recovery drill](RECOVERY.md). Reproduce the archive tests with `python3 -m unittest discover -s tests -p test_recovery.py -v`. They use temporary Git repositories to check exact committed bytes, offline recovery, invalid archives and refusal to overwrite prior work.

## Check signed recovery

Run `python3 -m unittest discover -s tests -p 'test_sign*.py' -v`. The parser tests cover expired, revoked, ambiguous and unsupported signatures. The integration tests require GnuPG and a working signing agent. They create disposable keys in a temporary directory, sign synthetic records and check restoration with a signing subkey. Review any skips before reporting coverage. A wrong primary key, a substituted record, an unexpected commit or an invalid archive must leave no restored directory. See [signed recovery](RECOVERY.md#check-a-signed-edition) for the separate custodian procedure.

## Synthetic claims and reviews

**Synthetic example only.** The names, account IDs, timestamps, files, attestations and search results are fictional. The example exercises software. It provides no mathematical evidence or credit.

From a trusted checkout with Python 3.11 or newer, run these commands from the repository root. No account, network connection, token or additional packages are needed for the walkthrough.

```sh
python3 tools/walkthrough.py
python3 -m unittest discover -s tests -p 'test_walkthrough.py' -v
python3 -m unittest discover -s tests -v
```

The first command replays the example and compares it byte for byte with [the published walkthrough](../dist/walkthrough.json). A mismatch returns a nonzero exit code. The second checks the example, publication safeguards and catalog. The third runs the full suite. Some tests print counts from small synthetic catalogs.

| Synthetic event | Result | Review round | Approvals on record | Counts as verified in the example |
| --- | --- | ---: | ---: | --- |
| Submit | submitted | 1 | 0 | No |
| Statement and prior work | in_review | 1 | 1 | No |
| Proof | verified | 1 | 2 | Yes |
| Challenge | challenged | 1 | 2 | No |
| Reopen | submitted | 2 | 0 | No |

The challenge suspends verification and preserves both earlier reviews. The author responds on the same files. Reopening starts a fresh round. The event itself refers to round one. Reviewers must now cite round two and the original submission digest.

## What runs

[The generator](../tools/walkthrough.py) writes temporary event files and invokes the [review command](../tools/review.py) in process. For each step it generates a receipt, records a simulated issue comment, appends a candidate line, checks the previous bytes as a prefix and replays all receipts with the temporary problem ID list. Only the GitHub comment fetch is simulated. Each result comes from the saved summary for that step. The temporary directory is discarded on exit.

The public example omits GitHub receipt URLs, timestamps and account IDs. Its payloads cannot be replayed directly as ledger lines. The source links use the reserved `.invalid` domain. Never post these examples. Real claims follow the [review procedure](REVIEWS.md) and require actual GitHub receipts, evidence and independent human checks.

When the example changes intentionally, run `python3 tools/walkthrough.py --write` to regenerate only `dist/walkthrough.json`. Inspect the diff and rerun the tests. The generator never writes the live ledger or the public review summary.

## Check reviewer exclusions

Run the account checks offline with synthetic GitHub responses.

```sh
python3 -m unittest discover -s tests -p 'test_review.py'
python3 -m unittest discover -s tests -p 'test_submission_roundtrip.py'
node --test tests/continuity.test.cjs tests/review-accounts.test.cjs
```

The tests follow the form output into the ledger and back into the browser. They check that a listed collaborator or conflicted account cannot approve under a new login. They exercise a reopened claim, altered account IDs, reused logins and an unavailable lookup. A failed online check must leave the previous review export unchanged. The browser must reject an invalid bundled history and keep a valid bundle when a remote replacement fails. IDs appear in the ledger history and stay outside the signed-off receipt text.

These checks use isolated test files. The public walkthrough remains a solo submission. The next live test requires consenting people, independent role checks and an actual public record.

Run `python3 -m unittest discover -s tests -p 'test_credit.py'` for contested attribution. Synthetic comments with matching decision text but different issue numbers must fail even when both responses match their individual URLs. A new appeal with fresh decision makers can use a different issue. The mocked API also exercises non-integer account IDs.

For review histories, test both directions of an identity mismatch. One login cannot point to two IDs, and one ID cannot point to two logins. Check actors against listed collaborators and conflicts across claims, including when the actor appears first. A consistent account can still challenge its own team's work and review an unrelated submission when eligible.

## Check a review export

```sh
python3 -I tools/api.py --check --dist dist --ledger ledger/events.jsonl
python3 -m unittest discover -s tests -p 'test_review_export.py'
python3 -m unittest discover -s tests -p 'test_brief.py'
```

The first command compares the distribution to the complete ledger. A newly appended receipt may still be waiting for publication. The [recovery drill](RECOVERY.md) checks that the published history matches an initial segment of the archived ledger and separately replays all events. For serving a current edition, require the full comparison after refresh.

Synthetic cases include an omitted challenge, conflicting reviewers, interleaved submissions, forged verification flags and a modified brief with a recomputed digest. These checks detect inconsistencies. A fabricated but internally consistent history still needs independent source authentication.

## Check credit and review receipts together

Run from a trusted checkout before publishing a credit decision or restoring an edition.

```sh
python3 -I tools/credit.py --review-ledger ledger/events.jsonl
python3 -m unittest discover -s tests -p 'test_credit*.py'
python3 -m unittest discover -s tests -p 'test_brief.py'
```

The [synthetic histories](../tests/test_credit_receipts.py) reuse a comment across two problems and test a late challenge against an earlier vote. Both must fail. Two different comments in one thread must pass the uniqueness check. Test even superseded decisions and keep all original records when investigating an overlap. A clean offline check cannot tell who posted a comment or whether it was edited.

## Check attribution updates

```sh
python3 -m unittest discover -s tests -p 'test_credit_browser.py'
node --test tests/activity.test.cjs tests/continuity.test.cjs tests/site.test.cjs
```

The [comparison tests](../tests/test_credit_browser.py) pass the same parsed histories to the Python and browser validators. Check each stage of a dispute, withdrawal, appeal and restoration. Reject a changed artifact, a reused decision maker or a contributor index missing an earlier name. The shipped register must also replay against the catalog.

The [refresh tests](../tests/activity.test.cjs) exercise the site with local test responses. A correction must reach the directory, profile, search and download even when the catalog is unchanged. A stale index, rewritten event or failed catalog build must leave the previous edition usable. An existing download button must still export the history shown alongside it.

Browser replay checks parsed values. Parsing can hide repeated JSON keys and the distinction between an integer and a decimal with the same value. Browser URL parsing can reject malformed hosts accepted by Python. Keep the raw file checks and online GitHub authentication in the publication process. These checks do not establish historical priority or human independence.

## Check a refresh across publications

```sh
node --test tests/activity.test.cjs tests/coverage-edition.test.cjs tests/submit-credit.test.cjs tests/triage-edition.test.cjs
python3 -m unittest discover -s tests -p test_submission_roundtrip.py
```

The [catalog test](../tests/activity.test.cjs) moves a synthetic branch after the manifest request. A different, valid review history is available at the new tip. Every update request must still use the original commit. Check both an unchanged catalog and a replacement. The editor must reject an account mismatch across research and review events. The queue must preserve active filters when the reader chooses to switch editions.

For a mirror drill, load Coverage, the conflict queue and the editor. Compare each reported FMR commit with the data requests for that page. Check that refreshed downloads use the full commit, even for a credit-only change. Guides and direct references stay bundled. Block the API lookup and reload. Confirm that local search, filters and draft preparation still work and the page warns that public updates could not be confirmed. Do not post test receipts. A separate request for pending ledger events may still succeed.

## Check for pending receipts

Run these commands from the same trusted checkout.

```sh
python3 -I tools/research.py --review-ledger ledger/events.jsonl
python3 -m unittest discover -s tests -p 'test_paired_receipts.py'
python3 -I tools/review_status.py
python3 -I tools/review_status.py --problem GoldbachConjecture.goldbach
python3 -m unittest discover -s tests -p 'test_review_status.py'
node --test tests/continuity.test.cjs tests/review-status.test.cjs
```

The first command checks research against every review receipt, including later reviewers, collaborators and declared conflicts. The isolated tests use copies of the two validators and synthetic histories. For a proposed change, pass the candidate paths with `--registry` and `--review-ledger`, and the trusted earlier research registry with `--base`. Check the earlier review ledger separately with `review.py --base`. The research command always replays reviews offline, even when asked to authenticate research issues online.

The status command requires `credit.json` and `research.json` alongside `reviews.json` and `catalog.json.gz`. It compares the exported claims with the first matching number of events in the ledger, preserving submission order and per-claim order even when reviews interleave. It then replays the entire ledger against the catalog. A shorter ledger, divergent prefix or invalid later event fails the check.

- `current` means the two local files agree. Both can be stale.
- `pending` means more receipts have been recorded. Check `pending_events`, `pending_claims` and `pending_challenges`. The last count includes challenges even if a response followed.
- `verification_removed` lists problem IDs that would lose their published verified status after replay. It does not enumerate every challenged claim. A different accepted claim can keep a problem on the list of verified IDs.

The recovery job adds counts to its public summary. A pending result is allowed for an intake commit. Keep using the full-ledger API check for publication. Offline replay neither authenticates comments nor awards verification.

The browser checks on opening a review or problem page. It reuses a request for up to one minute and compares the retrieved copy with the displayed snapshot. Reload before citing. The review page shows totals across all problems. A problem page counts only that ID and links each affected claim to its original issue. The optional `--problem` filter gives the same breakdown in the `affected` array. Both the browser and the command check the full ledger against the entire displayed research history before filtering. A conflicting account on another problem blocks the report. The site shows a warning and the command exits without writing counts. A problem can have no missing receipts while another has an open challenge. The browser expects UTF-8 JSONL as emitted by `review.py --record`, with a final newline on each record, up to 512 KiB per line and 4 MiB total. A noncanonical, oversized, unavailable or inconsistent file leaves a warning and a link to the public ledger. Test network failure and a pending challenge with the offline fixtures above. Never append fixture receipts to the public ledger.

## Check a research intake

Run the checks below in a trusted checkout. The synthetic cases exercise author-only updates and closures, rehashing a changed brief, identity conflicts with review participants, edits on uncurated problems and interleaved events. The recovery fixtures compare the old briefs to a verified registry prefix and then regenerate and check a complete current collection.

```sh
python3 -m unittest discover -s tests -p 'test_brief*.py'
python3 -m unittest discover -s tests -p test_api.py
node --test tests/activity.test.cjs tests/continuity.test.cjs
python3 -I tools/brief.py --recover dist/assignments.json --dist dist
```

A [pending report](BRIEFS.md#recover-during-research-intake) permits archival recovery. Require strict replay before serving an edition as current. The fixtures create no public issues or credit.

## Match a formal packet to a receipt

Run `python3 -m unittest discover -s tests -p test_attestation.py` for synthetic data-only checks. [Claim matching](ATTESTATIONS.md#match-a-recorded-claim) requires the same problem, statement, artifact, submission and current round. Repeat after a challenge and check the replayed status. A successful comparison confers no approval.

## Check a statement comparison

Run `python3 -m unittest discover -s tests -p 'test_scope*.py'` and `node --test tests/archive-view.test.cjs`. The [workflow tests](../tests/test_scope_cli.py) trace a partial finding, a mismatch and a correction. They also restore the same bytes at a different commit. The earlier report must still replay against its own edit and fail against the restored edit. Check that a trusted final digest detects truncation. A challenged ledger claim must remain challenged even if the local report says `exact`.

For a real example, use these public files as data only. Save the raw files without changing line endings.

- Save the entire [pinned Lean file](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/ErdosProblems/616.lean#L44) as `616.lean`. The theorem asks for all ranks starting at three and contains a placeholder.
- Save the [rank 31 README](https://github.com/blakestone-x/math/blob/d01f93011a03e1ccd4c19576148fb433d659f963/Erdos-616-rank-31/README.md) as `rank31.md`. Its authors describe partial progress.

```sh
python3 -I tools/scope.py prepare --problem Erdos616.erdos_616 \
  --statement 616.lean --source 'https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/ErdosProblems/616.lean#L44' \
  --path Erdos-616-rank-31/README.md --commit d01f93011a03e1ccd4c19576148fb433d659f963 \
  --artifact rank31.md
```

Expect a blank [comparison draft](SCOPE.md) for an 8,851-byte artifact. Substitute the [earlier README](https://github.com/blakestone-x/math/blob/a8db9b9eddd0078c23b5531dafecbeb1cda48f85/Erdos-616-rank-31/README.md) without changing the commit. The command must fail. These checks establish file identity only. No reviewer or finding is supplied.

## Check an archive publication

Run `node --test tests/archive*.test.cjs` and `python3 -m unittest discover -s tests -p test_math_poll.py`. The tests use controlled responses for a moving branch, inconsistent manifest metadata, unavailable downloads and a later successful refresh. The workflow tests check that a change to the shared commit resolver or the archive page forces a rebuild and defers publication from an older checkout.

1. Open the [archive](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html). Under **About this edition**, check that both download URLs contain the same full FMR commit as the publication link. Compare the downloaded manifest’s `revision` to the **math** source link at the top. Check the compressed bytes with `sha256sum math-feed.json.gz`.
2. On a test mirror, block the GitHub API and reload. Expect local links and a usable bundled index. Unblock the API and reload. An identical payload should update the download links without replacing the search field or opening a refresh prompt.
3. With an older mirror, open a manuscript that changed upstream. While the refresh offer is pending, the downloads must still match the visible edition. Accept the update and check both links again. If a cached manifest and body disagree, the reader must keep the last intact pair.

## Check archive suggestions

Run `node --test tests/archive*.test.cjs` and `python3 -m unittest discover -s tests -p 'test_math_*.py'`. The [catalog tests](../tests/archive-catalog.test.cjs) compare the bundled IDs with an independent UTF-8 sort. Synthetic cases cover mixed editions, duplicate IDs, damaged gzip data and a contradictory suggestion in another folder.

Open the [Erdős 616 folder](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?folder=Erdos-616-rank-31). Follow the exact problem ID and check the return link under **Related research files**. On a test mirror, block the catalog download and reload the folder. The link should be unavailable while the archive remains navigable. The [view tests](../tests/archive-view.test.cjs) check navigation during validation and the [problem tests](../tests/archive-backlinks.test.cjs) check that late responses cannot restore a removed suggestion.

## What the checks cover

For archive history, run `python3 -m unittest discover -s tests -p 'test_math_*.py'` and `node --test tests/archive*.test.cjs`. The poll tests run the workflow’s decision on local Git trees, including a multi-commit push that ends with an unrelated edit. Offline fixtures cover deletion, restoration, missing digests in old editions, changed historical bytes, malformed pins and recommitted identical content. Reader tests check that the requested edit, the file opened and the copied citation agree. They do not establish availability of remote files.

The tests verify the status, approvals, novelty, round and eligibility after each step. They also change a recorded review to confirm that a mismatch blocks export. They check catalog bytes against the manifest, reconcile counts and unique IDs, require a source or formal link, and check for fixture leakage. A matching hash establishes consistency with the checked-out manifest. Authenticity depends on the trusted checkout and the upstream evidence.

These checks do not contact GitHub, test deployment, resolve external links, validate licensing, determine identity or independently verify mathematics. See [automation](AUTOMATION.md) for publication checks and [data credits](../NOTICE.md) for source attribution.
