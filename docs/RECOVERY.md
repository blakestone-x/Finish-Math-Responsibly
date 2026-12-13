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

### Check a signed edition

An independent custodian can sign the two-line record after reviewing the revision and comparing the archive against a fresh pack of that commit. Use the full lowercase Git commit ID, a newline, the lowercase SHA-256 of the tar and a final newline. This is the format of the rehearsal's `edition.txt`.

On the custodian's own machine, set `SIGNER` to the intended primary key fingerprint and use a fresh output path. Keep private keys outside the repository, build system and archive.

```sh
gpg --local-user "$SIGNER" --armor --detach-sign edition.txt
```

Recipients need a trusted checkout of the verifier and GnuPG with `gpg` on PATH. Obtain the current public key and revocation information separately. Export the trusted public key in binary form to `../custodian.gpg`. Confirm the full 40-hex **primary** fingerprint with the custodian independently and set `SIGNER` to that value. Set `EXPECTED` to the independently selected 40-hex revision. Never derive these pins solely from the download. Use a trusted clock and local regular files.

```sh
python3 -I tools/signed_recovery.py ../edition.tar \
  --record ../edition.txt --signature ../edition.txt.asc \
  --keyring ../custodian.gpg --fingerprint "$SIGNER" --commit "$EXPECTED" \
  --to ../new-edition
```

Omit `--to` to verify only. The tool uses an isolated GnuPG home with external key lookup disabled. It requires one valid detached binary-document signature using SHA-256, SHA-384 or SHA-512. A signing subkey must belong to the pinned primary. The public key export is limited to 4 MiB and the signature to 64 KiB. The verifier checks the exact signed bytes, revision, archive digest and canonical tar structure before creating the destination. Stop on any error. Never fall back to a loose checksum after a failed signature.

The signature authenticates the custodian's assertion about this commit and digest. An offline verifier cannot learn about newer revocations, establish freshness or prove that a signer correctly mapped Git to the tar. Compare a fresh pack independently when possible. The project does not yet publish independently signed releases. Software tests use disposable keys and confer no mathematical status or priority.

### Check a separately authenticated digest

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
