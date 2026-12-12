# Recover a frozen FMR edition

Use Git and Python 3.11+ in a trusted FMR checkout. Keep a separate trusted copy of the recovery tool. Never run tools supplied by an unverified archive.

## Preserve one public revision

Review the exact commit for redistribution rights and private data before packing. Use a dedicated checkout with no concurrent writers.

```sh
git rev-parse HEAD
python3 -I tools/recovery.py pack ../edition.tar
```

The deterministic, uncompressed tar contains exactly the files tracked at committed HEAD. Working edits and untracked files are excluded. Choose a fresh output path each time. Keep Git history, issues and linked external research artifacts separately where permitted. A single edition cannot reconstruct them.

Record the full commit ID and archive SHA-256 together in an external release record. Keep copies with independent custodians. Preserve the [license](../LICENSE), [notices](../NOTICE.md) and third-party terms. Follow the [privacy policy](../PRIVACY.md) before redistributing older editions, especially after corrections or removal requests.

The packer reads Git blobs directly. It ignores export substitutions and exclusions. The archive has no enclosing folder or Git history. File times are fixed at zero. The same file tree produces the same digest even at different commits. Use a filesystem with hard link support for packing and an existing trusted parent directory. The tool refuses to replace an archive or restore into an existing path. Use the restored files only after successful exit. A forced stop may leave an incomplete directory.

The supported edition format is uncompressed USTAR, capped at 128 MiB and 10,000 regular files. Paths use ASCII letters, digits, underscores, hyphens, dots and directory separators. The packer rejects links, submodules, conflicting names, reserved device names, trailing dots and paths that cannot be encoded safely. Both the catalog manifest and review ledger are mandatory. Verification checks format and integrity. It does not validate the contents of those files.

## Obtain a rehearsal copy

Open a successful [recovery run](https://github.com/blakestone-x/Finish-Math-Responsibly/actions/workflows/recovery.yml) for the desired revision. Its temporary artifact contains `edition.tar` and `edition.txt` with the commit on line one and tar SHA-256 on line two. The outer download ZIP has a different digest. Retention is seven days and GitHub may require sign-in to download artifacts. Anyone can rebuild locally from public source. A later catalog or math feed refresh can advance main beyond the rehearsed commit.

The workflow computes its own checksum for the rehearsal. The result is unsigned and shares its origin with the archive. Long-term preservation and independent custody remain open.

## Authenticate and restore

Obtain the expected digest through a trusted independent channel. A checksum downloaded alongside the tar can be replaced with it.

Optionally sign the two-line release record offline with your own GPG key. Set `SIGNER` to the full fingerprint of your signing key. Recipients should independently confirm the expected primary fingerprint and provision a dedicated keyring containing only that public key before verifying.

```sh
# Custodian
gpg --local-user "$SIGNER" --armor --detach-sign edition.txt
# Recipient, using an absolute path to the pretrusted keyring
gpgv --keyring "$PWD/custodian.gpg" edition.txt.asc edition.txt
```

Stop on signature failure, key mismatch or an unexpected revision. A valid signature binds the signer’s key to the recorded pair. Establish the commit mapping independently by repacking that trusted revision and comparing digests. Neither check establishes mathematical truth, priority or freshness.

From the trusted checkout, set `HEX` to the authenticated 64-digit archive digest. Use an existing trusted parent directory and a destination that does not exist.

```sh
set -e
python3 -I tools/recovery.py verify ../edition.tar --sha256 "$HEX"
python3 -I tools/recovery.py restore ../edition.tar --sha256 "$HEX" --to ../new-edition
```

## Rehearse before serving

Only run reviewed project code. Keep submissions inert. In an isolated test environment with Git, Python and Node.js 22+, check the recovered edition.

```sh
set -e
cd ../new-edition
python3 -m unittest discover -s tests
node --test tests/*.test.cjs
for script in dist/*.js; do node --check "$script"; done
python3 -I tools/audit.py
python3 -I tools/review.py
python3 -I tools/research.py
python3 -I tools/credit.py
python3 -I tools/math_feed.py --check --dist dist
python3 -I tools/formal.py --check formal/receipt.json
```

The receipt check inspects saved evidence. Repeating a trusted formal check requires the [pinned environment](FORMAL.md).

Follow the [mirror instructions](DEPLOYMENT.md). Serve only `dist/` over localhost or HTTPS with `connect-src 'self'` and no HTTP content encoding on the gzip files. Block external access and test search, record links and downloads against the bundled manifest. Label the mirror with its revision and snapshot date. External links and contribution forms may still leave the mirror.
