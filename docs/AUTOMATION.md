# How the public record updates

## Pull requests

[Check contributions](../.github/workflows/check.yml) runs software tests and checks JavaScript syntax on a read-only runner. A separate runner extracts the validator, ledger and catalog from the base commit. It reads the proposed ledger as plain data, checks the old bytes are an exact prefix and verifies each event against the author's public GitHub comment. It uses the base snapshot's problem IDs. Wait for a new problem to enter that snapshot before submitting a result for it.

Pull requests should change the source inputs. The check rejects manual edits to the four generated data files. For a new schema, coordinate the change with the maintainers. Review changes to workflows and validators themselves with extra care. A contributor can propose changes to the checks in their pull request.

## Refresh and publication

[Refresh catalog and receipts](../.github/workflows/refresh.yml) runs after a push to `main`, daily at 05:27 UTC and on manual dispatch. Only the official repository's `main` branch can run its publication job. A fork can reproduce the build locally. To run an independent public service, update the repository guard, receipt origin and public links together.

1. Run the software tests. On a push, compare the ledger with its version before the push when one exists.
2. Fetch one shallow Git revision of [open-math-agents](https://github.com/lefttosolve2/open-math-agents). Read the JSON inputs and the names of proof files from that same revision. The import runs no upstream scripts and loads no proof programs.
3. Rebuild the catalog, replay the local ledger and recheck every receipt using read-only access. A filename establishes that a file is present. Passing this job certifies neither a theorem nor a priority claim.
4. Transfer the four generated files to a separate job through a one-day workflow artifact. Only this job has permission to write. It commits changed files to the exact revision it built and pushes to `main` without force. Git history preserves each published edition.

The four outputs are [the catalog](../dist/catalog.json.gz), [its manifest](../dist/manifest.json), [changes](../dist/changes.json) and [local reviews](../dist/reviews.json). The workflow updates the repository. A separate static host serving a fixed copy needs to pick up the new edition.

## Operator checklist

- Enable GitHub Actions and permit the publication job to write repository contents. No personal access token is required. Use a ruleset to require the pull request checks and human review for contributor changes. If the ruleset disallows bot pushes, the publication job will stop. Arrange a compatible release process before relying on automatic updates.
- Inspect [workflow runs](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/workflows/refresh.yml) for the actual execution time and pinned revision. Scheduled runs can be delayed or disabled. Use **Run workflow** on `main` to refresh on demand.
- If a receipt was edited or removed, investigate the original evidence and publish a correction. Preserve prior events. Do not disable the online checks to make a run pass. If a source or the GitHub API is unavailable, retry after recovery. A failed build leaves the last generated snapshot in place.
- If another commit reached `main` first, the push can fail. Run a fresh build from the new head. Never force the old result over newer work.
