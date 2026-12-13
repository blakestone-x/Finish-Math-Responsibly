'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {gunzipSync} = require('node:zlib');
const {createHash} = require('node:crypto');
const vm = require('node:vm');
const katex = require('../dist/vendor/katex.min.js');
const guides = require('../dist/dossiers.json');
const credits = require('../dist/credit.json');
const manifest = require('../dist/manifest.json');
const file = name => readFileSync(join(__dirname, '../dist', name));
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');

test('published guides and credits resolve against the exact bundled edition', () => {
  const compressed = file('catalog.json.gz');
  assert.equal(checksum(compressed), manifest.sha256);
  const {columns, rows, meta} = JSON.parse(gunzipSync(compressed));
  assert.equal(meta.revision, manifest.revision);
  assert.equal(rows.length, manifest.total);
  const id = columns.indexOf('id');
  assert.ok(id >= 0);
  const ids = new Set(rows.map(row => row[id]));
  const journal = file('changes.json');
  if (manifest.changesHash) assert.equal(checksum(journal), manifest.changesHash);
  assert.equal(JSON.parse(journal).revision, manifest.revision);
  for (const problem of Object.keys(credits.byProblem)) assert.ok(ids.has(problem), problem);
  for (const [problem, guide] of Object.entries(guides)) {
    assert.ok(ids.has(problem), problem);
    for (const key of ['statement', 'significance', 'difficulty', 'progress', 'remaining', 'proposer', 'year']) {
      assert.ok(typeof guide[key] === 'string' && guide[key].trim(), problem + ' / ' + key);
    }
    assert.ok(guide.timeline.length, problem + ' needs cited history');
    for (const entry of guide.timeline) {
      for (const key of ['date', 'title', 'detail', 'credit', 'url']) {
        assert.ok(typeof entry[key] === 'string' && entry[key].trim(), problem + ' timeline / ' + key);
      }
    }
    for (const edge of guide.related) {
      assert.ok(ids.has(edge.id) && edge.id !== problem, problem + ' → ' + edge.id);
      assert.ok(edge.type.trim() && edge.note.trim(), problem + ' needs a relationship explanation');
    }
  }
});

test('all guide expressions render to native MathML with bundled KaTeX', t => {
  const config = {output:'mathml', strict:'error', trust:false, maxExpand:300, maxSize:6};
  let formulas = 0;
  function inspect(value, key) {
    if (value && typeof value === 'object') {
      for (const [name, child] of Object.entries(value)) inspect(child, key + '/' + name);
    } else if (typeof value === 'string') {
      const pieces = value.split(/(\$[^$\n]+\$)/);
      for (const [i, part] of pieces.entries()) {
        if (i % 2 === 0) {
          assert.ok(!part.includes('$'), key + ' has an unmatched math delimiter');
          continue;
        }
        const tex = part.slice(1, -1);
        const html = katex.renderToString(tex, config);
        assert.match(html, /<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML">/, key);
        assert.match(html, /<annotation encoding="application\/x-tex">/, key);
        assert.doesNotMatch(html, /katex-error|<merror|<script|<a\s|<img\s/i, key);
        formulas++;
      }
    }
  }
  inspect(guides, 'guides');
  assert.ok(formulas > 0);
  t.diagnostic(formulas + ' expressions in ' + Object.keys(guides).length + ' guides');
});

test('the shipped credit register replays and links each guide and contributor', () => {
  const window = {};
  const ctx = {window, URL, TextEncoder};
  for (const script of ['continuity.js','credits.js'])
    vm.runInNewContext(file(script).toString(), ctx, {filename:script});
  const renderer = window.FmrCredit;
  const {columns,rows} = JSON.parse(gunzipSync(file('catalog.json.gz')));
  const ids = new Set(rows.map(r => r[columns.indexOf('id')]));
  window.FmrContinuity.check(null, {
    credit: credits, ledger:JSON.parse(file('reviews.json')), events:JSON.parse(file('research.json')).events
  }, ids);
  renderer.install(credits);
  const directory = renderer.directory();
  for (const id of Object.keys(guides)) {
    const html = renderer.problem(id);
    assert.ok(html.includes('href="#credits"'), 'Missing credits for ' + id);
    assert.ok(directory.includes('href="#p/' + encodeURIComponent(id) + '"'), id);
  }
  for (const name of Object.keys(credits.byContributor)) {
    if (name.toLowerCase() === 'unknown') continue;
    const encoded = encodeURIComponent(name).replaceAll("'", '&#39;');
    assert.ok(directory.includes('href="#person/' + encoded + '"'), name);
    assert.ok(renderer.person(name).includes('href="#p/'), name);
  }
});

test('the index prioritizes exact demo names and keeps Ramsey parameters together', () => {
  // Execute the shipped search and indexing functions without starting a browser or fetching data.
  const app = file('app.js').toString();
  const helpers = [
    app.slice(app.indexOf('const normalize ='), app.indexOf('async function get(')),
    app.slice(app.indexOf('const guideTitles='), app.indexOf('const correctedLinks=')),
    app.slice(app.indexOf('const featureIds='), app.indexOf('function listed('))
  ];
  const {records,lookup,search} = vm.runInNewContext([
    ...helpers, 'let records, lookup, byId, fields, sources; indexData(catalog); ({records,lookup,search})'
  ].join('\n'), {catalog: JSON.parse(gunzipSync(file('catalog.json.gz'))), dossiers:guides,
    FmrCredit: {names: () => ''}});
  const hits = value => {
    const query = search.query(value);
    return records.filter(row => query.matches(lookup.get(row.id))).sort(query.compare);
  };
  for (const [id, queries] of [
    ['ComplexityTheory.P_ne_NP', ['P versus NP', 'P vs. NP', 'P = NP', 'P ≠ NP', 'P \\neq NP']],
    ['ComplexityTheory.NP_ne_coNP', ['NP vs coNP', 'NP≠coNP']],
    ['RamseyNumbers.ramsey_number_three_three', ['R(3,3)', 'r (3, 3)']],
    ['RamseyNumbers.ramsey_number_five_five', ['R(5,5)', 'Ramsey number R(5, 5)']],
    ['CollatzConjecture.collatz_conjecture', ['3x+1', '3n + 1']],
    ['EulerSumOfPowers.eulers_sum_of_powers_conjecture', ['Euler fifth powers', 'Euler sum of powers']],
    ['opg-p-vs-np', ['opg-p-vs-np']]
  ]) {
    for (const query of queries) assert.equal(hits(query)[0]?.id, id, query);
  }
  assert.ok(!hits('R(3,3)').some(row => row.id === 'GoldbachConjecture.goldbach'));
  assert.ok(!hits('R(5,5)').some(row => row.id === 'RamseyNumbers.ramsey_number_three_three'));
});
