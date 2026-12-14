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
const refURL='https://api.github.com/repos/blakestone-x/Finish-Math-Responsibly/git/ref/heads/main';
const ref=sha=>({ref:'refs/heads/main',object:{type:'commit',sha}});
const dist=sha=>'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/'+sha+'/dist/';
const first='1'.repeat(40),second='2'.repeat(40),third='3'.repeat(40);
const bundled=['math-feed.json','math-feed.json.gz'];
const downloads=sha=>[refURL,...bundled.map(file=>dist(sha)+file)];
const scripts=['continuity','math-data'].map(name=>readFileSync(require.resolve('../dist/'+name+'.js'),'utf8'));
function runtime(local,incoming,{calls=[],now=()=>0,readRef=()=>Response.json(ref(first)),statuses={}}={}){
  const context={window:{},Response,AbortSignal,crypto:webcrypto,Blob,DecompressionStream,TextEncoder,Date:{now},
    async fetch(url,options){
      calls.push({url,options});
      if(url===refURL)return readRef();
      const file=url.split('/').pop();
      if(!bundled.includes(file))throw Error('Unexpected download '+url);
      const pair=url===file?local:typeof incoming==='function'?await incoming(url):incoming;
      const status=statuses[url]??200;
      return file.endsWith('.gz')?new Response(pair.body,{status}):Response.json(pair.meta,{status});
    }};
  for(const script of scripts){
    runInNewContext(script,context);
    Object.assign(context,context.window);
  }
  return context.window.FmrArchive;
}
function checkDownloads(calls,urls){
  assert.deepEqual(calls.map(call=>call.url),urls);
  for(const {options} of calls){
    assert.equal(options.method??'GET','GET');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.ok(options.signal instanceof AbortSignal);
  }
}
function checkPublisher(snapshot,sha){
  assert.equal(snapshot.publisher,sha);
  assert.equal(snapshot.base,sha?dist(sha):'');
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
  const browser=runtime(fixture('ba'),incoming,{now:()=>time});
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
test('refresh shares one pinned pair even as main moves and rejects rollback after adoption',async()=>{
  const old=fixture(),incoming=fixture('ba'),next=fixture('cba'),calls=[];
  let time=0,head=first;
  function remote(url){
    // Main advances between the manifest and body. A mutable URL would mix them.
    if(url.endsWith('math-feed.json') && head===first)head=second;
    if(url.startsWith(dist(first)))return incoming;
    if(url.startsWith(dist(second)))return old;
    return next;
  }
  const browser=runtime(old,remote,{calls,now:()=>time,readRef:()=>Response.json(ref(head))});
  const [updated,other]=await Promise.all([browser.latest(),browser.latest()]);
  assert.equal(other,updated);
  assert.equal(await browser.latest(),updated);
  assert.equal(updated.meta.revision,incoming.meta.revision);
  checkPublisher(updated,first);
  checkDownloads(calls,[...bundled,...downloads(first)]);
  time+=60000;
  await assert.rejects(browser.latest());
  assert.equal(await browser.load(),updated);
  checkPublisher(updated,first);
  time+=60000;
  head=third;
  const recovered=await browser.latest();
  assert.equal(recovered.meta.revision,next.meta.revision);
  checkPublisher(recovered,third);
  checkDownloads(calls,[...bundled,...downloads(first),...downloads(second),...downloads(third)]);
});
test('a refresh or fallback still downloading gzip at the minute boundary is shared',async()=>{
  for(const statuses of [{},{[bundled[1]]:503}]){
    const calls=[],incoming=fixture('ba');
    let time=59999,started,release;
    const pending=new Promise(resolve=>{started=resolve;});
    const pause=new Promise(resolve=>{release=resolve;});
    const browser=runtime(fixture(),async url=>{
      if(url.endsWith('.gz')){
        started();
        await pause;
      }
      return incoming;
    },{calls,now:()=>time,statuses});
    const before=browser.latest();
    await pending;
    time++;
    const after=browser.latest();
    release();
    const [a,b]=await Promise.all([before,after]);
    assert.equal(a,b);
    checkPublisher(a,first);
    checkDownloads(calls,[...bundled,...downloads(first)]);
  }
});
test('identical bytes gain the current publisher without refetching gzip or changing earlier results',async()=>{
  const local=fixture('ba'),calls=[];
  let time=0,head=first;
  const remote={...local,meta:{...local.meta,counts:{folders:0,archived:0,active:2,commits:2}}};
  const browser=runtime(local,remote,{calls,now:()=>time,readRef:()=>Response.json(ref(head))});
  const original=await browser.load();
  checkPublisher(original,null);
  const pinned=await browser.latest();
  assert.notEqual(pinned,original);
  assert.equal(pinned.paths,original.paths);
  checkPublisher(pinned,first);
  assert.equal(await browser.load(),pinned);
  time+=60000;
  head=second;
  const republished=await browser.latest();
  assert.notEqual(republished,pinned);
  assert.equal(republished.paths,original.paths);
  assert.equal(await browser.load(),republished);
  checkPublisher(republished,second);
  checkPublisher(pinned,first);
  checkPublisher(original,null);
  checkDownloads(calls,[...bundled,refURL,dist(first)+bundled[0],refURL,dist(second)+bundled[0]]);
});
test('an unchanged digest cannot conceal inconsistent source metadata or counts',async()=>{
  const local=fixture('ba'),{meta}=local;
  Object.assign(meta.counts,{pdf:0,lean:0,linkedFolders:0});
  const changes=[{schema:2},{source:'other/math'},{revision:'d'.repeat(40)},
    {committed:meta.committed+1},{size:meta.size+1},{counts:null}];
  for(const key of Object.keys(meta.counts)){
    changes.push({counts:{...meta.counts,[key]:meta.counts[key]+1}});
    changes.push({counts:{...meta.counts,[key]:undefined}});
  }
  for(const change of changes){
    const browser=runtime(local,{...local,meta:{...meta,...change}});
    const original=await browser.load();
    await assert.rejects(browser.latest(),JSON.stringify(change));
    assert.equal(await browser.load(),original);
    checkPublisher(original,null);
  }
});
test('first load rejects coerced zero counts and inaccurate file and folder summaries',async()=>{
  const incoming=fixture('ba');
  for(const [field,values] of [
    ['folders',[null,false]],['archived',[null,false]],['pdf',[1]],['lean',[1]],['linkedFolders',[1]]
  ]){
    for(const value of values){
      const local=fixture();
      local.meta.counts[field]=value;
      assert.throws(()=>data.unpack(local.meta,edition()),/Incomplete research archive/);
      const fallback=await runtime(local,incoming).load();
      checkPublisher(fallback,first);
      assert.equal(fallback.meta.revision,incoming.meta.revision);
    }
  }
});
test('partial responses for either bundled file trigger one shared pinned fallback',async()=>{
  for(const [i,file] of bundled.entries()){
    const calls=[],incoming=fixture('ba');
    const browser=runtime(fixture(),incoming,{calls,statuses:{[file]:206}});
    const [fallback,other,latest]=await Promise.all([browser.load(),browser.load(),browser.latest()]);
    assert.equal(fallback,other);
    assert.equal(fallback,latest);
    assert.equal(await browser.latest(),fallback);
    assert.equal(fallback.meta.revision,incoming.meta.revision);
    checkPublisher(fallback,first);
    checkDownloads(calls,[...bundled.slice(0,i+1),...downloads(first)]);
  }
});
test('partial remote responses and a stale manifest paired with newer bytes leave the bundle intact',async()=>{
  const old=fixture(),incoming=fixture('ba'),newer=fixture('cba');
  const [,manifestURL,bodyURL]=downloads(first);
  for(const [pair,statuses] of [
    [incoming,{[manifestURL]:206}],[incoming,{[bodyURL]:206}],[{meta:incoming.meta,body:newer.body},{}]
  ]){
    const calls=[],browser=runtime(old,pair,{calls,statuses});
    const original=await browser.load();
    await assert.rejects(browser.latest());
    assert.equal(await browser.load(),original);
    checkPublisher(original,null);
    checkDownloads(calls,[...bundled,refURL,manifestURL,...(statuses[manifestURL]?[]:[bodyURL])]);
  }
});
test('failed or invalid main resolution never tries a mutable URL and can recover next minute',async()=>{
  for(const failure of [
    ()=>{throw Error('offline');},
    ()=>new Response('',{status:403}),
    ()=>Response.json(ref(first),{status:206}),
    ()=>Response.json({...ref(first),ref:'refs/heads/other'}),
    ()=>Response.json({...ref(first),object:{type:'tree',sha:first}}),
    ()=>Response.json(ref('main')),
    ()=>Response.json(ref('0'.repeat(40)))
  ]){
    const calls=[];
    let time=0;
    const browser=runtime(fixture(),fixture('ba'),{calls,now:()=>time,
      readRef:()=>time?Response.json(ref(second)):failure()});
    const original=await browser.load();
    await assert.rejects(browser.latest());
    await assert.rejects(browser.latest());
    assert.equal(await browser.load(),original);
    checkPublisher(original,null);
    checkDownloads(calls,[...bundled,refURL]);
    time+=60000;
    checkPublisher(await browser.latest(),second);
    checkDownloads(calls,[...bundled,refURL,...downloads(second)]);
  }
});
test('an unavailable bundle and failed resolver can recover on a later check',async()=>{
  const calls=[];
  let time=0;
  const browser=runtime(fixture(),fixture('ba'),{calls,now:()=>time,statuses:{[bundled[0]]:503},
    readRef:()=>time?Response.json(ref(second)):new Response('',{status:503})});
  await Promise.all([assert.rejects(browser.load()),assert.rejects(browser.latest())]);
  checkDownloads(calls,[bundled[0],refURL]);
  time+=60000;
  const recovered=await browser.latest();
  checkPublisher(recovered,second);
  assert.equal(await browser.load(),recovered);
  checkDownloads(calls.filter(call=>call.url.startsWith('https:')),[refURL,...downloads(second)]);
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
  const browser=runtime(pack(old),incoming,{now:()=>time});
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
