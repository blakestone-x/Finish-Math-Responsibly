# How the public record updates

## Pull requests

[Check contributions](../.github/workflows/check.yml) runs the Python suite, checks the syntax of every top-level JavaScript file in `dist/` and runs the Node tests. That runner has read-only access. It builds and replays the conflict queue on a temporary copy of the catalog, manifest and journal. A separate runner reads the candidate ledger and registries as data. It takes the validators and catalog IDs from the base commit. Wait for a new problem to enter the published catalog before recording a claim, research activity or a credit decision for it.

| Record | What the receipt job checks |
| --- | --- |
| [Claim ledger](../ledger/events.jsonl) | Earlier bytes are an exact prefix. Each event matches the original GitHub comment, account and reviewed version. |
| [Research](../dist/research.json) | Earlier events remain in order. Each event matches the author's public issue and satisfies the [collaboration rules](API.md). |
| [Credit](../dist/credit.json) | Earlier events remain in order. Replaying the history reproduces its indexes. Required decisions have distinct, eligible account IDs and public approval comments tied to the same event. |

Before the authentication step, the receipt job replays the full proposed ledger against the base catalog and compares its account bindings with the proposed research registry. It also checks every proposed and historical credit vote against all review comment IDs, including receipts awaiting export. This catches a new review that conflicts with unchanged research, and vice versa. A login must point to one account ID and each ID to one login, ignoring case. Participants and declared conflicts count even when they never post a comment. A mismatch requires investigation. Preserve the original receipts.

The [offline comparison](QA.md#check-for-pending-receipts) also runs during refresh and recovery. Only the separate online checks establish consistency with public receipts. Stewards still need to assess independence, mathematical validity, attribution and priority.

Contributors edit the source inputs. Once a generated file exists on the base branch, the receipt job rejects manual changes or removal. During initial setup include all seven generated files. Without a trusted base catalog the claim ledger must be empty. A new research registry starts empty. Initial credit entries may document sources, with no dispute decisions or approval votes. Review those sources and all new workflows and validators carefully before merging. Proposed workflow changes can affect the checks themselves.

## Edition recovery

[Rehearse edition recovery](../.github/workflows/recovery.yml) runs read-only on main pushes, daily at 06:43 UTC and on manual dispatch. It packs the triggering revision twice, compares the archives, restores into a new directory, compares all files against checkout and replays stored evidence and indexes. The [recovery guide](RECOVERY.md) explains the seven-day artifact and the separate trust checks needed for an independent mirror. The job summary includes [brief replay and pending research counts](BRIEFS.md#recover-during-research-intake) separately from review status. This job cannot publish to main, update the live site or approve research.

## Refresh and publication

[Refresh catalog and receipts](../.github/workflows/refresh.yml) runs after a push to `main`, daily at 05:27 UTC and on manual dispatch. Only the official repository's `main` branch can publish. A newer run cancels an older run for the same branch. A fork can reproduce the build locally. Independent operators should update the repository guard, receipt origin and public links together.

1. Run the offline checks and save the starting catalog, manifest and change log for comparison. On a push, use the earlier revision's validators and histories to check append-only changes where those histories exist.
2. Pin one revision of [open-math-agents](https://github.com/lefttosolve2/open-math-agents). Read selected JSON blobs and list proof filenames from that revision. The importer never checks out upstream programs or runs a submitted proof.
3. Rebuild the catalog and [audit](AUDIT.md) it against the input bytes and preceding snapshot. Inspect the findings even when the audit passes. A proof filename establishes only that a file is present. Generate the [conflict queue](TRIAGE.md) from this audited snapshot and require a byte-for-byte offline replay.
4. Recompute the [Formal Conjectures path index](../tools/formal_index.py) for the new catalog fingerprint. Reuse the validated inventory when the source pins match. If reuse fails, fetch both pinned Git trees and check their license and paths. Replay the result offline and compare it byte for byte.
5. Recheck claim receipts, research issues and required credit approvals with read-only GitHub access. Resolve each distinct additional participant or conflicted login once per ledger replay. Compare IDs with the original [account bindings](SCHEMA.md#review-account-ids). Rebuild the local review summary.
6. Without the token, generate [research briefs](BRIEFS.md) for every curated dossier using the refreshed catalog, manifest and reviews together with the checked-out dossiers and research activity. Validate the digests and replay the export against the same inputs. A mismatch stops the build. Run the Python and Node tests again on the rebuilt distribution.
7. Hand the seven generated files to a separate publisher through a one-day workflow artifact. Only this job has write access. It checks that all seven artifacts are nonempty regular files before installing any of them. It commits changed files to the revision it built and pushes to `main` without force. An unchanged edition produces no commit.

The generated files are [the catalog](../dist/catalog.json.gz), [manifest](../dist/manifest.json), [changes](../dist/changes.json), [local reviews](../dist/reviews.json), [formal path index](../dist/formal-index.json), [curated assignments](../dist/assignments.json) and [conflict queue](../dist/triage.json). Each publication updates these files together. Use the [edition recovery instructions](BRIEFS.md#recover-an-earlier-edition) to retrieve earlier briefs from Git after the temporary artifact expires. The research and credit registries change through reviewed contributions. A static host serving a fixed copy needs to [deploy the new edition](DEPLOYMENT.md).

## Operator checklist

- Enable GitHub Actions and permit the publication job to write repository contents. No personal access token is required. Use a ruleset to require the pull request checks and human review for contributor changes. If the ruleset disallows bot pushes, the publication job will stop. Arrange a compatible release process before relying on automatic updates.
- Inspect [workflow runs](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/workflows/refresh.yml) for the actual execution time and pinned revision. Scheduled runs can be delayed or disabled. Use **Run workflow** on `main` to refresh on demand.
- If an account lookup fails, inspect the event number and check for a rename, deletion, reassignment or service interruption. Preserve the prior ledger and release. Never substitute the ID of a new login holder. Retry transient failures. Persistent discrepancies need public review and currently block the refresh.
- If a receipt was edited or removed, investigate the original evidence and publish a correction. Preserve prior events. Do not disable the online checks to make a run pass. If a source or the GitHub API is unavailable, retry after recovery. A failed build leaves the last generated snapshot in place.
- If another commit reached `main` first, the push can fail. Run a fresh build from the new head. Never force the old result over newer work.

## Public research archive

GitHub refused a public metadata request with HTTP 403 on December 12, 2026. The feed now uses a read-only workflow token for the repository metadata request only. The response must identify exactly one public `blakestone-x/math` repository. Errors and ambiguous visibility stop the build. The separate Git step reads the public branch anonymously. A successful check does not guarantee that scheduled jobs run on time.

Each rebuilt feed must pass the Python archive, link and directory tests and the Node reader tests before publication. A concurrent change to those tests defers publication to a fresh build. Imported files remain unreviewed.

The independent [math importer](../.github/workflows/math-feed.yml) checks [public math/main](https://github.com/blakestone-x/math) every quarter-hour. It publishes just the archive manifest and compressed body. A changed source license or rewritten main requires review. Catalog refreshes check for competing commits before publishing and can build on a newer math-only edition. A concurrent change outside the two archive files supersedes a pending catalog publication. Inspect both job conclusions and the published revisions.

The reader starts with the bundled snapshot and fetches the published archive directly. It can adopt a newer edition only after checking the digest, structure and branch history. Hosting a new UI does not require a source change. A new archive edition can reach existing browsers on reload without a site deployment. Run the [archive checks](MATH-ARCHIVE.md) when mirroring a release.
