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

// The record and its correction are separate, append-only downloads.
function correction() {
  const {events:[original],byProblem,byContributor} = register(11,12);
  const credit = {schema:1,events:[original],records:{root:{status:'documented',current:0,history:[0]}},
    byProblem,byContributor};
  const remoteCredit = structuredClone(credit);
  remoteCredit.events.push({...original,id:'revision',type:'correct',previous:'root',note:'Corrected the name',
    contributions:[{...original.contributions[0],name:'Élodie'}]});
  remoteCredit.records.root = {status:'documented',current:1,history:[0,1]};
  remoteCredit.byContributor.Élodie = ['root'];
  return {credit,remoteCredit};
}

async function editions(before, after, fresh=false, {
  ledger=reviews(), remoteLedger=ledger, credit=register(), remoteCredit=credit, invalidCatalog=false
}={}) {
  const snapshots = [], button = {};
  let file;
  const element = {addEventListener(){},setAttribute(){},querySelector(selector){
    if (selector==='#download-credits' && this.innerHTML.includes('id="download-credits"')) return button;
    return null;
  }};
  const document = {documentElement:{dataset:{}},querySelector:()=>element,querySelectorAll:()=>[],addEventListener(){}};
  const window = {};
  const context = {
    document,window,location:{hash:'#credits'},addEventListener(){},drawKnot(){},matchMedia:()=>({matches:false}),
    URL,URLSearchParams,TextEncoder,clearTimeout,
    captureFile(value,name) {file={value,name};},
    checkHistory:require('../dist/freshness.js'),
    async load(path) {
      const remote = path.startsWith('https:');
      switch(path.split('/').pop()){
        case 'manifest.json': return {schema:2,synced:remote?2:1,sha256:remote&&fresh?'b':'a'};
        case 'research.json': return {schema:1,events:remote?after:before};
        case 'reviews.json': return remoteLedger;
        case 'credit.json': return remote?remoteCredit:credit;
        default: return {};
      }
    },
    async catalog(base,manifest) {
      return {manifest,ledger:base?remoteLedger:ledger,data:{columns:['id','title','fields','source','authors'],rows:[
        ['fixture',base?'Revised edition':'First edition',['Algebra'],'Source',['Ada']],
        ['other',base?'Updated record':'Other record',base&&invalidCatalog?null:['Geometry'],'Source',[]],
        ...(base?[['added','New theorem',['Topology'],'Source',[]]]:[])
      ]}};
    },
    capture(lookup,search,events,card,person,edition) {
      const index = new Map(lookup);
      const hits = value => [...index.keys()].filter(id=>search.query(value).matches(index.get(id)));
      const directory = element.innerHTML, click = button.onclick;
      const download = () => {file=null;click();return file;};
      const profile = name => {person(name);return element.innerHTML;};
      const {FmrCredit} = window;
      snapshots.push({hits,cards:Array.from(events,card),profile:profile('book-worm'),...edition,
        snapshot:FmrCredit.snapshot,histories:FmrCredit.histories('other'),directory,download,
        writer:profile('Writer'),elodie:profile('Élodie')});
    }
  };
  runInNewContext(read('continuity.js'),context);
  runInNewContext(read('credits.js'),context);
  Object.assign(context,window);
  await runInNewContext(app.slice(0,app.indexOf('start().catch')) + `
    get=load; readCatalog=catalog; download=captureFile;
    const render=route;
    route=()=>{render(true);capture(lookup,search,events,eventCard,person,{ledger,credit,manifest,activeBase});};
    start().then(()=>route());
  `,context);
  return snapshots;
}

test('credit corrections refresh search, history, profiles and directory with either catalog',async () => {
  for (const fresh of [false,true]) {
    const {credit,remoteCredit} = correction();
    // No research activity on 'other' can trigger a search reindex for us.
    const pages = await editions([request],[request],fresh,{credit,remoteCredit});
    assert.equal(pages.length,3); // startup, automatic refresh, subsequent navigation
    const [local,remote] = pages;
    assert.equal(local.snapshot,credit);
    assert.deepEqual(local.hits('geometry writer'),['other']);
    assert.deepEqual(local.hits('elodie'),[]);
    assert.doesNotMatch(local.elodie,/Attribution history/);
    assert.doesNotMatch(local.directory,/Élodie/);
    assert.equal(remote.credit,remoteCredit);
    assert.equal(remote.snapshot,remote.credit);
    assert.equal(remote.histories.length,1);
    assert.equal(remote.histories[0].current.id,'revision');
    assert.deepEqual(Array.from(remote.histories[0].events,e=>e.id),['root','revision']);
    assert.deepEqual(remote.hits('geometry elodie'),['other']);
    assert.deepEqual(remote.hits('writer'),[]);
    assert.deepEqual(remote.hits('revised'),fresh?['fixture']:[]);
    assert.deepEqual(remote.hits('ada manuscript'),['fixture']);
    assert.match(remote.elodie,/Attribution history/);
    assert.match(remote.elodie,/Corrected the name/);
    assert.match(remote.writer,/Earlier attribution/);
    assert.match(remote.directory,/href="#person\/Writer"/);
    assert.match(remote.directory,/href="#person\/%C3%89lodie"/);
    assert.match(remote.directory,fresh?/Updated record/:/Other record/);
    // A button still on screen during refresh must export its displayed edition.
    assert.deepEqual(local.download(),{name:'credit.json',value:credit});
    assert.deepEqual(remote.download(),{name:'credit.json',value:remoteCredit});
  }
});

test('a credit for a newly added problem requires the matching catalog',async () => {
  const {credit:remoteCredit} = correction();
  remoteCredit.events[0].problem = 'added';
  remoteCredit.byProblem = {added:['root']};
  const unchanged = await editions([],[],false,{remoteCredit});
  assert.equal(unchanged.at(-1).snapshot,unchanged[0].snapshot);
  assert.doesNotMatch(unchanged.at(-1).directory,/Writer/);
  const [,updated] = await editions([],[],true,{remoteCredit});
  assert.equal(updated.snapshot,remoteCredit);
  assert.deepEqual(updated.hits('topology writer'),['added']);
  assert.match(updated.writer,/href="#p\/added">New theorem/);
});

test('credit disputes and withdrawals remove search hits but preserve the contributor history',async () => {
  const {credit} = correction();
  const note = {...request,problem:'other'};
  const withdrawn = register(11,12);
  const disputed = {...withdrawn,events:withdrawn.events.slice(0,2),
    records:{root:{status:'disputed',current:0,history:[0,1]}}};
  for (const remoteCredit of [disputed,withdrawn]) {
    const [local,remote] = await editions([note],[note],false,{credit,remoteCredit});
    assert.deepEqual(local.hits('writer'),['other']);
    assert.deepEqual(remote.hits('writer'),[]);
    assert.deepEqual(remote.hits('geometry @book-worm manuscript'),['other']);
    const label = remoteCredit === disputed ? /Credit disputed/ : /Credit withdrawn/;
    assert.match(remote.writer,label);
    assert.match(remote.directory,label);
    assert.match(remote.writer,/Fixture contribution/);
  }
});

async function assertRejectedRefresh(fresh,options) {
  const pages = await editions([request],[request,offer],fresh,{...options,remoteLedger:reviews(13)});
  assert.equal(pages.length,2); // no intermediate rendering of an invalid edition
  const [first,last] = pages;
  assert.equal(last.snapshot,options.credit);
  assert.equal(last.credit,options.credit);
  assert.equal(last.ledger,first.ledger);
  assert.equal(last.manifest,first.manifest);
  assert.equal(last.activeBase,first.activeBase);
  assert.deepEqual(last.cards,first.cards);
  assert.equal(last.directory,first.directory);
  assert.deepEqual(last.download(),{name:'credit.json',value:options.credit});
  assert.equal(last.elodie,first.elodie);
  assert.equal(last.histories[0].current.id,'root');
  assert.deepEqual(last.hits('geometry writer'),['other']);
  assert.deepEqual(last.hits('elodie'),[]);
  assert.deepEqual(last.hits('first manuscript'),['fixture']);
  assert.deepEqual(last.hits('marginalia'),[]);
}

test('a malformed new catalog cannot activate otherwise valid credit, reviews or research',async () => {
  await assertRejectedRefresh(true,{...correction(),invalidCatalog:true});
});

test('invalid credit indexes or a divergent credit history reject the entire refresh',async () => {
  const {credit,remoteCredit:next} = correction();
  for (const fresh of [false,true]) {
    for (const remoteCredit of [
      {...next,records:{root:{...next.records.root,current:0}}},
      {...next,byProblem:{fixture:['root']}},
      {...next,byContributor:{Élodie:['root']}},
      {...next,events:[{...next.events[0],note:'Rewritten original'},next.events[1]]},
      register()
    ]) {
      await assertRejectedRefresh(fresh,{credit,remoteCredit});
    }
  }
});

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
      assert.equal(last.snapshot,first.snapshot);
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
