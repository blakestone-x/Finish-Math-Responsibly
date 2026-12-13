# Prepare and inspect receipts locally

[Open the receipt builder](../dist/submit.html) on the published site, or serve a trusted checkout from the repository root.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Visit [the local builder](http://127.0.0.1:8000/submit.html) in a current browser. It starts from the bundled catalog, manifest, research history, credit register and review summary. Before enabling claim selection it tries to refresh these from a single FMR commit. The editor keeps the bundled edition if a file is missing or an account binding or earlier event conflicts. The selected edition stays fixed while drafting. Check for later objections before posting. It checks the compressed catalog against the manifest and matches exact problem IDs. Use HTTPS or localhost for Web Crypto. If the browser cannot check the data, retry with a consistent snapshot or use the [command-line procedure](REVIEWS.md).

The page keeps the draft in memory and reads selected files locally. It never fetches an artifact, submits a form, posts a comment or requests a token. Opening a GitHub form passes the public problem ID and, for follow-ups, the original issue URL when available. Closing or refreshing the tab can lose work. Download the files you need. A shared browser or public download directory may expose drafts.

## Submit a result

1. Choose the event **Submit a result**. Enter your GitHub login and exact catalog ID. Check the linked problem and source, including variants. Give a precise title and classify the result as a proof, disproof, formalization or partial result.
2. Publish the exact statement and artifact at fixed HTTPS versions you have permission to share. Use a full commit hash or a permanent archive version. Enter each URL and choose the corresponding file, or paste the lowercase digest from `sha256sum statement.txt proof.pdf`. Hash the actual file bytes, including line endings. A GitHub file viewer renders HTML, so use the raw file for the digest. For large files, prefer the command line.
3. Identify the proposer, earlier work, independent submissions, contributors, tools and licenses. Preserve roles and citation order. Include your login and every contributor with an account in the participant list. List other known conflicted accounts separately. Credit people without accounts in the text. The optional structured credit section produces a [version 1 companion](../schemas/credit.json) bound to the artifact hash. Keep a summary in the receipt and see [attribution](ATTRIBUTION.md) for the separate register.
4. Use **Copy file list** to fill out a [claim issue](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=proof.yml). State the exact conclusion, limitations and reproduction steps. Return to the builder with its number. Enter the issue number or the full ID beginning with `FMR-`.
5. Describe any AI assistance, including the tasks and human checks. Write “none” if applicable. Confirm both versions and digests. Choose **Prepare receipt**. Check all five lines. Editing a field invalidates the preview.

The builder checks the supplied names locally. When a maintainer records the submission, the ledger binds the listed GitHub logins to public account IDs. Confirm each login with the contributor and disclose only information suitable for public archiving. Follow the [intake rules](REVIEWS.md#record-a-submission) if a name has changed or cannot be resolved.

The builder catches common moving GitHub links and unversioned arXiv links. A person must still check each archive, license, file and hash. Changes to either file require a fresh issue and fresh reviews. Cross-link versions.

## Review or challenge an existing claim

Choose the event, then select a published claim. For a new submission, paste the original five-line comment from GitHub’s Markdown source. Use the original submission digest for every round. The current published round and approvals take precedence over a pasted submission. An unlisted submission alone describes round one with no recorded approvals. If later events are missing, wait for the snapshot or follow the [ledger guide](REVIEWS.md) with the complete history.

Check the issue, participants, conflicts and existing approvals. Compare independently obtained files against the displayed digests. A selected file with a different digest blocks approval. You can still challenge the claim and cite the mismatch. Publish a [review](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=review.yml) or [correction](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml) first and use its public URL as evidence.

| Event | When to use it |
| --- | --- |
| Statement | An independent human checked the source, scope, assumptions and dated prior-work search. Choose uncertain when novelty is unresolved. |
| Proof | A different independent human checked the entire argument. Specify manuscript, formal replay or certified computation and provide evidence. |
| Challenge | Anyone can document a concrete problem, including an incorrect file, attribution or hypothesis. |
| Reopen | The original author answers a challenge on unchanged files. This event uses the old round. The next round starts without approvals. |
| Withdraw | The author ends a claim before the two approvals. |
| Retract | The author or a current approving reviewer ends a claim after both approvals. |

A model cannot attest to human independence. Passing a local check establishes neither independence nor mathematical validity. Follow the [review standards](REVIEWS.md) before any approval.

## Post and record

Download `event.json` and `receipt.md`. From a trusted checkout, compare the generated comment with the command-line output.

```sh
python3 tools/review.py --receipt event.json
```

The digest covers the UTF-8 bytes of compact JSON with sorted field names and unchanged array order. Paste the entire five-line comment under the named account on the **original claim issue**. Leave the comment unedited. Use its permalink in the builder to obtain the exact recording command. The builder checks the URL and issue number locally. The recorder contacts GitHub and supplies the verified account ID, timestamp and permalink.

Run the displayed commands once. Inspect the resulting ledger line and open a pull request that appends it to `ledger/events.jsonl`. Report errors through a new linked correction. Do not replace earlier lines. Public status updates after review, merge and snapshot refresh.

## Check a receipt without publishing

Under **Inspect any receipt**, paste a complete FMR v1 Markdown comment. The inspector validates the event fields, digest and canonical formatting. It cannot determine who posted it, whether GitHub still hosts it unchanged or whether a ledger can accept it next. The [online checks](REVIEWS.md#maintainer-checks) cover receipt authentication and replay.

The standalone page accepts `?problem=<URL-encoded-ID>` for a submission and `?type=statement&claim=FMR-<number>` for a published claim. Supported event values are `submit`, `statement`, `proof`, `challenge`, `reopen`, `withdraw` and `retract`. Keep private drafts out of URLs.

Run the offline JavaScript and Python compatibility tests with Node.js 18 or newer and Python 3.11 or newer.

```sh
node --check dist/submit.js
python3 -m unittest discover -s tests -p 'test_submit.py' -v
```
