# The math archive

[Browse the archive](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/math.html) to find files in [blakestone-x/math](https://github.com/blakestone-x/math). Each edition lists all files tracked at one commit of the public `main` branch, grouped by directory. It includes root files, working notes, manuscripts, source code and supporting data. A file count measures paths. One result can span many files, and one manuscript can discuss several questions.

**Unreviewed · pending independent verification.** The archive reports what the authors published. Indexing a file never changes a catalog status, records a review or establishes priority. Even a claim described as proved in a manuscript needs [independent review](REVIEWS.md). The same [standards](../PRINCIPLES.md) apply to every contributor. There is no paid placement or commercial priority.

## Read and cite a file

Use the file link pinned to the displayed commit. Record the authors credited in the work, its title, the exact path and the full commit ID. Include the SHA-256 digest when citing particular bytes. A link to `main` can point to different text after a refresh.

For eligible `.md`, `.txt`, `.lean` and `.tex` files, the reader requests the selected source from GitHub and checks its SHA-256 digest against the index before displaying it as plain text. The reader does not execute code, compile proofs or run TeX. For PDFs up to 32 MiB, choose **Check PDF digest** to enable a download after byte-length, SHA-256 and signature checks. Text files up to 2 MiB can be read in the browser. Markdown above 128 KiB opens in source mode. Other files remain accessible through their source links. Requests to GitHub are subject to its [privacy policy](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

A matching digest connects the displayed bytes to this edition. It cannot authenticate the publisher or validate the mathematics. The index is a snapshot of paths and metadata. Earlier paths removed from main are kept as archived entries with their last visible version. Other branches, issues and release attachments are outside this feed. Keep a permitted copy of any artifact needed for long-term reproducibility. External files can become unavailable.

Under **Review and credit**, open **Compare statements** and choose **Copy edit JSON**. This identifies the selected file edit, even if the main branch advanced without changing the file. Compare the four fields with the `edit` object in your [offline review draft](SCOPE.md). The archive does not select a mathematical target or award credit.

## Cite the index and the manuscript

The source commit at the top of the archive identifies the indexed snapshot of **blakestone-x/math**. A particular manuscript can have many versions. Use [File history](#verify-an-earlier-version) to cite the exact edit you read.

For a reproducible copy of the index, open **About this edition**. After a successful remote check, the FMR commit link identifies a snapshot of **Finish-Math-Responsibly** containing the matching manifest. Save that link and both downloads. Compare the SHA-256 of the compressed file with `sha256` in the manifest before unpacking. Several FMR commits can contain the same index. The link identifies the edition checked, which may be later than its first publication.

The browser resolves FMR main once per check and uses the full commit ID for both URLs. An unchanged manifest lets the browser reuse the bytes it already checked. This does not guarantee that GitHub will still serve the file. If the browser has only the bundled copy, the links point to this mirror and no FMR commit is inferred. Save both files together because a mirror can update between downloads. If a download is missing or mismatched, retain the last good pair and retry the complete check. Never combine files from different editions.

## Refresh the index

The [workflow](../.github/workflows/math-feed.yml) is scheduled to check public `main` every 15 minutes. GitHub can delay or skip scheduled runs. The archive checks for newer editions on load, when a tab becomes visible and every 15 minutes while visible. It offers a refresh when an update would interrupt reading or filtering. The browser checks the digest and branch history before adopting a new edition. If it cannot validate an update, it keeps the last checked edition. Check the [run history](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/workflows/math-feed.yml) and compare the displayed commit with [upstream history](https://github.com/blakestone-x/math/commits/main/). To request a refresh, choose **Run workflow** on the site's `main` branch. Publishing requires Actions to be enabled and the publication job to have permission to update the branch.

To build locally, start in a trusted Finish Math Responsibly checkout with Git and Python 3.11 or later. Use a fresh destination for the bare clone. The [indexer](../tools/math_feed.py) reads Git objects without running programs from the source repository.

```sh
git clone --bare --single-branch --branch main --no-tags https://github.com/blakestone-x/math.git /tmp/math.git
git -C /tmp/math.git rev-parse HEAD
python3 -I tools/math_feed.py --repo /tmp/math.git --dist dist
python3 -I tools/math_feed.py --check --dist dist
python3 -I tools/math_feed.py --catalog-status --dist dist
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open the [local archive](http://127.0.0.1:8000/math.html). To check a saved edition offline, run just the `--check` command. Publish [the JSON manifest](../dist/math-feed.json) and [the compressed index](../dist/math-feed.json.gz) together. For a static mirror, follow the [deployment instructions](DEPLOYMENT.md). If a build fails, keep the last complete edition while investigating the failure.

## Check suggestions against the catalog

The importer uses both public math files and the catalog's set of record IDs. A newly indexed question can create a discovery link even when the manuscript is unchanged. Each new schema-1 edition records `catalogIdsSha256` in its body and manifest. Compute SHA-256 over the sorted unique ID list serialized as compact UTF-8 JSON with unescaped Unicode and a final newline. Reordering rows or editing a title leaves this value unchanged.

**What readers see.** Opening a current file or folder with suggestions loads this mirror’s catalog on demand. The browser checks the compressed bytes against the manifest, validates the edition and unique IDs, then computes the same fingerprint. Problem pages use the catalog already displayed. An exact match means the IDs agree. To assess a result, compare the quantifiers, assumptions and conclusion in the specific file version against the original statement. Folder names and headings can suggest a connection to a different variant.

- If the ID sets agree, every suggestion across all folders must exist. A contradiction suppresses links. Only a current file in a folder with one matching target offers a shortcut to draft a receipt.
- If the sets differ or the archive predates fingerprints, the page explains this and links only exact IDs present locally. A failed catalog check hides suggestions. Search still finds source text and supplied identifiers, including historical ones.
- Pinned edits and removed paths omit present-day suggestions. History and file checks remain available independently of catalog access.

The importer and browser reject a refresh that drops an existing fingerprint. A different fingerprint at the same math commit can be legitimate because the catalog changes independently. The pair-only check accepts earlier snapshots without a fingerprint. Use `--catalog-status` alongside the local catalog to test currency. It prints `rebuild` for an absent or changed fingerprint. It prints `current` when the fingerprint matches and all suggested targets exist. Both outcomes exit successfully. Invalid pairs, duplicate IDs and missing targets under a matching fingerprint fail the check. A catalog manifest, when present, must match its compressed bytes.

A scheduled poll rebuilds on either input change. Push events on the project’s main branch also check the feed in case scheduled runs are delayed. Workflow token writes may not trigger another run. If the previous tip equals the new tip’s first parent and the diff leaves feed files, implementation and archive tests unchanged, the push can use the scheduled comparison. Other pushes and manual runs take the full build path. The publication job still checks for concurrent updates before writing. Publication rechecks the ID set on the latest main and defers if it moved. A catalog update after publication can still leave a temporary gap until the next poll. A static mirror may also serve an older catalog. Recheck the pair against that mirror before serving it. Link checks establish ID membership only. They cannot establish statement correspondence, mathematical correctness or completeness of the suggestions.

## Verify an earlier version

In **Updates**, a changed file opens the edit listed in that update. If an older index lacks its digest, the link goes to the exact GitHub blob. A removal links to the deletion commit. Use the file list to find the newest version.

Open **File history** and choose **Open version** for an earlier edit. The reader uses that edit's digest and byte count. Copy the reference to cite the pinned GitHub file. A link with `rev` must name the full commit ID of an edit to that path. A missing, deleted or unpinned revision cannot silently open the latest file. Older archives may offer only an external link.

To inspect a downloaded pair offline, run the following with a trusted checkout. The comparison command expects a second directory containing the previous manifest and compressed index.

```sh
python3 -I tools/math_feed.py --history Erdos-616-rank-31/README.md --dist dist
python3 -I tools/math_feed.py --check --dist dist --previous ../older-edition/dist
```

History is newest first. Each JSON entry has a full `commit`, a `deleted` flag, a lowercase `sha256` and an exact byte `size`. Null digest and size mean a deletion or missing evidence in a legacy archive. Never substitute the current digest. Compare the cited file using the Git command below. The index records hashes. It does not back up the underlying manuscripts.

The importer, publisher and reader compare earlier commit records, path histories and known digests before accepting a refresh. A legacy pair without version evidence triggers a rebuild on the next poll. The first versioned import fills previously unknown digests from Git. Preserve an independent copy of each trusted edition to detect later rewrites.

## Check a source independently

Compare the commit printed above with the revision you are checking. To inspect a particular file from that revision without checking it out, substitute its full commit ID and exact path in this example.

```sh
revision=1b62f9a27e0386c7d7b84fb21606c5edc7583b07
git -C /tmp/math.git cat-file blob "$revision:README.md" | sha256sum
git -C /tmp/math.git cat-file blob "$revision:LICENSE" | cmp - notices/math-APACHE-2.0.txt
```

For the [example README](https://github.com/blakestone-x/math/blob/1b62f9a27e0386c7d7b84fb21606c5edc7583b07/README.md), the expected SHA-256 is `18f4dcadf71586b92fcc5ea4cd5a1717be1841a6e555e60d905b4379355ba521`. The license comparison should exit successfully with no output. If the source commit is missing from your clone, obtain it from a trusted archive before attempting the comparison.

## Credit and corrections

Text excerpts are credited to the authors of [blakestone-x/math](https://github.com/blakestone-x/math). Finish Math Responsibly groups files and extracts text for discovery. Read the complete source for context and individual credits. The [source license](https://github.com/blakestone-x/math/blob/1b62f9a27e0386c7d7b84fb21606c5edc7583b07/LICENSE) at the example revision is [Apache License 2.0](../notices/math-APACHE-2.0.txt). That tree contained no separate `NOTICE` file. Check later revisions for new terms and notices. Preexisting materials retain their own licenses and attribution requirements. See [source credits](../NOTICE.md).

[Report a missing file, credit or correction](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml) with the source name, pinned URL, affected revision and supporting evidence. Follow the [privacy guidance](../PRIVACY.md) for sensitive information.

## Export format

The manifest gives the public source, branch tip, source commit time in Unix seconds, file counts, compressed byte length and SHA-256. The compressed JSON contains three collections.

- `commits` gives the main branch's first-parent history in newest-first order. Each row stores the full Git commit ID, Git timestamp and a shortened subject. Commit dates are separate from mathematical priority.
- `files` has one row per exact path. Its columns are path, SHA-256 of the latest available content, byte length, edits and extracted title. Edits index the commit list, newest first. A negative edit `-i-1` marks deletion at index `i`. For a deleted file, follow the first nonnegative edit to recover its last visible content. A rename may appear as a deletion and an addition.
- `cards` groups current files by top-level directory, including the empty name for root documents. Signals refer to the entry text. A shared catalog identifier suggests a related problem. It cannot establish that two formulations agree.

The optional schema-1 `priorVersions` object maps each path with two or more nondeletion edits to a list of `[sha256, size]` pairs. Skip deletion markers, use the file row for the newest content and consume one pair per remaining edit in order. Identical bytes may recur. The manifest's `priorVersionsSha256` hashes this object as compact UTF-8 JSON with keys sorted by Unicode code point, unescaped Unicode and one trailing newline. Both fields are absent in legacy editions.

A rewrite, incomplete clone, unsupported entry or changed current license stops the import for review. The checked public edition remains accessible. To preserve citations, carry forward old file links and dispositions if the source ever needs a new history baseline.
