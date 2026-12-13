'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createHash,webcrypto}=require('node:crypto');
const {runInNewContext}=require('node:vm');
const {gzipSync,gunzipSync}=require('node:zlib');
const {catalogLinks}=require('../dist/math-data.js');
const script=readFileSync(require.resolve('../dist/math-data.js'),'utf8');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function runtime({manifest,bytes},requests=[],statuses={}){
  const window={};
  runInNewContext(script,{window,Response,AbortSignal,crypto:webcrypto,Blob,DecompressionStream,TextEncoder,
    async fetch(url){
      requests.push(url);
      const status=statuses[url]??200;
      if(url==='manifest.json')return Response.json(manifest,{status});
      if(url==='catalog.json.gz')return new Response(bytes,{status});
      throw Error('Unexpected request '+url);
    }});
  return window.FmrArchive;
}

function fixture(rows,columns=['title','id'],overrides={}){
  const meta={schema:2,synced:'2026-01-01T00:00:00Z',revision:'a'.repeat(40),total:rows.length};
  const bytes=gzipSync(JSON.stringify({meta:{...meta,...overrides},columns,rows}));
  return {manifest:{...meta,sha256:sha(bytes)},bytes};
}

test('concurrent archive readers share one local catalog check across all cards',async()=>{
  const manifest=require('../dist/manifest.json');
  const bytes=readFileSync(require.resolve('../dist/catalog.json.gz'));
  const requests=[], browser=runtime({manifest,bytes},requests);
  assert.deepEqual(requests,[]);
  const [catalog,other]=await Promise.all([browser.localCatalog(),browser.localCatalog()]);
  assert.equal(catalog,other);
  assert.equal(await browser.localCatalog(),catalog);
  assert.deepEqual(requests.sort(),['catalog.json.gz','manifest.json']);
  assert.equal(catalog.ids.size,manifest.total);
  const sorted=[...catalog.ids].map(id=>Buffer.from(id)).sort(Buffer.compare).map(b=>b.toString());
  assert.equal(catalog.sha256,sha(JSON.stringify(sorted)+'\n'));
  // A catalog refresh can legitimately precede the next archive build.
  const meta=require('../dist/math-feed.json');
  const {cards}=JSON.parse(gunzipSync(readFileSync(require.resolve('../dist/math-feed.json.gz'))));
  const state=!meta.catalogIdsSha256?'legacy':meta.catalogIdsSha256===catalog.sha256?'current':'different';
  for(const {related} of cards){
    const links=catalogLinks(meta,related,catalog);
    assert.equal(links.state,state);
    assert.deepEqual(links.ids,related.filter(id=>catalog.ids.has(id)));
  }
});

test('ID fingerprints match Python code point ordering, compact UTF-8 and the final newline',async()=>{
  // Python tools.math_feed.sha(encode(sorted(ids))). UTF-16 puts 📄 before U+E000.
  // Python str.strip() preserves U+FEFF at either edge of an ID.
  const ids=['📄','\ue000','e\u0301','é','a','a2','2','10','"β','__proto__','\ufeffid','id\ufeff'];
  const expected='19eb33d9ba6f7d60367d4944bb02d83c79728df21a4c1591f6204ccd1b9c612e';
  for(const pair of [fixture(ids.map(id=>['title',id])),
    fixture(ids.map(id=>[id,'edited']).reverse(),['id','title'])]){
    const catalog=await runtime(pair).localCatalog();
    assert.equal(catalog.sha256,expected);
    assert.deepEqual(new Set(catalog.ids),new Set(ids));
  }
});

test('failed or partial downloads can be retried on the next visit',async()=>{
  const pair=fixture([['Title','id']]);
  for(const url of ['manifest.json','catalog.json.gz']){
    for(const status of [206,503]){
      const statuses={[url]:status}, browser=runtime(pair,[],statuses);
      await assert.rejects(browser.localCatalog());
      delete statuses[url];
      assert.deepEqual([...(await browser.localCatalog()).ids],['id']);
    }
  }
});

test('broken gzip, digest mismatches and mixed catalog editions are rejected',async()=>{
  const pair=fixture([['Title','id']]);
  const bytes=Buffer.from('not gzip');
  await assert.rejects(runtime({bytes,manifest:{...pair.manifest,sha256:sha(bytes)}}).localCatalog());
  const wrongTotal=fixture([['Title','id']],['title','id'],{total:2});
  await assert.rejects(runtime(wrongTotal).localCatalog());
  for(const change of [{sha256:'0'.repeat(64)},{schema:1},{revision:'b'.repeat(40)},
    {synced:'2026-01-02T00:00:00Z'},{total:2}]){
    const manifest={...pair.manifest,...change};
    await assert.rejects(runtime({...pair,manifest}).localCatalog(),JSON.stringify(change));
  }
});

test('even correctly hashed catalogs must have one ID column and unique nonempty exact IDs',async()=>{
  const invalid=[null,42,'',' ',' leading','trailing ','\ud800','\u0085id','id\u0085','\u001cid','id\u001c'];
  for(const pair of [fixture([['a']],['title']),fixture([['a','b']],['id','id']),
    fixture([]),fixture([['A','same'],['B','same']]),fixture([['short']]),fixture(['ab']),
    ...invalid.map(id=>fixture([['Title',id]]))]){
    await assert.rejects(runtime(pair).localCatalog(),gunzipSync(pair.bytes).toString());
  }
});

test('a missing target on another card invalidates a matching archive pin',()=>{
  const catalog={ids:new Set(['here','elsewhere']),sha256:'a'.repeat(64)};
  const current={catalogIdsSha256:catalog.sha256},related=['here'];
  const allTargets=new Map([['here',[{folder:'A'}]],['elsewhere',[{folder:'B'}]]]);
  assert.deepEqual(catalogLinks(current,related,catalog,allTargets),{state:'current',ids:related,missing:0});
  allTargets.set('missing',[{folder:'B'}]);
  assert.deepEqual(catalogLinks(current,related,catalog,allTargets),{state:'invalid',ids:[],missing:0});
  const different={catalogIdsSha256:'b'.repeat(64)};
  assert.deepEqual(catalogLinks(different,related,catalog,allTargets),{state:'different',ids:related,missing:0});
  assert.deepEqual(catalogLinks({},related,catalog,allTargets),{state:'legacy',ids:related,missing:0});
});

test('only exact local targets survive catalog drift or legacy metadata',()=>{
  const catalog={ids:new Set(['abc','é','other']),sha256:'a'.repeat(64)};
  const current={catalogIdsSha256:catalog.sha256},different={catalogIdsSha256:'b'.repeat(64)};
  const present=['é','abc'],mixed=Object.freeze(['é','ABC','e\u0301','abc']);
  assert.deepEqual(catalogLinks(current,present,catalog),{state:'current',ids:present,missing:0});
  for(const [meta,state] of [[different,'different'],[{},'legacy']]){
    assert.deepEqual(catalogLinks(meta,present,catalog),{state,ids:present,missing:0});
    assert.deepEqual(catalogLinks(meta,mixed,catalog),{state,ids:present,missing:2});
    assert.deepEqual(catalogLinks(meta,['ABC'],catalog),{state,ids:[],missing:1});
  }
  assert.deepEqual(catalogLinks(current,mixed,catalog),{state:'invalid',ids:[],missing:2});
  for(const catalogIdsSha256 of [null,'bad','A'.repeat(64)]){
    const links=catalogLinks({catalogIdsSha256},present,catalog);
    assert.equal(links.state,'invalid');
    assert.deepEqual(links.ids,[]);
  }
  for(const meta of [current,different,{}]){
    assert.deepEqual(catalogLinks(meta,present,null),{state:'unavailable',ids:[],missing:0});
  }
});
