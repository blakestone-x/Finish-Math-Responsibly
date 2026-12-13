'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {gunzipSync,gzipSync}=require('node:zlib');
const {readFileSync}=require('node:fs');
const {createHash,webcrypto}=require('node:crypto');
const {runInNewContext}=require('node:vm');
const data=require('../dist/math-data.js');
const bytes=readFileSync(require.resolve('../dist/math-feed.json.gz'));
const manifest=require('../dist/math-feed.json');
const sha=b=>createHash('sha256').update(b).digest('hex');

test('published archive has a reversible path and folder index with archived files preserved',()=>{
  assert.equal(sha(bytes),manifest.sha256);
  const d=data.unpack(manifest,JSON.parse(gunzipSync(bytes)));
  assert.equal(d.paths.size,manifest.counts.active+manifest.counts.archived);
  assert.equal(d.cards.flatMap(g=>g.files).length,manifest.counts.active);
  for(const f of d.files) {
    assert.equal(decodeURIComponent(data.pathURL(f.path)),f.path);
    assert.ok(d.changes[f.latest].some(e=>e.item===f));
    assert.equal(f.versions.length,f.edits.length);
    const latest=f.edits.findIndex(n=>n>=0);
    assert.deepEqual(f.versions[latest],{sha256:f.sha256,size:f.size});
    f.edits.forEach((n,i)=>{
      if(n<0 || (i!==latest && !manifest.priorVersionsSha256)) assert.equal(f.versions[i],null);
      else assert.ok(f.versions[i]);
    });
    if(f.removed) assert.notEqual(f.rev,manifest.revision);
  }
  for(const [id,cards] of d.related)assert.ok(cards.every(c=>c.related.includes(id)));
  assert.equal(data.norm('Erdős #616'),'erdos 616');
});
test('path traversal, control characters and accidental external paths are rejected',()=>{
  for(const id of ['../x','/root','//example.com','\n','path\\fake','A/./B'])assert.equal(data.validPath(id),false);
  assert.equal(data.pathURL('A/π #1.md'),'A/%CF%80%20%231.md');
});

const blob=s=>[sha(s),Buffer.byteLength(s)];
// Each letter identifies a commit and the contents of proof.md at that edit.
// index.md stays live even when the proof is archived.
function edition(ids='a',edits=Array.from(ids,(_,i)=>i)){
  const commits=Array.from(ids,id=>[id.repeat(40),100,'commit '+id]);
  const [current,...prior]=edits.filter(i=>i>=0).map(i=>blob(ids[i]));
  return {schema:1,source:'blakestone-x/math',revision:commits[0][0],commits,
    files:[['index.md',...blob('index'),[ids.length-1],'Index'],['proof.md',...current,edits,'Proof']],
    priorVersions:prior.length?{'proof.md':prior}:{},
    cards:[{folder:'',title:'Edition '+ids[0],summary:'',entry:'index.md',related:[],signals:[]}]};
}
function pack(d){
  const body=gzipSync(JSON.stringify(d));
  const active=d.files.filter(row=>row[3][0]>=0).length;
  const meta={schema:1,source:d.source,revision:d.revision,committed:d.commits[0][1],
    size:body.length,sha256:sha(body),counts:{commits:d.commits.length,active,archived:d.files.length-active,folders:0}};
  if('catalogIdsSha256' in d)meta.catalogIdsSha256=d.catalogIdsSha256;
  if('priorVersions' in d){
    const keys=Object.keys(d.priorVersions).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
    meta.priorVersionsSha256=sha(JSON.stringify(d.priorVersions,keys)+'\n');
  }
  return {body,meta};
}
const fixture=ids=>pack(edition(ids));
function runtime(local,incoming,requests=[],clock=Date){
  const window={};
  runInNewContext(readFileSync(require.resolve('../dist/math-data.js'),'utf8'),
    {window,Response,AbortSignal,crypto:webcrypto,Blob,DecompressionStream,TextEncoder,Date:clock,
      fetch:async url=>{
        requests.push(url);
        const v=url.startsWith('https://')?incoming:local;
        return new Response(url.split('?')[0].endsWith('.gz')?v.body:JSON.stringify(v.meta));
      }});
  return window.FmrArchive;
}
test('versions align with edits through deletion, restoration and unknown legacy bytes',()=>{
  const version=s=>({sha256:sha(s),size:Buffer.byteLength(s)});
  for(const [ids,edits,versions] of [
    ['cba',[-1,1,2],[null,version('b'),version('a')]],
    ['edcba',[0,1,-3,3,4],[version('e'),version('d'),null,version('b'),version('a')]]
  ]){
    const d=edition(ids,edits);
    assert.deepEqual(data.unpack(pack(d).meta,d).paths.get('proof.md').versions,versions);
    const legacy=edition(ids,edits);
    delete legacy.priorVersions;
    const latest=edits.findIndex(n=>n>=0);
    const known=versions.map((v,i)=>i===latest?v:null);
    assert.deepEqual(data.unpack(pack(legacy).meta,legacy).paths.get('proof.md').versions,known);
  }
});
test('version maps must have a matching manifest field and exactly cover earlier file contents',()=>{
  const {meta}=fixture('ba'),pair=blob('a'),valid={'proof.md':[pair]};
  const badRows=[null,[],[pair,pair],[null],[[pair[0]]],[[...pair,0]],[['X'.repeat(64),1]]];
  for(const size of [true,null,-1,1.5,(110<<20)+1])badRows.push([[pair[0],size]]);
  const badMaps=[undefined,null,[],{}, {...valid,missing:[pair]}, {...valid,'index.md':[]}];
  for(const rows of badRows)badMaps.push({'proof.md':rows});
  for(const invalid of badMaps){
    const d=edition('ba');
    if(invalid===undefined) delete d.priorVersions;
    else d.priorVersions=invalid;
    assert.throws(()=>data.unpack(meta,d),/Incomplete research archive/);
  }
  const {priorVersionsSha256,...legacy}=meta;
  for(const m of [legacy,{...meta,priorVersionsSha256:null},{...meta,priorVersionsSha256:'bad'}]){
    assert.throws(()=>data.unpack(m,edition('ba')),/Incomplete research archive/);
  }
  const deletedTwice=edition('cba',[-1,-2,2]);
  assert.throws(()=>data.unpack(pack(deletedTwice).meta,deletedTwice),/Incomplete research archive/);
});
test('the browser verifies the compact UTF-8 map digest in Unicode code point order',async()=>{
  const d=edition('ba');
  // Integer keys reorder in ordinary JSON.stringify, and UTF-16 sorts 📄 before U+E000.
  for(const path of ['2','10','📄.md','\ue000.md','"β.md','__proto__']){
    d.files.push([path,...blob(path),[0,1],path]);
    d.priorVersions={...d.priorVersions,[path]:[blob('')]};
  }
  const pair=pack(d);
  const loaded=await runtime(pair,pair).load();
  assert.equal(loaded.paths.get('__proto__').versions[1].size,0);
  pair.meta.priorVersionsSha256='0'.repeat(64);
  await assert.rejects(runtime(pair,pair).load(),/Incomplete research archive/);
});
test('an unchanged compressed digest cannot conceal a missing or changed history digest',async()=>{
  const current=fixture('ba');
  for(const pin of [undefined,'0'.repeat(64)]){
    const incoming={...current,meta:{...current.meta,priorVersionsSha256:pin}};
    const browser=runtime(current,incoming);
    await assert.rejects(browser.latest());
    assert.equal((await browser.load()).meta.priorVersionsSha256,current.meta.priorVersionsSha256);
  }
});
test('catalog pins must be valid and match in both archive parts or be absent from both',()=>{
  const pin=sha('["id"]\n'),legacy=fixture('ba').meta;
  assert.equal(data.unpack(legacy,edition('ba')).meta.catalogIdsSha256,undefined);
  const pinned={...edition('ba'),catalogIdsSha256:pin};
  const missing=pack(pinned).meta;
  delete missing.catalogIdsSha256;
  for(const [meta,body] of [
    [missing,pinned],
    [{...legacy,catalogIdsSha256:pin},edition('ba')],
    [{...missing,catalogIdsSha256:sha('["other"]\n')},pinned]
  ])assert.throws(()=>data.unpack(meta,body),/Incomplete research archive/);
  for(const catalogIdsSha256 of [null,'','abc','A'.repeat(64),[pin]]){
    const body={...edition('ba'),catalogIdsSha256};
    assert.throws(()=>data.unpack(pack(body).meta,body),/Incomplete research archive/);
  }
});
test('an unchanged compressed digest cannot conceal a missing or changed catalog pin',async()=>{
  const current=pack({...edition('ba'),catalogIdsSha256:sha('["id"]\n')});
  for(const pin of [undefined,sha('["other"]\n')]){
    const incoming={...current,meta:{...current.meta,catalogIdsSha256:pin}};
    const browser=runtime(current,incoming);
    const loaded=await browser.load();
    await assert.rejects(browser.latest(),/Incomplete research archive/);
    assert.equal(await browser.load(),loaded);
  }
});
test('a catalog can be pinned and relinked at the same math revision but cannot lose its pin',async()=>{
  const incoming=pack({...edition('ba'),catalogIdsSha256:sha('["id"]\n')});
  let time=0;
  const browser=runtime(fixture('ba'),incoming,[],{now:()=>time});
  const pinned=await browser.latest();
  assert.equal(pinned.meta.catalogIdsSha256,incoming.meta.catalogIdsSha256);
  const relinked=edition('ba');
  relinked.cards[0].related=['new-link'];
  relinked.catalogIdsSha256=sha('["new-link"]\n');
  Object.assign(incoming,pack(relinked));
  time+=60000;
  const updated=await browser.latest();
  assert.equal(updated.meta.revision,pinned.meta.revision);
  assert.equal(updated.meta.catalogIdsSha256,relinked.catalogIdsSha256);
  assert.equal(updated.related.get('new-link')[0],updated.cards[0]);
  for(const ids of ['ba','cba']){
    Object.assign(incoming,fixture(ids));
    time+=60000;
    await assert.rejects(browser.latest(),/Incomplete research archive/);
    assert.equal(await browser.load(),updated);
  }
});
test('a new source commit updates the site without redeployment even with the same timestamp', async()=>{
  const old=fixture(),incoming=fixture('ba');
  const browser=runtime(old,incoming);
  assert.equal((await browser.load()).meta.revision,old.meta.revision);
  assert.equal((await browser.latest()).cards[0].title,'Edition b');
});
test('refresh bypasses stale pairs, shares checks and rejects rollback after adopting a newer edition',async()=>{
  const old=fixture(),incoming=fixture('ba'),log=[];
  let time=60000;
  const browser=runtime(old,incoming,log,{now:()=>time});
  await Promise.all([browser.latest(),browser.latest()]);
  assert.deepEqual(log.slice(0,2),['math-feed.json','math-feed.json.gz']);
  assert.equal(log.length,4);
  assert.ok(log[2].endsWith('math-feed.json?minute=1'));
  assert.ok(log[3].endsWith('math-feed.json.gz?sha256='+incoming.meta.sha256));
  const next=fixture('cba');
  time+=60000;
  Object.assign(incoming,old);
  await assert.rejects(browser.latest());
  assert.equal((await browser.load()).meta.revision,"b".repeat(40));
  time+=60000;
  Object.assign(incoming,next);
  assert.equal((await browser.latest()).meta.revision,next.meta.revision);
  assert.ok(log.at(-2).endsWith('?minute=3'));
  assert.ok(log.at(-1).endsWith('?sha256='+next.meta.sha256));
});
test('a stale, diverging or corrupted remote cannot replace an intact bundled snapshot',async()=>{
  const old=fixture(),current=fixture('ba'),broken=fixture('cba');
  broken.body[12]^=1;
  for(const next of [old,fixture('de'),broken]){
    const browser=runtime(current,next);
    await assert.rejects(browser.latest());
    assert.equal((await browser.load()).meta.revision,current.meta.revision);
  }
});
test('legacy archives can gain a pinned history at the same revision and cannot lose it later',async()=>{
  const old=edition('cba',[-1,1,2]),incoming=pack(old);
  delete old.priorVersions;
  let time=0;
  const browser=runtime(pack(old),incoming,[],{now:()=>time});
  assert.equal((await browser.load()).paths.get('proof.md').versions[2],null);
  const upgraded=await browser.latest();
  assert.equal(upgraded.paths.get('proof.md').versions[2].sha256,sha('a'));
  const restored=edition('edcba',[0,1,-3,3,4]);
  restored.files.push(['brief.md',...blob('brief'),[-1,1],'Brief']);
  const next=pack(restored);
  delete restored.priorVersions;
  time+=60000;
  Object.assign(incoming,pack(restored));
  await assert.rejects(browser.latest());
  assert.equal(await browser.load(),upgraded);
  time+=60000;
  Object.assign(incoming,next);
  assert.equal((await browser.latest()).paths.get('proof.md').versions[3].sha256,sha('b'));
});
test('refresh allows relinking but rejects rehashed edits, paths, commits and historical bytes',async()=>{
  const old=edition('ba'),current=pack(old);
  old.cards[0].related=['new-link'];
  assert.equal((await runtime(current,pack(old)).latest()).cards[0].related[0],'new-link');
  async function rejected(previous,d){
    const next=pack(d);
    // Both editions stand alone. Only comparison with the current edition should fail.
    await runtime(next,next).load();
    const browser=runtime(previous,next);
    await assert.rejects(browser.latest());
    assert.equal((await browser.load()).meta.sha256,previous.meta.sha256);
  }
  for(const change of [
    d=>d.commits[2][0]='f'.repeat(40),
    d=>d.commits[2][1]++,
    d=>d.commits[2][2]='rewritten',
    d=>d.files.push(['backdated.md',...blob('added'),[2],'']),
    d=>{d.files.pop();delete d.priorVersions['proof.md'];},
    d=>d.priorVersions['proof.md'][1][0]=sha('forged'),
    d=>d.priorVersions['proof.md'][1][1]++,
    d=>d.priorVersions['proof.md'].reverse()
  ]){
    const d=edition('cba');
    change(d);
    await rejected(current,d);
  }
  await rejected(current,edition('cba',[0,2]));
  await rejected(current,edition('cba',[0,-2,2]));
  await rejected(pack(edition('ba',[1])),edition('cba')); // extra edit at the previous tip
  delete old.priorVersions;
  const forged=edition('cba');
  forged.priorVersions['proof.md'][0]=blob('changed');
  await rejected(pack(old),forged);
  delete forged.priorVersions; // a legacy update would lose the known bytes at b
  await rejected(pack(old),forged);
});
