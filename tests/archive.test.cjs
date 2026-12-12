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
    if(f.removed) assert.notEqual(f.rev,manifest.revision);
  }
  for(const [id,cards] of d.related)assert.ok(cards.every(c=>c.related.includes(id)));
  assert.equal(data.norm('Erdős #616'),'erdos 616');
});
test('path traversal, control characters and accidental external paths are rejected',()=>{
  for(const id of ['../x','/root','//example.com','\n','path\\fake','A/./B'])assert.equal(data.validPath(id),false);
  assert.equal(data.pathURL('A/π #1.md'),'A/%CF%80%20%231.md');
});

function fixture(sha1='a',prior=[],title='entry') {
  const revision=sha1.repeat(40);
  const commits=[[revision,100,title],...prior];
  const body=gzipSync(JSON.stringify({schema:1,source:'blakestone-x/math',revision,commits,
    files:[['proof.md','f'.repeat(64),99,[0],title]],
    cards:[{folder:'',title,summary:'',entry:'proof.md',related:[],signals:[]}]}));
  return {body,meta:{schema:1,source:'blakestone-x/math',revision,committed:100,
    size:body.length,sha256:sha(body),counts:{commits:commits.length,active:1,archived:0,folders:0}},commits};
}
function runtime(local,incoming,requests=[],clock=Date){
  const window={};
  runInNewContext(readFileSync(require.resolve('../dist/math-data.js'),'utf8'),
    {window,Response,AbortSignal,crypto:webcrypto,Blob,DecompressionStream,Date:clock,
      fetch:async url=>{
        requests.push(url);
        const v=url.startsWith('https://')?incoming:local;
        return new Response(url.split('?')[0].endsWith('.gz')?v.body:JSON.stringify(v.meta));
      }});
  return window.FmrArchive;
}
test('a new source commit updates the site without redeployment even with the same timestamp', async()=>{
  const old=fixture(),incoming=fixture('b',old.commits,'updated');
  const browser=runtime(old,incoming);
  assert.equal((await browser.load()).meta.revision,old.meta.revision);
  assert.equal((await browser.latest()).cards[0].title,'updated');
});
test('refresh bypasses stale pairs, shares checks and rejects rollback after adopting a newer edition',async()=>{
  const old=fixture(),incoming=fixture('b',old.commits,'updated'),log=[];
  let time=60000;
  const browser=runtime(old,incoming,log,{now:()=>time});
  await Promise.all([browser.latest(),browser.latest()]);
  assert.deepEqual(log.slice(0,2),['math-feed.json','math-feed.json.gz']);
  assert.equal(log.length,4);
  assert.ok(log[2].endsWith('math-feed.json?minute=1'));
  assert.ok(log[3].endsWith('math-feed.json.gz?sha256='+incoming.meta.sha256));
  const next=fixture('c',incoming.commits,'next edition');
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
  const old=fixture(),current=fixture('b',old.commits),broken=fixture('c',current.commits);
  broken.body[12]^=1;
  for(const next of [old,fixture('d',[['e'.repeat(40),1,'unrelated']]),broken]){
    const browser=runtime(current,next);
    await assert.rejects(browser.latest());
    assert.equal((await browser.load()).meta.revision,current.meta.revision);
  }
});
