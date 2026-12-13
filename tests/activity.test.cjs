'use strict';
// All issues are synthetic. Run startup and validation with in-memory downloads.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {register,reviews} = require('./credit-fixtures.cjs');
const read = name => readFileSync(join(__dirname,'../dist',name),'utf8');
const app = read('app.js');
const base = 'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/';
const request = {problem:'fixture',kind:'request',role:'editor',actor:'Book-Worm',actor_id:10,
  summary:'Check the Évariste manuscript <script> & "notes"',at:'2020-01-01T00:00:00Z',
  evidence:'https://example.org/?a=1&b=2',url:base+'51',parent:''};
const offer = {...request,kind:'offer',actor:'Reader',actor_id:11,url:base+'52',parent:request.url,
  summary:'I can compare the marginalia with the original',evidence:''};
const close = {...request,kind:'close',actor:'BOOK-WORM',url:base+'53',parent:request.url,
  summary:'The transcription is now complete',evidence:''};

async function editions(before, after, fresh=false, {
  ledger=reviews(), remoteLedger=ledger, credit=register(), remoteCredit=credit
}={}) {
  const snapshots = [];
  const element = {addEventListener(){},setAttribute(){}};
  const document = {documentElement:{dataset:{}},querySelector:()=>element,querySelectorAll:()=>[],addEventListener(){}};
  const window = {};
  runInNewContext(read('continuity.js'),{window,URL,TextEncoder});
  runInNewContext(read('credits.js'),{window,URL,fetch:async()=>({ok:true,json:async()=>credit})});
  const context = {
    document,window,location:{hash:'#index'},addEventListener(){},drawKnot(){},matchMedia:()=>({matches:false}),
    FmrCredit:window.FmrCredit,FmrContinuity:window.FmrContinuity,
    checkHistory:require('../dist/freshness.js'),
    async load(path) {
      const remote = path.startsWith('https:');
      switch(path.split('/').pop()){
        case 'manifest.json': return {schema:2,synced:remote?2:1,sha256:remote&&fresh?'b':'a'};
        case 'research.json': return {schema:1,events:remote?after:before};
        case 'reviews.json': return remoteLedger;
        case 'credit.json': return remoteCredit;
        default: return {};
      }
    },
    async catalog(base,manifest) {
      return {manifest,ledger:base?remoteLedger:ledger,data:{columns:['id','title','fields','source','authors'],rows:[
        ['fixture',base?'Revised edition':'First edition',['Algebra'],'Source',['Ada']],
        ['other','Other record',['Geometry'],'Source',[]]
      ]}};
    },
    capture(lookup,search,events,card,person,ledger,credit) {
      const index = new Map(lookup);
      const hits = value => [...index.keys()].filter(id=>search.query(value).matches(index.get(id)));
      person('book-worm');
      snapshots.push({hits,cards:Array.from(events,card),profile:element.innerHTML,ledger,credit});
    }
  };
  await runInNewContext(app.slice(0,app.indexOf('start().catch')) + `
    get=load; readCatalog=catalog;
    route=()=>capture(lookup,search,events,eventCard,person,ledger,credit);
    start().then(()=>route());
  `,context);
  return snapshots;
}

test('a missing or conflicting credit register cannot replace the last complete edition',async () => {
  const credit=register(11,12), ledger=reviews(12);
  await assert.rejects(editions([],[],false,{credit,ledger}),/duplicate receipt/);
  await assert.rejects(editions([],[],false,{credit:null}),/invalid credit register/);
  for (const fresh of [false,true]) {
    for (const inputs of [
      {credit,remoteLedger:ledger}, {ledger,remoteCredit:credit},
      {credit,remoteCredit:register(),remoteLedger:ledger}, {remoteCredit:null}
    ]) {
      const pages=await editions([request],[request,offer],fresh,inputs);
      const first=pages[0], last=pages.at(-1);
      assert.equal(last.credit,first.credit);
      assert.equal(last.ledger,first.ledger);
      assert.deepEqual(last.hits('first manuscript'),['fixture']);
      assert.deepEqual(last.hits('marginalia'),[]);
    }
    const valid=await editions([],[],fresh,{credit,remoteLedger:reviews(13)});
    assert.equal(valid.at(-1).ledger.claims.length,1);
  }
  // Credit-only updates must recheck pending receipts even on an unchanged catalog.
  const pages=await editions([],[],false,{remoteCredit:credit});
  assert.equal(pages[1].credit,credit);
  assert.equal(pages.length,3);
});

test('summaries and logins combine with catalog fields on load and refresh',async () => {
  for(const fresh of [false,true]){
    const [local,remote] = await editions([request],[request,offer,close],fresh);
    assert.deepEqual(local.hits('algebra @BOOK-worm evariste'),['fixture']);
    assert.deepEqual(local.hits('marginalia'),[]);
    assert.deepEqual(remote.hits('Ada manuscript @reader marginalia transcription'),['fixture']);
    assert.deepEqual(remote.hits('geometry manuscript'),[]);
    assert.deepEqual(remote.hits('edition'),['fixture']);
    assert.deepEqual(remote.hits('revised'),fresh?['fixture']:[]);
    assert.deepEqual(remote.hits('example.org'),[]);
  }
});

test('requests retain escaped history, parent links and the author’s closure receipt',async () => {
  const [local,remote] = await editions([request],[request,offer,close]);
  assert.match(local.cards[0],/Open request/);
  assert.equal(remote.cards.length,3);
  const [original,reply,closure] = remote.cards;
  assert.match(original,/Request closed by author/);
  assert.match(original,/href="[^"]+\/issues\/53"[^>]*>Closure issue #53</);
  assert.match(original,/href="#person\/Book-Worm"[^>]*>@Book-Worm</);
  assert.match(original,/Évariste manuscript &lt;script&gt; &amp; &quot;notes&quot;/);
  assert.doesNotMatch(original,/<script>/);
  assert.ok(original.includes('href="https://example.org/?a=1&amp;b=2"'));
  for(const card of [reply,closure])assert.match(card,/href="[^"]+\/issues\/51"[^>]*>Earlier issue #51</);
  assert.ok(remote.profile.includes(original));
  assert.ok(remote.profile.includes(closure));
  assert.ok(!remote.profile.includes(reply));
});

test('a rejected author or problem change cannot close a request or affect search',async () => {
  for(const invalid of [{...close,actor:'Reader',actor_id:11},{...close,problem:'other'}]){
    const pages = await editions([request],[request,invalid],true);
    const last = pages.at(-1);
    assert.match(last.cards[0],/Open request/);
    assert.deepEqual(last.hits('transcription'),[]);
    assert.deepEqual(last.hits('first manuscript'),['fixture']);
  }
});
