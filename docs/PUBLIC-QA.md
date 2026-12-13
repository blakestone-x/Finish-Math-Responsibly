# Public demo checks

The [bundled edition](../dist/manifest.json) checked on 12 December 2026 at upstream revision `cb02f5fb46dc` had 62,810 active records, 52 source conflicts and an empty [local review ledger](../dist/reviews.json). The offline checks below passed. Run them from the repository root with Python 3.11+ and Node.js 22+.

```sh
set -e
python3 -I tools/audit.py
python3 -B tools/walkthrough.py
for suite in test_site test_reference test_review test_receipt_builder 'test_sub*'; do
  python3 -B -m unittest discover -s tests -p "$suite.py"
done
node --test tests/*.test.cjs
```

These commands check bundled files, internal links, guide formulas, credit views and receipt handling. The submission tests use simulated GitHub responses. The walkthrough’s temporary verification disappears on challenge. Reopening starts round two with zero approvals.

## Archive and receipt checks

Use **Updates** on the [archive](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html?tab=changes) to select a file with several edits. Compare the commit, digest and copied citation with the selected update. The [archive tests](../tests/archive-view.test.cjs) exercise the pinned reader, removals and legacy editions. An imported manuscript remains an unreviewed claim.

The research intake checker rejects account IDs outside the browser's exact integer range, contradictory account bindings and empty URL ports. On 13 December 2026, [synthetic tests](QA.md#check-for-pending-receipts) checked the pending review report against research history, including a collaborator listed under another login on a different problem. The command rejects the mismatch and the browser suppresses counts and claim links. Review links now accept a query containing an email address or a fragment ending in a colon while still rejecting embedded credentials and empty ports. Research evidence retains its stricter rule against `@` anywhere in the URL. They cannot establish a person's identity across unrelated services. [Signed recovery tests](QA.md#check-signed-recovery) use temporary keys. Independent archival custody remains open.

The [credit receipt tests](QA.md#check-credit-and-review-receipts-together) use synthetic votes and reviews. The catalog and draft editor compare review comment IDs with historical credit approvals. The API and recovery checks also rebuild the register. On 13 December 2026, [offline refresh tests](QA.md#check-attribution-updates) reproduced an earlier bug where a valid correction reached the receipt checker while the directory and search still showed the old name. The browser now replays the register before displaying updates. Tests cover correction, withdrawal, appeal, invalid indexes and downloads using synthetic histories. No public decision was created.

On 13 December 2026 the [archive checks](QA.md#check-archive-suggestions) found all 331 distinct suggested IDs across 218 linked folders in the 62,810-record catalog at [this edition](https://github.com/blakestone-x/Finish-Math-Responsibly/tree/e4b63284aabe922d6540a7f07576202c30d82339/dist). These are identifier checks only. Synthetic tests cover missing IDs, mismatched editions, unavailable catalogs and withdrawn suggestions. No mathematical status or credit follows from this check.

## Edition consistency

On 13 December 2026 the [refresh tests](QA.md#check-a-refresh-across-publications) advanced a simulated GitHub branch while the browser was loading records. The reader kept all downloads on the opening commit. Refused requests, contradictory catalog metadata and inconsistent contributor accounts left the bundled edition usable. These tests use synthetic activity. They cannot establish that a mirror has the newest edition. Separate tabs can resolve different commits. Compare the FMR commit and the upstream source revision before reconciling a discrepancy.

## Collaboration history

The index and API can find research summaries and contributor logins. A request stays in the historical record after its author closes it. Follow the original issue and closure links to read the context. [Synthetic intake tests](QA.md#check-a-research-intake) cover these states. A real multi-person intake and independent review are still outstanding.

The recovery workflow reports pending research events separately from pending proof reviews. A current local report does not prove that GitHub has no later activity.

## Reading the demo

- **Source labels.** Binary Goldbach shows *Listed open*, ternary Goldbach *Known result* and abc *Claimed*. Proof filenames do not establish correctness. The raw Goldbach and Legendre references include incorrect twin-prime links. Follow the corrected reference on the record and compare the pinned statement.
- **History.** Research history shows cited milestones. Record history shows import changes. A metadata update can leave the status unchanged. Check *Coverage* for the loaded edition. Guides stay bundled. Credit histories can update independently of the catalog. Download the displayed register from the contributor directory.
- **Before posting.** The receipt editor keeps its opening snapshot. Save your draft, then check the latest claim, round and objections on GitHub. Posting and ledger intake require separate actions.

Offline checks cannot confirm the deployed files, external link availability or GitHub identities. After deployment, [check the mirror](DEPLOYMENT.md) and compare its catalog hash with the intended release.

## Live demonstration on 12 December 2026

The published index opened without an application login. A search for the credited OEIS author Felice Russo returned A045917 with a link to the original entry. The public review exercise advanced through two approvals, a challenge and a fresh round with zero approvals. The submission editor checked its catalog and accepted the binary Goldbach ID. No public test issue or receipt was posted. The browser checked all 32,768 triangle witnesses and the five-point counterexample.

Narrow browser frames at 330 and 390 CSS pixels exposed overlapping status controls. After repair, the category controls had disjoint bounds and the 390-pixel index had no document overflow. The 330-pixel record rendered its mathematical statement and source link. These checks do not establish assistive-technology compliance or replace testing on physical devices.

The [fixed fifth-power check](EULER-LEAN.md) passed. The [Mathlib replay](MATHLIB.md) returned identical receipts on two hosted runners. Both share important dependencies. External academic review, real multi-person intake, lost-host recovery and safe execution of arbitrary submissions remain open checks in the [roadmap](../ROADMAP.md).
