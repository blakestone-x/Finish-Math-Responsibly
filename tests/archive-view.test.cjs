'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const {createHash} = require('node:crypto');
const archive = require('../dist/math-data.js');
const script = readFileSync(require.resolve('../dist/math.js'), 'utf8');
const shell = readFileSync(require.resolve('../dist/math.html'), 'utf8');

const path = 'README.md';
const [tip, unrelated, removed, prior, first] = [...'abcde'].map(c => c.repeat(40));
const pinFor = text => ({
  sha256:createHash('sha256').update(text).digest('hex'), size:Buffer.byteLength(text)
});
const current = pinFor('# Latest title');
const earlier = pinFor('# Old version β');
const empty = pinFor('');
const github = revision => 'https://github.com/blakestone-x/math/blob/' + revision + '/' + path;

function edition(legacy, related = ['some-id'], fingerprint, otherPath = 'other/doc.md') {
  const commits = [tip, unrelated, removed, prior, first].map((oid, i) => [oid, 100 - i, 'Edit ' + i]);
  const header = {schema:1, source:'blakestone-x/math', revision:tip};
  if (fingerprint) header.catalogIdsSha256 = fingerprint;
  const meta = {...header, committed:100,
    counts:{commits:commits.length, active:2, archived:1, folders:1}};
  // Commit 1 did not touch this file. The deletion occupies a slot but has no bytes.
  const body = {...header, commits,
    files:[[path, current.sha256, current.size, [0, -3, 3, 4], 'Latest title'],
           ['gone.md', earlier.sha256, earlier.size, [-3, 3], 'Archived file'],
           [otherPath, current.sha256, current.size, [1], 'Other file']],
    cards:[{folder:'', title:'Root', summary:'', related, signals:[]},
           {folder:'other', title:'Other', summary:'', related:['second&target'], signals:[]}]};
  if (!legacy) {
    meta.priorVersionsSha256 = 'e'.repeat(64);
    body.priorVersions = {[path]:[earlier, empty].map(pin => [pin.sha256, pin.size])};
  }
  Object.assign(meta, pinFor(JSON.stringify(body)));
  return {base:'', publisher:null, ...archive.unpack(meta, body)};
}

function visit(rev, legacy, latest) {
  return render(rev === undefined ? {file:path} : {file:path, rev}, {legacy, latest});
}

const settle = () => new Promise(resolve => setImmediate(resolve));
async function render(params, {legacy, latest, related, fingerprint, otherPath, localCatalog = async () => null} = {}) {
  const data = edition(legacy, related, fingerprint, otherPath);
  const children = new Map();
  const nodes = new Map([
    ['find', {value:params.q || ''}], ['sort', {value:'new'}], ['views', {querySelector:() => null}],
    ['sync', {
      set textContent(text) { this.text = text; this.innerHTML = ''; this.button = null; },
      get textContent() { return this.text; }
    }],
    ['work', {
      get innerHTML() { return this.html; },
      set innerHTML(html) { this.html = html; children.clear(); }
    }],
    ['content', {focus() { document.activeElement = this; }}]
  ]);
  const opened = [], copied = [], listeners = {};
  function getElementById(id) {
    const marker = 'id="' + id + '"';
    const sync = nodes.get('sync');
    if (id === 'refresh' && sync.innerHTML?.includes(marker)) return sync.button ??= {};
    if (!shell.includes(marker) && !nodes.get('work')?.innerHTML?.includes(marker)) return null;
    if (nodes.has(id)) return nodes.get(id);
    const cache = shell.includes(marker) ? nodes : children;
    if (!cache.has(id)) cache.set(id, {innerHTML:'', insertAdjacentHTML(where, html) {
      assert.equal(where, 'afterbegin');
      this.innerHTML = html + this.innerHTML;
    }});
    return cache.get(id);
  }
  const document = {documentElement:{dataset:{}}, getElementById, querySelectorAll:() => [],
    addEventListener(type, handler) { listeners[type] = handler; }};
  const location = new URL('https://example.org/math.html?' + new URLSearchParams(params));
  const navigate = (state, title, href) => { location.href = new URL(href, location).href; };
  const history = {pushState:navigate, replaceState:navigate};
  function click(href) {
    const link = new URL(href, location);
    let handled = false;
    listeners.click({target:{closest:() => link}, button:0, preventDefault() { handled = true; }});
    return handled;
  }
  const window = {
    FmrArchive:{...archive, load:async () => data, latest:latest ?? (async () => data), localCatalog},
    FmrPaper:{open(container, options) { opened.push({container, ...options}); }}
  };
  const navigator = {clipboard:{writeText:async text => copied.push(text)}};
  runInNewContext(script, {window, document, location, history, scrollY:0, scrollTo() {}, URL, URLSearchParams, navigator,
    addEventListener() {}, setInterval() {}, matchMedia:() => ({matches:false})},
    {filename:'math.js'});
  await settle();
  const html = getElementById('work').innerHTML;
  // A renderer crash must not count as a successful refusal of an invalid pin.
  assert.ok(html);
  assert.doesNotMatch(html, /did not load or pass its integrity checks/);
  const checkAgain = async () => { listeners.visibilitychange(); await settle(); };
  return {html, opened, copied, getElementById, file:data.paths.get(path), click, document, location, navigator, checkAgain};
}

const repository = 'blakestone-x/Finish-Math-Responsibly';
const baseFor = sha => 'https://raw.githubusercontent.com/' + repository + '/' + sha + '/dist/';
const published = (sha, legacy = false) => ({...edition(legacy), publisher:sha, base:baseFor(sha)});
const publisher = '1'.repeat(40), replacement = '2'.repeat(40);

function assertDownloads(get, sha) {
  const base = sha ? baseFor(sha) : '';
  assert.equal(get('manifest').href, base + 'math-feed.json');
  assert.equal(get('compressed').href, base + 'math-feed.json.gz');
  assert.equal(get('bundled').hidden, !!sha);
  assert.equal(get('pinned').hidden, !sha);
  if (sha) {
    assert.equal(get('publicationCommit').href, 'https://github.com/' + repository + '/commit/' + sha);
    assert.equal(get('publicationCommit').textContent, 'Finish Math Responsibly commit ' + sha);
  }
  assert.ok(get('version').innerHTML.includes('href="https://github.com/blakestone-x/math/commit/' + tip + '"'));
  assert.match(get('version').innerHTML, /Math source/);
}

test('the archive loads the publisher resolver and announces the publication separately from the source', () => {
  assert.match(shell, /connect-src 'self' https:\/\/raw\.githubusercontent\.com https:\/\/api\.github\.com"/);
  assert.match(shell, /defer src="continuity\.js"[\s\S]*defer src="math-data\.js"[\s\S]*defer src="math\.js"/);
  assert.match(shell, /id="publisher" role="status" aria-atomic="true"/);
});

test('a matching publication pins both downloads and preserves the reader and source citation', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const {getElementById:get, opened, copied} = await visit(prior, false, () => pending);
  const reader = get('reader');
  assertDownloads(get, null);
  finish(published(publisher));
  await settle();
  assertDownloads(get, publisher);
  assert.equal(get('reader'), reader);
  assert.equal(opened.length, 1);
  assert.equal(get('refresh'), null);
  await get('copy').onclick();
  assert.ok(copied[0].includes(github(prior)));
  assert.ok(!copied[0].includes(publisher));
});

test('an unchanged index can move to a new publishing commit while a search remains active', async () => {
  let next = published(publisher);
  const {getElementById:get, checkAgain, location} = await render({}, {latest:async () => next});
  const find = get('find'), search = find.oninput;
  find.value = 'latest';
  search();
  assertDownloads(get, publisher);
  next = published(replacement);
  await checkAgain();
  assertDownloads(get, replacement);
  assert.equal(get('refresh'), null);
  assert.equal(get('find').oninput, search);
  assert.equal(location.searchParams.get('q'), 'latest');
  assert.match(get('result').textContent, /matching “latest”/);
});

test('a deferred archive update keeps the displayed publication and downloads together until accepted', async () => {
  let next = published(publisher, true);
  const {getElementById:get, checkAgain, opened} = await visit(undefined, true, async () => {
    if (!next) throw Error('Offline');
    return next;
  });
  next = published(replacement);
  await checkAgain();
  assertDownloads(get, publisher);
  assert.equal(opened.length, 1);
  const button = get('refresh');
  assert.ok(button);
  next = null;
  await checkAgain();
  assert.equal(get('refresh'), button);
  assertDownloads(get, publisher);
  button.onclick();
  assertDownloads(get, replacement);
  assert.equal(get('refresh'), null);
  assert.equal(opened.length, 2);
  await checkAgain();
  assertDownloads(get, replacement);
  assert.match(get('sync').textContent, /could not be confirmed/);
});

test('missing files, folders and edits settle even when the latest index is identical', async () => {
  for (const params of [{file:'missing.md'}, {folder:'missing'}, {file:path, rev:removed}]) {
    const {html, opened, getElementById:get} = await render(params, {latest:async () => published(publisher)});
    assertDownloads(get, publisher);
    assert.match(html, /No matching item|no file digest/);
    assert.doesNotMatch(html, /Checking the latest edition/);
    assert.deepEqual(opened, []);
  }
});

async function findUpdate(revision, legacy = false) {
  const page = await render({tab:'changes', q:revision}, {legacy});
  const listing = page.getElementById('listing').innerHTML;
  const row = listing.match(/<div class="ar-change">.*?<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/);
  assert.ok(row, listing);
  const [, href, label] = row;
  assert.ok(label.includes(path) && label.includes(revision.slice(0, 9)), label);
  return {...page, href:href.replaceAll('&amp;', '&'), label, listing};
}

test('Updates links open and cite the listed edit, including before deletion and after restoration', async () => {
  for (const [revision, pin] of [[tip, current], [prior, earlier], [first, empty]]) {
    const {href, click, location, document, getElementById, opened, copied} = await findUpdate(revision);
    assert.equal(click(href), true);
    assert.equal(location.searchParams.get('rev'), revision);
    assert.equal(document.activeElement, getElementById('content'));
    assert.deepEqual(opened, [{container:getElementById('reader'), revision, path, ...pin}]);
    await getElementById('copy').onclick();
    assert.ok(copied[0].includes(github(revision)) && copied[0].includes(pin.sha256));
  }
});

test('Updates links to the removal commit or the exact GitHub file when no bytes are pinned', async () => {
  const deletion = await findUpdate(removed);
  assert.equal(deletion.href, 'https://github.com/blakestone-x/math/commit/' + removed);
  assert.match(deletion.label, /Removed.*GitHub/);
  assert.equal(deletion.click(deletion.href), false);
  const legacy = await findUpdate(prior, true);
  assert.equal(legacy.href, github(prior));
  assert.match(legacy.label, /GitHub/);
  assert.match(legacy.listing, /Digest unavailable/);
  assert.equal(legacy.click(legacy.href), false);
  const latest = await findUpdate(tip, true);
  assert.equal(latest.click(latest.href), true);
  assert.equal(latest.opened[0].sha256, current.sha256);
});

test('the reader, pinned source and copied reference agree on the requested edit', async () => {
  for (const [revision, pin] of [[prior, earlier], [first, empty]]) {
    const {html, opened, copied, getElementById, file} = await visit(revision);
    const container = getElementById('reader');
    assert.ok(container);
    assert.deepEqual(opened, [{container, revision, path, ...pin}]);
    const citation = html.split('How to cite')[1].split('</section>')[0];
    assert.ok(citation.includes('href="' + github(revision) + '"'));
    assert.ok(citation.includes(pin.sha256));
    assert.ok(!citation.includes(current.sha256));
    await getElementById('copy').onclick();
    assert.equal(copied.length, 1);
    assert.ok(copied[0].includes(github(revision)));
    assert.ok(copied[0].includes(pin.sha256));
    assert.ok(!copied[0].includes(current.sha256));
    assert.ok(!copied[0].includes(file.title));
    assert.ok(!html.includes('submit.html?problem='));
    assert.equal(file.rev, tip);
    assert.equal(file.sha256, current.sha256);
  }
});

test('an unpinned file still opens the current bytes, including on legacy editions', async () => {
  for (const legacy of [false, true]) {
    const {html, opened, getElementById} = await visit(undefined, legacy);
    assert.deepEqual(opened, [{container:getElementById('reader'), revision:tip, path, ...current}]);
    assert.equal(html.includes('math.html?file=README.md&amp;rev=' + prior), !legacy);
    assert.ok(!html.includes('&amp;rev=' + removed));
    if (legacy) assert.ok(html.includes(github(prior)));
  }
});

test('Compare statements identifies the selected edit, including before deletion and on archived paths', async () => {
  for (const [params, commit, pin] of [
    [{file:path, rev:prior}, prior, earlier], [{file:path, rev:first}, first, empty],
    [{file:path}, tip, current], [{file:'gone.md'}, prior, earlier]
  ]) {
    const {html, copied, getElementById:get} = await render(params);
    const disclosure = html.split('<details><summary>Compare statements</summary>')[1].split('</details>')[0];
    assert.match(disclosure, /grants no approval/);
    assert.ok(disclosure.includes('href="https://github.com/' + repository + '/blob/main/docs/SCOPE.md"'));
    assert.ok(disclosure.includes('>' + params.file + '</code>'));
    assert.ok(disclosure.includes('>' + commit + '</code>'));
    assert.match(disclosure, /role="status" id="editStatus"/);
    await get('copyEdit').onclick();
    assert.deepEqual(copied, [JSON.stringify({path:params.file, commit, ...pin})]);
    assert.match(get('editStatus').textContent, /copied/);
  }
});

test('a current file uses the last edit for comparison and keeps the repository tip for citation', async () => {
  const file = 'other/doc.md';
  for (const legacy of [false, true]) {
    const {getElementById:get, opened, copied} = await render({file}, {legacy});
    assert.equal(opened[0].revision, tip);
    await get('copyEdit').onclick();
    await get('copy').onclick();
    assert.deepEqual(JSON.parse(copied[0]), {path:file, commit:unrelated, ...current});
    assert.ok(copied[1].includes('/blob/' + tip + '/' + file));
    assert.equal(get('copied').textContent, 'Reference copied.');
  }
});

test('when clipboard access is missing or denied, edit JSON appears as plain text', async () => {
  const file = 'other/<b>β  & "x".md';
  for (const clipboard of [undefined, {async writeText() { throw Error('Denied'); }}]) {
    const {html, navigator, getElementById:get} = await render({file}, {otherPath:file});
    assert.ok(html.includes('other/&lt;b&gt;β  &amp; &quot;x&quot;.md'));
    assert.ok(!html.includes(file));
    navigator.clipboard = clipboard;
    await get('copyEdit').onclick();
    assert.equal(get('editStatus').textContent, JSON.stringify({path:file, commit:unrelated, ...current}));
    assert.equal(get('editStatus').innerHTML, '');
  }
});

test('pending clipboard results cannot change another file after navigation', async () => {
  const {click, getElementById:get, navigator} = await visit(prior);
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  navigator.clipboard.writeText = () => pending;
  const edit = get('copyEdit').onclick(), citation = get('copy').onclick();
  assert.equal(click('math.html?file=other%2Fdoc.md'), true);
  finish();
  await Promise.all([edit, citation]);
  assert.ok(!get('editStatus').textContent);
  assert.ok(!get('copied').textContent);
});

test('invalid, unknown, unrelated, deleted and unrecorded revisions never open or cite current bytes', async () => {
  for (const [revision, legacy] of [[''], [prior.slice(0, 9)], ['f'.repeat(40)],
                                   [unrelated], [removed], [prior, true]]) {
    const {html, opened, getElementById} = await visit(revision, legacy);
    assert.deepEqual(opened, [], revision);
    assert.equal(getElementById('copy'), null, revision);
    assert.equal(getElementById('copyEdit'), null, revision);
    assert.doesNotMatch(html, /Compare statements/);
    assert.ok(!html.includes(current.sha256), revision);
    assert.doesNotMatch(html, /Checking the latest edition/);
  }
});

test('a missing legacy digest can be filled by a newer edition and stays unavailable offline', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const updated = await visit(prior, true, () => pending);
  const theme = updated.getElementById('theme');
  theme.matches = selector => selector.includes('button');
  updated.document.activeElement = theme;
  finish(published(publisher));
  await settle();
  assertDownloads(updated.getElementById, publisher);
  assert.equal(updated.getElementById('refresh'), null);
  assert.deepEqual(updated.opened, [
    {container:updated.getElementById('reader'), revision:prior, path, ...earlier}
  ]);
  const offline = await visit(prior, true, async () => { throw Error('Offline'); });
  assert.deepEqual(offline.opened, []);
  assert.equal(offline.getElementById('copy'), null);
  assert.doesNotMatch(offline.html, /Checking the latest edition/);
});

const local = {ids:new Set(['some-id', 'second&target']), sha256:'a'.repeat(64)};
const checked = {fingerprint:local.sha256, localCatalog:async () => local};

test('only current, single-target file suggestions enable a receipt, without reopening the reader', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const {html, getElementById, opened} = await render({file:path}, {
    ...checked, related:['second&target'], localCatalog:() => pending
  });
  assert.match(html, /id="relatedStatus" role="status">Checking problem IDs/);
  assert.doesNotMatch(html, /#p\/|submit\.html\?problem=/);
  const reader = getElementById('reader');
  const copy = getElementById('copy');
  assert.equal(getElementById('relatedLinks').innerHTML, '');
  assert.equal(getElementById('reviewLinks').innerHTML, '');
  finish(local);
  await settle();
  assert.equal(opened.length, 1);
  assert.equal(getElementById('reader'), reader);
  assert.equal(getElementById('copy'), copy);
  assert.match(getElementById('relatedStatus').textContent, /Compare the full statements/);
  assert.match(getElementById('relatedLinks').innerHTML, /href="\.\/#p\/second%26target".*>second&amp;target</);
  assert.match(getElementById('reviewLinks').innerHTML, /href="submit\.html\?problem=second%26target"/);
  const multiple = await render({file:path}, {...checked, related:[...local.ids]});
  assert.equal(multiple.getElementById('relatedLinks').innerHTML.match(/<a /g).length, 2);
  assert.equal(multiple.getElementById('reviewLinks').innerHTML, '');
});

test('file and folder pages flag legacy and different catalogs and link only local IDs', async () => {
  for (const [fingerprint, notice] of [[undefined, /older archive/], ['b'.repeat(64), /different set/]]) {
    for (const params of [{file:path}, {folder:''}]) {
      const {getElementById} = await render(params, {...checked, fingerprint, related:['missing', 'some-id']});
      const message = getElementById('relatedStatus').textContent;
      assert.match(message, notice);
      assert.match(message, /1 suggested ID is missing/);
      const links = getElementById('relatedLinks').innerHTML;
      assert.match(links, /href="\.\/#p\/some-id"/);
      assert.doesNotMatch(links, /missing/);
      assert.ok(!getElementById('reviewLinks')?.innerHTML);
    }
    const single = await render({file:path}, {...checked, fingerprint});
    assert.equal(single.getElementById('reviewLinks').innerHTML, '');
  }
});

test('failed catalog checks and inconsistent suggestions leave source and citation usable', async () => {
  for (const [options, notice] of [
    [{localCatalog:async () => { throw Error('Offline'); }}, /could not be checked/],
    [{related:['some-id', 'missing']}, /conflict/],
    // A missing target in a different folder invalidates an otherwise matching edition.
    [{localCatalog:async () => ({...local, ids:new Set(['some-id'])})}, /conflict/]
  ]) {
    const {opened, getElementById, copied} = await render({file:path}, {...checked, ...options});
    const message = getElementById('relatedStatus').textContent;
    assert.match(message, notice);
    if (message.includes('could not be checked')) assert.doesNotMatch(message, /missing/);
    assert.equal(getElementById('relatedLinks').innerHTML, '');
    assert.equal(getElementById('reviewLinks').innerHTML, '');
    assert.equal(opened.length, 1);
    await getElementById('copy').onclick();
    assert.ok(copied[0].includes(current.sha256));
  }
});

test('lists, pinned edits, removed paths and groups without suggestions skip catalog lookup', async () => {
  let requests = 0;
  const localCatalog = async () => { requests++; return local; };
  for (const params of [{}, {tab:'changes'}, {tab:'archived'}, {file:path, rev:prior},
                        {file:path, rev:tip}, {file:'gone.md'}]) {
    const {html} = await render(params, {...checked, localCatalog});
    assert.doesNotMatch(html, /Related problems|#p\/|submit\.html\?problem=/);
  }
  for (const params of [{file:path}, {folder:''}]) {
    const {html} = await render(params, {...checked, localCatalog, related:[]});
    assert.doesNotMatch(html, /Related problems/);
  }
  assert.equal(requests, 0);
});

test('a shared lookup finishing after navigation cannot inject stale links or receipts', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const {click, getElementById} = await render({file:path}, {...checked, localCatalog:() => pending});
  assert.equal(click('math.html?file=other%2Fdoc.md'), true);
  const reader = getElementById('reader');
  finish(local);
  await settle();
  assert.equal(getElementById('reader'), reader);
  for (const id of ['relatedLinks', 'reviewLinks']) {
    const links = getElementById(id).innerHTML;
    assert.match(links, /second%26target/);
    assert.doesNotMatch(links, /some-id/);
  }
});
