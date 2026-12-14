# Serve or mirror the index

## Run a local copy

Use a trusted checkout with Python 3.11 or later and Node.js for the JavaScript syntax check. For an exact edition, check out its project commit before running the checks.

```sh
git clone https://github.com/blakestone-x/Finish-Math-Responsibly.git
cd Finish-Math-Responsibly
git rev-parse HEAD
python3 -m unittest discover -s tests
python3 -I tools/audit.py
node --check dist/app.js
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [the Goldbach record](http://127.0.0.1:8000/#p/GoldbachConjecture.goldbach) and [coverage](http://127.0.0.1:8000/#coverage). Check the displayed edition and try a search. Use localhost or HTTPS so the browser can verify the snapshot with Web Crypto.

## Publish a mirror

1. Stage the complete contents of `dist/`, including `vendor/`, under a single web root. Preserve attribution and [source notices](../NOTICE.md). Only this directory needs to be public.
2. Serve `index.html` by default. Serve `catalog.json.gz` and `math-feed.json.gz` as binary gzip files with **no HTTP Content-Encoding header**. The client hashes the compressed bytes before decompressing them. Enable revalidation of HTML, scripts, manifests and JSON files so cached versions stay consistent.
3. For live updates allow the site's own origin and `https://raw.githubusercontent.com`. The catalog, conflict queue, editor and research archive also require `https://api.github.com` for an anonymous reference lookup per refresh. A catalog page that shows research links can check the catalog and the archive separately. Shared networks can exhaust GitHub's anonymous request allowance. Test the [bundled fallback](QA.md#check-a-refresh-across-publications) with just the API blocked. For a frozen mirror, restrict the site's Content Security Policy to `connect-src 'self'` and verify the bundled edition loads without GitHub access. Links and contribution forms still point to the original project.
4. Switch the entire release into service together. Check deep links after a reload, verify the catalog download against the manifest and test the fallback with the remote host blocked. Redeploy regularly to refresh the fallback and pick up interface changes.

For a separate read-only service run `python3 tools/api.py --host 127.0.0.1 --port 8080` in another terminal. Check [metadata](http://127.0.0.1:8080/v1/meta). Restart it after each snapshot replacement. For external access use a TLS reverse proxy and follow the [API limits](API.md).

## Recover an edition

Keep a separate copy of Git history, the last working release and any cited artifacts you have permission to archive. Git history alone cannot restore external receipts. Record the known-good project commit, manifest digest and upstream revision.

- **Remote outage or mixed files.** Keep serving the last complete local edition. Check response encoding and cache freshness. Retry the [refresh](AUTOMATION.md) once upstream is available.
- **Damaged release.** Use `git worktree add --detach ../fmr-recovery GOOD_COMMIT` with the recorded SHA. Run the checks above in that directory. Stage its complete `dist/`, block remote updates if the remote snapshot is suspect, then switch releases and restart any API process.
- **Missing receipt or disputed history.** Preserve the ledger and research events. Compare with the last trusted commit, investigate the discrepancy and follow the [correction procedure](REVIEWS.md). Resume publication only after receipt checks and the [catalog audit](AUDIT.md) pass. Keep newer contributions when deploying an older static copy.
