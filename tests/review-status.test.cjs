'use strict';
// Offline browser integration using the synthetic walkthrough as ledger input.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {steps} = require('../dist/walkthrough.json');
const files = name => readFileSync(join(__dirname,'../dist',name),'utf8');
const {register} = require('./credit-fixtures.cjs');
const empty = {ledger:{claims:[],verified:[]},events:[],credit:register()};
const ids = new Set([steps[0].event.problem]);

function element(tag) {
  return {tag, children:[], append(...children){this.children.push(...children);}};
}
function load(fetch) {
  const window = {};
  const ctx = {window,URL,TextDecoder,TextEncoder,fetch,AbortSignal,document:{createElement:element}};
  runInNewContext(files('continuity.js'),ctx);
  runInNewContext(files('review-status.js'),{...ctx,FmrContinuity:window.FmrContinuity});
  return window.FmrReviewStatus.show;
}
function notice() {
  const node = {...element('p'),isConnected:true, textContent:'waiting', caution:false};
  node.querySelector = selector => selector === '[role=status]' ? node : null;
  node.classList = {toggle:(_,value)=>node.caution=value,add:()=>node.caution=true};
  return node;
}

test('receipt notices use a fixed public endpoint, no account and no referrer', async()=>{
  const calls = [], show = load(async(...args)=>{calls.push(args);return new Response('');});
  await show(null,empty,ids);
  assert.equal(calls.length,0);
  const a = notice(), b = notice();
  const task = show(a,empty,ids);
  a.isConnected = false;
  await Promise.all([task, show(b,empty,ids)]);
  assert.equal(calls.length,1);
  const [[url,options]] = calls;
  assert.equal(url,'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/main/ledger/events.jsonl');
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.equal(options.redirect,'error');
  assert.equal(a.textContent,'waiting');
  assert.match(b.textContent,/zero receipts/);
  assert.equal(b.caution,false);
});

test('a pending challenge warns readers without modifying published decisions',async()=>{
  const actors = [...new Set(steps.map(s=>s.event.actor))];
  const events = steps.slice(0,4).map(({event},i)=>({...event,
    at:'2020-01-01T00:00:0'+i+'Z',actor_id:actors.indexOf(event.actor)+1,
    url:'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/'+event.id.slice(4)+'#issuecomment-10'+i}));
  const lines = events.map(e=>JSON.stringify(e,Object.keys(e).sort())+'\n').join('');
  const show = load(async()=>new Response(lines));
  const snapshot = {...empty,ledger:{claims:[{events:events.slice(0,3)}],verified:[...ids]}};
  const before = JSON.stringify(snapshot), node = notice();
  await show(node,snapshot,ids);
  assert.match(node.textContent,/1 receipt is missing from this snapshot.*includes a challenge/);
  assert.equal(node.caution,true);
  assert.equal(JSON.stringify(snapshot),before);
  const selected = notice(), other = notice(), problem = events[0].problem;
  const all = new Set([problem,'another','other']);
  await show(selected,snapshot,all,problem);
  assert.match(selected.textContent,/For this problem, 1 receipt is missing.*includes a challenge/);
  assert.equal(selected.caution,true);
  const [anchor, count, challenge] = selected.children[0].children[0].children;
  assert.equal(anchor.tag,'a');
  assert.equal(anchor.textContent,events[0].id);
  assert.equal(anchor.href,events[0].url.split('#')[0]);
  assert.equal(anchor.rel,'noreferrer');
  assert.match(count,/1 missing receipt/);
  assert.match(challenge,/1 challenge/);
  await show(other,snapshot,all,'another');
  assert.equal(other.caution,false);
  assert.match(other.textContent,/contains receipts for this problem/);
  assert.equal(other.children.length,0);
  assert.equal(node.children.length,0);
  // The same cached ledger must be checked against each displayed research history.
  const request = {problem:'another',kind:'request',role:'editor',summary:'Check the reference for this lemma',
    evidence:'',actor:events[3].actor,actor_id:91,parent:'',at:'2020-01-01T00:00:00Z',
    url:'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/1'};
  for (const scope of [undefined,problem,'another']) {
    const failed = notice();
    await show(failed,{...snapshot,events:[request]},all,scope);
    assert.equal(failed.caution,true);
    assert.match(failed.textContent,/Could not compare/);
    assert.equal(failed.children.length,0);
    const conflict = notice();
    await show(conflict,{...snapshot,credit:register(11,103)},all,scope);
    assert.equal(conflict.caution,true);
    assert.match(conflict.textContent,/Could not compare/);
    assert.equal(conflict.children.length,0);
  }
  const newer = notice();
  await show(newer,{...empty,ledger:{claims:[{events}],verified:[]}},ids);
  assert.match(newer.textContent,/matches this review snapshot/);
});

test('network, partial, oversized and malformed input never imply agreement',async()=>{
  for (const get of [()=>Promise.reject(Error('offline')),()=>new Response('',{status:206}),
      ()=>new Response(new Uint8Array([255])),()=>new Response(new Uint8Array(4194305)),
      ()=>new Response('{"id":"bad"}\n'),()=>new Response('',{status:404})]) {
    const node = notice();
    await load(get)(node,empty,ids);
    assert.equal(node.caution,true);
    assert.match(node.textContent,/Could not compare/);
  }
});
