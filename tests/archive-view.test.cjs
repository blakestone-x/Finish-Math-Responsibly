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
  // Commit 1 did not touch this file. The deletion occupies a slot but has no bytes.
  const file = {path, folder:'', title:'Latest title', ext:'md', rev:tip, latest:0,
    removed:false, ...current, edits:[0, -3, 3, 4],
    versions:[current, null, legacy ? null : earlier, legacy ? null : empty]};
  const group = {files:[file], related:['some-id'], folder:''};
  return {base:'', commits, meta:{revision:tip, sha256:'f'.repeat(64)},
    paths:new Map([[path, file]]), groups:new Map([['', group]])};
}

async function visit(rev, legacy = false, latest) {
  const data = edition(legacy);
  const nodes = new Map(), opened = [], copied = [];
  function getElementById(id) {
    const marker = 'id="' + id + '"';
    if (!shell.includes(marker) && !nodes.get('work')?.innerHTML?.includes(marker)) return null;
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  }
  const document = {documentElement:{dataset:{}}, getElementById, addEventListener() {}};
  const location = new URL('https://example.org/math.html?file=' + path);
  if (rev !== undefined) location.searchParams.set('rev', rev);
  const window = {
    FmrArchive:{...archive, load:async () => data, latest:latest ?? (async () => data)},
    FmrPaper:{open(container, options) { opened.push({container, ...options}); }}
  };
  runInNewContext(script, {window, document, location, URL, URLSearchParams,
    navigator:{clipboard:{writeText:async text => copied.push(text)}},
    addEventListener() {}, setInterval() {}, matchMedia:() => ({matches:false})},
    {filename:'math.js'});
  await new Promise(resolve => setImmediate(resolve));
  const html = getElementById('work').innerHTML;
  // A renderer crash must not count as a successful refusal of an invalid pin.
  assert.ok(html);
  assert.doesNotMatch(html, /did not load or pass its integrity checks/);
  return {html, opened, copied, getElementById, file:data.paths.get(path)};
}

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
