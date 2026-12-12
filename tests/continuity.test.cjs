'use strict';
// Add mock account metadata only in memory. These receipts are never published.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createHash} = require('node:crypto');
const {runInNewContext} = require('node:vm');
const {steps} = require('../dist/walkthrough.json');
const window = {};
runInNewContext(readFileSync(join(__dirname,'../dist/continuity.js'),'utf8'), {window,URL,TextEncoder});
const {check} = window.FmrContinuity;
const problem = steps[0].event.problem;
const ids = new Set([problem]);
const base = 'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/';
const actors = [...new Set(steps.map(s => s.event.actor))];
const hash = payload => createHash('sha256').update(JSON.stringify(payload,Object.keys(payload).sort())).digest('hex');
function snapshot(n, changes = {}) {
  const initial = {...steps[0].event, ...changes};
  const submission = hash(initial);
  const issue = initial.id.slice(4);
  const events = steps.slice(0,n).map(({event},i) => ({
    ...(i === 0 ? initial : {...event,id:initial.id,submission}),
    actor_id:actors.indexOf(event.actor)+1,at:'2020-01-01T00:00:0'+i+'Z',
    url:base+issue+'#issuecomment-'+issue+i
  }));
  const {round,status,approvals,novelty,verified} = steps[n-1];
  const claim = {...initial,author:initial.actor,submitted:events[0].at,updated:events.at(-1).at,
    submission,round,status,approvals:{...approvals},novelty,events};
  return {ledger:{claims:[claim],verified:verified?[problem]:[]},events:[]};
}
const empty = () => ({ledger:{claims:[],verified:[]},events:[]});
function reject(change, n = 3, previous = null) {
  const next = snapshot(n);
  change(next.ledger.claims[0], next);
  assert.throws(() => check(previous,next,ids));
}

test('replays all synthetic walkthrough snapshots without mutating inputs', () => {
  let prior = empty();
  assert.equal(check(null,prior,ids),true);
  for (let i=1; i<=steps.length; i++) {
    const next = snapshot(i);
    const saved = structuredClone(next);
    assert.equal(check(prior,next,ids),true);
    assert.deepEqual(next,saved);
    prior = next;
  }
  assert.equal(check(null,snapshot(1,{title:'∀ x ∈ ℕ · 𝕂'.repeat(120)}),ids),true);
});
test('rejects rewritten, missing and reordered histories even when internally valid', () => {
  assert.throws(()=>check(snapshot(3),snapshot(2),ids));
  assert.throws(()=>check(snapshot(1),empty(),ids));
  assert.throws(()=>check(snapshot(1),snapshot(3,{credits:'Changed credit'}),ids));
  reject(c=>{c.events[1].notes='Altered';},3,snapshot(2));
  reject(c=>{c.events.reverse();});
  assert.throws(()=>check(null,snapshot(1),new Set()));
});
test('never trusts approval summaries, proof bindings or reported identity', () => {
  for (const mutate of [
    c=>{c.events[2].round=2;}, c=>{c.events[1].statement_sha256='a'.repeat(64);},
    c=>{c.events[1].artifact_sha256='a'.repeat(64);}, c=>{c.events[1].human=false;},
    c=>{c.events[1].independent=false;}, c=>{c.events[1].novelty='known';},
    c=>{c.events[1].actor_id=1;}, c=>{delete c.events[2].actor_id;},
    c=>{c.events[2].actor=c.author;}, c=>{c.events[2].actor_id=0;},
    c=>{c.events[2].actor=c.events[1].actor;c.events[2].actor_id=c.events[1].actor_id;},
    c=>{c.events[2].url=c.events[1].url;}, c=>{c.events[2].at=c.events[0].at;},
    c=>{c.events[1].url=base+'20#issuecomment-5';}, c=>{c.events[2].method='none';},
    c=>{c.events[1].evidence='javascript:alert(0)';}, c=>{c.approvals={};},
    c=>{c.events[0].credits=c.credits='Invalid digest';},
    c=>{c.submission=c.events[1].submission=c.events[2].submission='a'.repeat(64);},
    (_,s)=>{s.ledger.verified=[];}, (_,s)=>{s.ledger.verified.push(problem);}
  ]) reject(mutate);
  reject((c,s)=>{c.status='verified';s.ledger.verified=[problem];},1);
  reject(c=>{c.events[4].actor=c.events[1].actor;c.events[4].actor_id=2;},5);
  assert.throws(()=>check(null,snapshot(3,{conflicts:[actors[1]]}),ids));
});
test('opposite conclusions suspend verification until resolved', () => {
  const prior = snapshot(3), next = snapshot(3);
  next.ledger.claims.push(snapshot(3,{kind:'disproof',id:'FMR-101'}).ledger.claims[0]);
  assert.throws(()=>check(prior,next,ids));
  for (const claim of next.ledger.claims) claim.status='contested';
  next.ledger.verified=[];
  assert.equal(check(prior,next,ids),true);
  const fixed=snapshot(3);
  fixed.ledger.claims.push(snapshot(4,{kind:'disproof',id:'FMR-101'}).ledger.claims[0]);
  assert.equal(check(next,fixed,ids),true);
});
test('research links require accountable receipts and append-only updates', () => {
  const request = {problem,kind:'request',role:'editor',summary:'Check the library reference for this lemma',
    evidence:'',actor:'Writer',actor_id:10,url:base+'1',parent:'',at:'2020-01-01T00:00:00Z'};
  const offer = {...request,kind:'offer',summary:'I can check the text against the first edition',
    actor:'Helper',actor_id:11,parent:request.url,url:base+'2'};
  const close = {...request,kind:'close',summary:'The reference has now been checked and corrected',
    parent:request.url,url:base+'3'};
  const prior = {...empty(),events:[request]};
  const next = {...empty(),events:[request,offer,close]};
  assert.equal(check(prior,next,ids),true);
  assert.throws(()=>check(next,prior,ids));
  for(const events of [[request,close,offer],[request,offer,offer],[request,{...offer,kind:'close'}],
    [{...request,summary:'An overwritten older request'}],[request,{...offer,parent:''}],
    [request,{...offer,evidence:'http://example.org'}],[request,{...offer,actor_id:10}]])
    assert.throws(()=>check(prior,{...empty(),events},ids));
});
test('terminal actions require the correct actor and number of approvals', () => {
  function finish(n, type, actor) {
    const result = snapshot(n), c = result.ledger.claims[0];
    const e = {...snapshot(4).ledger.claims[0].events[3], type, actor, actor_id:actors.indexOf(actor)+1};
    c.events.push(e);
    c.updated = e.at;
    c.status = type === 'withdraw' ? 'withdrawn' : 'retracted';
    result.ledger.verified=[];
    return result;
  }
  assert.equal(check(snapshot(2),finish(2,'withdraw',actors[0]),ids),true);
  assert.equal(check(snapshot(3),finish(3,'retract',actors[1]),ids),true);
  assert.throws(()=>check(null,finish(3,'retract',actors[3]),ids));
  assert.throws(()=>check(null,finish(3,'withdraw',actors[0]),ids));
  assert.throws(()=>check(null,finish(2,'withdraw',actors[1]),ids));
  assert.throws(()=>check(null,finish(1,'retract',actors[0]),ids));
});
