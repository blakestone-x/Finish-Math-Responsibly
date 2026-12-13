'use strict';
// Offline browser integration using the synthetic walkthrough as ledger input.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {steps} = require('../dist/walkthrough.json');
const files = name => readFileSync(join(__dirname,'../dist',name),'utf8');
const empty = {claims:[],verified:[]};
const ids = new Set([steps[0].event.problem]);

function load(fetch) {
  const window = {};
  const ctx = {window,URL,TextDecoder,TextEncoder,fetch,AbortSignal};
  runInNewContext(files('continuity.js'),ctx);
  runInNewContext(files('review-status.js'),{...ctx,FmrContinuity:window.FmrContinuity});
  return window.FmrReviewStatus.show;
}
function notice() {
  const node = {isConnected:true, textContent:'waiting', caution:false};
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
  const snapshot = {claims:[{events:events.slice(0,3)}],verified:[...ids]};
  const before = JSON.stringify(snapshot), node = notice();
  await show(node,snapshot,ids);
  assert.match(node.textContent,/1 receipt is missing from this snapshot.*includes a challenge/);
  assert.equal(node.caution,true);
  assert.equal(JSON.stringify(snapshot),before);
  const newer = notice();
  await show(newer,{claims:[{events}],verified:[]},ids);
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
