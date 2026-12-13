'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const manifest = require('../dist/manifest.json');
const audit = require('../dist/formal-index.json');
const collections = require('../dist/collections.json');

const project = 'https://github.com/blakestone-x/Finish-Math-Responsibly';
const sha = '0123456789abcdef0123456789abcdef01234567';
const base = `https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/${sha}/dist/`;
const snapshots = ['catalog.json.gz','manifest.json','changes.json','reviews.json','research.json',
  'formal-index.json','assignments.json','triage.json'];
const bundled = ['dossiers.json','collections.json'];

const context = {
  project, baseURL:base.replace(sha,'main'), upstream:'https://github.com/lefttosolve2/open-math-agents', URL, URLSearchParams,
  enc:encodeURIComponent, esc:String, num:String, fmt:String, normalize:s => s.toLowerCase(),
  icon:() => '', select:() => '', intro:String, entries:items => items.join(''),
  idx:() => '#index', urlFor:id => '#p/'+id, doc:path => project+'/blob/main/'+path,
  href:(url,label) => `<a href="${url}">${label}</a>`
};
context.window = context;
for (const name of ['continuity.js','coverage.js'])
  runInNewContext(readFileSync(require.resolve('../dist/'+name),'utf8'), context, {filename:name});

function render(activeBase, expectedBase) {
  const html = context.FmrCoverage.render(manifest, audit, collections, null, activeBase);
  const downloads = [...html.matchAll(/<a\b[^>]*\bdownload\b[^>]*>/g)].map(([a]) => a.match(/href="([^"]+)"/)[1]);
  assert.deepEqual(downloads.sort(), [...bundled, ...snapshots.map(name => expectedBase+name)].sort(), activeBase);
  assert.match(html, /<button\b[^>]*id="download-credits"/);
  return [...html.matchAll(/href="([^"]+)"/g)].map(([,url]) => url);
}

test('coverage cites the FMR commit and pins downloads while keeping guides and collections local', () => {
  const links = render(base, base);
  assert.ok(links.includes(`${project}/tree/${sha}/dist`));
  for (const name of snapshots) assert.ok(!links.includes(name), name);
});

test('coverage keeps bundled links and omits the FMR citation for untrusted or unpinned editions', () => {
  for (const candidate of ['', context.baseURL, base.replace('https:', 'http:'),
    base.replace('raw.githubusercontent.com','example.org'),
    base.replace('blakestone-x','other'), base.replace(sha,sha.toUpperCase()),
    base.replace(sha,sha.slice(1)), base.replace(sha,sha+'0'), base.replace(sha,'g'.repeat(40)), base+'extra/']) {
    const links = render(candidate, '');
    assert.ok(!links.some(url => url.startsWith(project+'/tree/')), candidate);
    if (candidate) assert.ok(!links.some(url => url.startsWith(candidate)), candidate);
  }
});
