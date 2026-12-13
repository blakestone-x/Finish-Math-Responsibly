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

function edition(legacy) {
  const commits = [tip, unrelated, removed, prior, first].map((oid, i) => [oid, 100 - i, 'Edit ' + i]);
  const header = {schema:1, source:'blakestone-x/math', revision:tip};
  const meta = {...header, committed:100, sha256:'f'.repeat(64), size:1,
    counts:{commits:commits.length, active:1, archived:0, folders:0}};
  // Commit 1 did not touch this file. The deletion occupies a slot but has no bytes.
  const body = {...header, commits,
    files:[[path, current.sha256, current.size, [0, -3, 3, 4], 'Latest title']],
    cards:[{folder:'', title:'Root', summary:'', related:['some-id'], signals:[]}]};
  if (!legacy) {
    meta.priorVersionsSha256 = 'e'.repeat(64);
    body.priorVersions = {[path]:[earlier, empty].map(pin => [pin.sha256, pin.size])};
  }
  return {base:'', ...archive.unpack(meta, body)};
}

function visit(rev, legacy, latest) {
  return render(rev === undefined ? {file:path} : {file:path, rev}, legacy, latest);
}

async function render(params, legacy = false, latest) {
  const data = edition(legacy);
  const nodes = new Map([
    ['find', {value:params.q || ''}], ['sort', {value:'new'}], ['views', {querySelector:() => null}],
    ['content', {focus() { document.activeElement = this; }}]
  ]);
  const opened = [], copied = [], listeners = {};
  function getElementById(id) {
    const marker = 'id="' + id + '"';
    if (!shell.includes(marker) && !nodes.get('work')?.innerHTML?.includes(marker)) return null;
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  }
  const document = {documentElement:{dataset:{}}, getElementById, querySelectorAll:() => [],
    addEventListener(type, handler) { listeners[type] = handler; }};
  const location = new URL('https://example.org/math.html?' + new URLSearchParams(params));
  const history = {pushState(state, title, href) { location.href = href; }};
  function click(href) {
    const link = new URL(href, location);
    let handled = false;
    listeners.click({target:{closest:() => link}, button:0, preventDefault() { handled = true; }});
    return handled;
  }
  const window = {
    FmrArchive:{...archive, load:async () => data, latest:latest ?? (async () => data)},
    FmrPaper:{open(container, options) { opened.push({container, ...options}); }}
  };
  runInNewContext(script, {window, document, location, history, scrollTo() {}, URL, URLSearchParams,
    navigator:{clipboard:{writeText:async text => copied.push(text)}},
    addEventListener() {}, setInterval() {}, matchMedia:() => ({matches:false})},
    {filename:'math.js'});
  await new Promise(resolve => setImmediate(resolve));
  const html = getElementById('work').innerHTML;
  // A renderer crash must not count as a successful refusal of an invalid pin.
  assert.ok(html);
  assert.doesNotMatch(html, /did not load or pass its integrity checks/);
  return {html, opened, copied, getElementById, file:data.paths.get(path), click, document, location};
}

async function findUpdate(revision, legacy = false) {
  const page = await render({tab:'changes', q:revision}, legacy);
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

test('invalid, unknown, unrelated, deleted and unrecorded revisions never open or cite current bytes', async () => {
  for (const [revision, legacy] of [[''], [prior.slice(0, 9)], ['f'.repeat(40)],
                                   [unrelated], [removed], [prior, true]]) {
    const {html, opened, getElementById} = await visit(revision, legacy);
    assert.deepEqual(opened, [], revision);
    assert.equal(getElementById('copy'), null, revision);
    assert.ok(!html.includes(current.sha256), revision);
    assert.doesNotMatch(html, /Checking the latest edition/);
  }
});

test('a missing legacy digest can be filled by a newer edition and stays unavailable offline', async () => {
  const updated = await visit(prior, true, async () => edition(false));
  assert.deepEqual(updated.opened, [
    {container:updated.getElementById('reader'), revision:prior, path, ...earlier}
  ]);
  const offline = await visit(prior, true, async () => { throw Error('Offline'); });
  assert.deepEqual(offline.opened, []);
  assert.equal(offline.getElementById('copy'), null);
  assert.doesNotMatch(offline.html, /Checking the latest edition/);
});
