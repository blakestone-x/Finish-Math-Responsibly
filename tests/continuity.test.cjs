'use strict';
// Add mock account metadata only in memory. These receipts are never published.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createHash} = require('node:crypto');
const {runInNewContext} = require('node:vm');
const {steps} = require('../dist/walkthrough.json');
const {register} = require('./credit-fixtures.cjs');
const window = {};
runInNewContext(readFileSync(join(__dirname,'../dist/continuity.js'),'utf8'), {window,URL,TextEncoder});
const {check, compareLedger} = window.FmrContinuity;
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
  return {ledger:{claims:[claim],verified:verified?[problem]:[]},events:[],credit:register()};
}
const empty = () => ({ledger:{claims:[],verified:[]},events:[],credit:register()});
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
test('review links check credentials and empty ports only in the authority, research forbids @ anywhere', () => {
  function review(url) {
    const next = snapshot(2,{statement:url,artifact:url});
    next.ledger.claims[0].events[1].evidence = url;
    return check(null,next,ids);
  }
  function research(evidence) {
    const note = {problem,kind:'attempt',role:'editor',summary:'Check the reference for this lemma',
      evidence,actor:'Writer',actor_id:10,url:base+'1',parent:'',at:'2020-01-01T00:00:00Z'};
    return check(null,{...empty(),events:[note]},ids);
  }
  for (const url of ['https://example.org#source:', 'https://example.org?q=source:', 'https://[::1]:8443#part:']) {
    assert.equal(review(url),true);
    assert.equal(research(url),true);
  }
  for (const url of ['https://example.org?q=author@example.org','https://example.org#@author','https://example.org/@author']) {
    assert.equal(review(url),true);
    assert.throws(() => research(url), /invalid evidence/);
  }
  for (const url of ['https://example.org:?q=1','https://example.org:#source','https://[::1]:?q=1',
    'https://user@example.org#source','https://@example.org?q=1','https://example.org:0#source',
    'https://example.org:65536?q=1','https://?example.org','https:///example.org']) {
    assert.throws(() => review(url));
    assert.throws(() => research(url));
  }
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

function team(n=3) {
  const next = snapshot(n, {
    participants:[actors[0], 'CoAuthor'],
    conflicts:['COAUTHOR', 'Adviser', actors[0].toUpperCase()]
  });
  next.ledger.claims[0].events[0].excluded_ids = {coauthor:51,adviser:52};
  return next;
}

test('recorder exclusions are deduplicated across both lists and stay outside the FMR v1 digest', async () => {
  globalThis.crypto ??= require('node:crypto').webcrypto;
  const receipts = require('../dist/submit.js');
  const next = team(), claim = next.ledger.claims[0];
  const event = claim.events[0], saved = structuredClone(event);
  assert.equal(check(team(1),next,ids),true);
  assert.equal(check(next,team(5),ids),true);
  const {at,actor_id,url,excluded_ids,...payload} = event;
  const encoded = await receipts.encode(payload);
  assert.equal(claim.submission,hash(payload));
  assert.equal(encoded.digest,claim.submission);
  assert.deepEqual(await receipts.readPublishedSubmission(event), {original:payload,digest:encoded.digest});
  assert.equal((await receipts.readSubmission(encoded.comment)).submission,encoded.digest);
  assert.deepEqual(event,saved);
  assert.equal(Object.hasOwn(claim,'excluded_ids'),false);
  await assert.rejects(receipts.encode({...payload,excluded_ids}), /unexpected event fields/);
  await assert.rejects(receipts.readPublishedSubmission({...event,extra:'x'}), /unexpected event fields/);
  await assert.rejects(receipts.readPublishedSubmission(claim.events[1]), /Expected a published submission/);
  const altered = team();
  altered.ledger.claims[0].events[0].excluded_ids.adviser = 53;
  assert.equal(check(null,altered,ids),true);
  assert.throws(()=>check(next,altered,ids), /history was removed or altered/);
});

test('solo and non-submit events forbid exclusion metadata even when empty', () => {
  for (const value of [null,{},undefined,{adviser:52}]) {
    for (let i=0;i<steps.length;i++) {
      reject(c=>{c.events[i].excluded_ids=value;},steps.length);
    }
  }
  const solo = snapshot(1,{conflicts:[actors[0].toUpperCase()]});
  assert.equal(check(null,solo,ids),true);
  solo.ledger.claims[0].events[0].excluded_ids = {};
  assert.throws(()=>check(null,solo,ids));
});

test('each non-author needs exactly one lowercase exclusion with a distinct safe account ID', () => {
  for (const data of [{participants:[actors[0],'Helper']},{conflicts:['Helper']}]) {
    const next = snapshot(1,data);
    assert.throws(()=>check(null,next,ids),/missing excluded IDs/);
    next.ledger.claims[0].events[0].excluded_ids = {helper:Number.MAX_SAFE_INTEGER};
    assert.equal(check(null,next,ids),true);
  }
  for (const invalid of [
    undefined,null,[],[51,52],true,51,'adviser',{}, {coauthor:51},
    {coauthor:51,adviser:52,extra:53}, {CoAuthor:51,adviser:52},
    {coauthor:51,extra:52}, {coauthor:51,fixtureauthor:52},
    {coauthor:51,adviser:51}, {coauthor:1,adviser:52},
    ...[0,-1,1.5,true,'51',null,undefined,{},[51],Infinity,NaN,Number.MAX_SAFE_INTEGER+1]
      .map(coauthor=>({coauthor,adviser:52}))
  ]) {
    const next = team(1);
    next.ledger.claims[0].events[0].excluded_ids = invalid;
    assert.throws(()=>check(null,next,ids), /excluded/);
  }
});

function otherSubmission(login, id) {
  const claim = snapshot(1, {id:'FMR-101',participants:[actors[0],login]}).ledger.claims[0];
  claim.events[0].excluded_ids = {[login.toLowerCase()]:id};
  return claim;
}

test('exclusions bind logins and account IDs consistently across submissions', () => {
  const prior = team(1), next = team(1);
  next.ledger.claims.push(otherSubmission('ADVISER',52));
  assert.equal(check(prior,next,ids),true);
  for (const [name,id] of [['Adviser',53],['SomeoneElse',52]]) {
    next.ledger.claims[1] = otherSubmission(name,id);
    assert.throws(()=>check(null,next,ids));
    assert.throws(()=>check(prior,next,ids));
  }
});

test('an excluded account may review another claim only with a consistent identity', () => {
  for (const excludedFirst of [false,true]) {
    const next = snapshot(3), {claims} = next.ledger;
    const {actor,actor_id} = claims[0].events[1];
    const index = excludedFirst ? 0 : 1;
    claims.splice(index,0,otherSubmission(actor.toUpperCase(),actor_id));
    assert.equal(check(null,next,ids),true);
    for (const [name,id] of [[actor,51],['SomeoneElse',actor_id]]) {
      claims[index] = otherSubmission(name,id);
      assert.throws(()=>check(null,next,ids));
    }
  }
});

test('approval eligibility follows both account ID and name across aliases', () => {
  for (const i of [1,2]) {
    for (const user of [51,52]) {
      const next = team();
      next.ledger.claims[0].events[i].actor_id = user;
      assert.throws(()=>check(null,next,ids), /ineligible review/);
    }
    const next = team(), claim = next.ledger.claims[0], approval = claim.events[i];
    approval.actor = 'ADVISER';
    claim.approvals[approval.type] = 'adviser';
    assert.throws(()=>check(null,next,ids), /ineligible review/);
  }
  const changed = team(3);
  changed.ledger.claims[0].excluded_ids = {coauthor:51,adviser:52};
  assert.throws(()=>check(null,changed,ids), /claim does not match/);
});

test('the original exclusion map applies to a fresh reviewer after reopening', () => {
  const prior = team(5), next = team(5), claim = next.ledger.claims[0];
  const review = {...claim.events[1], actor:'NewReviewer', actor_id:91, round:2,
    url:base+claim.id.slice(4)+'#issuecomment-91', at:'2020-01-01T00:00:05Z'};
  claim.events.push(review);
  Object.assign(claim,{status:'in_review',approvals:{statement:'newreviewer'},novelty:review.novelty,updated:review.at});
  assert.equal(check(prior,next,ids),true);
  review.actor_id=51;
  assert.throws(()=>check(prior,next,ids), /ineligible review/);
});

// Mirror tools/review.py's compact, sorted JSONL for these synthetic events.
function jsonl(events) {
  return events.map(e => {
    const keys = [...Object.keys(e), ...Object.keys(e.excluded_ids ?? {})].sort();
    return JSON.stringify(e, keys) + '\n';
  }).join('');
}

test('credit decisions and all published or pending review receipts share one comment ID space', () => {
  const catalog = new Set([problem,'other','unrelated']);
  const current = snapshot(5), receipts = current.ledger.claims[0].events, raw = jsonl(receipts);
  for (const receipt of receipts) {
    const id = receipt.url.split('#issuecomment-')[1];
    const credit = register(11,12,id);
    credit.events[2].approvals[2].url = credit.events[2].approvals[2].url.toUpperCase();
    const saved = structuredClone(credit);
    assert.throws(() => check(null,{...current,credit},catalog), /duplicate receipt/);
    assert.throws(() => check(current,{...current,credit},catalog), /duplicate receipt/);
    assert.throws(() => check({...empty(),credit},{...current,credit},catalog), /duplicate receipt/);
    for (const published of [empty(),current]) for (const scope of [undefined,problem,'unrelated']) {
      assert.throws(() => compareLedger({...published,credit},raw,catalog,scope), /duplicate receipt/);
    }
    assert.deepEqual(credit,saved);
  }
  // Evidence may cite a receipt. A distinct comment on the same issue is also fine.
  const credit = register(11,12);
  credit.events[0].evidence = receipts[0].url;
  for (const vote of credit.events[2].approvals) vote.url = vote.url.replace('/7#','/'+receipts[0].id.slice(4)+'#');
  assert.equal(check(null,{...current,credit},catalog),true);
  assert.deepEqual({...compareLedger({...empty(),credit},raw,catalog)}, {published:0,pending:5,challenges:1});
});

test('require complete credit inputs and reject invalid or rewritten decision URLs', () => {
  const ids = new Set([problem,'other']);
  const prior = {...empty(),credit:register(11,12)};
  const badLink = register(11,12);
  badLink.events[2].approvals[0].url += '?query';
  const split = register(11,12);
  split.events[2].approvals[0].url = base+'8#issuecomment-11';
  for (const credit of [null,undefined,{}, {...register(),events:null},register(11,11),badLink,split]) {
    assert.throws(()=>check(null,{...empty(),credit},ids), /credit/);
    assert.throws(()=>compareLedger({...empty(),credit},'',ids), /credit/);
  }
  for (const credit of [register(),register(11,13)])
    assert.throws(()=>check(prior,{...empty(),credit},ids), /history was removed or altered/);
});

test('ledger comparison counts unpublished challenges without exposing or changing decisions', () => {
  const all = snapshot(5).ledger.claims[0].events;
  for (const [n, total, challenges] of [[0,0,0],[0,3,0],[3,3,0],[3,4,1],[3,5,1],[4,5,0]]) {
    const published = n ? snapshot(n) : empty(), {ledger} = published;
    const saved = structuredClone(ledger);
    const raw = jsonl(all.slice(0,total));
    const expected = {published:n, pending:total-n, challenges};
    assert.deepEqual({...compareLedger(published,raw,ids)}, expected);
    const affected = total > n ? [{id:all[0].id,pending:total-n,challenges}] : [];
    assert.deepEqual(structuredClone(compareLedger(published,raw,ids,problem)), {...expected,affected});
    assert.deepEqual(ledger, saved);
    assert.deepEqual(ids, new Set([problem]));
  }
});

test('problem counts follow submissions across interleaved receipts and list only pending claims in submission order', () => {
  const other = problem + '-other', unused = 'unused';
  const catalog = new Set([problem,other,unused]);
  const claim = (n,id,owner=problem) => snapshot(n,{id,problem:owner}).ledger.claims[0];
  const published = snapshot(3);
  published.ledger.claims.push(claim(1,'FMR-101',other), claim(1,'FMR-102'), claim(4,'FMR-103'));
  assert.equal(check(null,published,catalog),true);
  const saved = structuredClone(published);
  const a = snapshot(5).ledger.claims[0].events;
  const b = claim(4,'FMR-101',other).events, c = claim(3,'FMR-102').events;
  const unchanged = claim(4,'FMR-103').events, added = claim(1,'FMR-104').events[0];
  const prefix = [a[0],b[0],c[0],...unchanged,a[1],a[2]];
  const raw = jsonl([...prefix,added,c[1],b[1],c[2],a[3],b[2],a[4],b[3]]);
  const compare = id => structuredClone(compareLedger(published,raw,catalog,id));
  assert.deepEqual({...compareLedger(published,raw,catalog)}, {published:9,pending:8,challenges:2});
  assert.deepEqual(compare(problem), {published:8,pending:5,challenges:1,affected:[
    {id:a[0].id,pending:2,challenges:1},
    {id:'FMR-102',pending:2,challenges:0},
    {id:'FMR-104',pending:1,challenges:0}
  ]});
  assert.deepEqual(compare(other), {published:1,pending:3,challenges:1,affected:[
    {id:'FMR-101',pending:3,challenges:1}
  ]});
  assert.deepEqual(compare(unused), {published:0,pending:0,challenges:0,affected:[]});
  assert.deepEqual(structuredClone(compareLedger(published,jsonl(prefix),catalog,problem)),
    {published:8,pending:0,challenges:0,affected:[]});
  assert.deepEqual(published,saved);
});

test('scoping requires an exact known problem and cannot hide unrelated prefix or replay errors', () => {
  const other = 'other', catalog = new Set([problem,other]);
  const published = snapshot(1), {ledger} = published;
  const [submit,review] = snapshot(2,{id:'FMR-101',problem:other}).ledger.claims[0].events;
  const events = ledger.claims[0].events;
  const compare = (tail,id=problem) => compareLedger(published,jsonl([...events,...tail]),catalog,id);
  for (const id of [null,false,0,{},'',problem.toUpperCase(),problem+' '])
    assert.throws(() => compare([submit],id), /unknown problem/);
  assert.throws(() => compare([submit,{...review,round:2}]), /wrong submission/);
  assert.throws(() => compare([submit,{...review,actor_id:events[0].actor_id}]), /inconsistent account/);
  assert.throws(() => compareLedger(published,jsonl(events)+'{\n',catalog,other), /malformed ledger/);
  assert.throws(() => compareLedger(published,jsonl([{...events[0],title:'Changed'}]),catalog,other), /prefix/);
});

test('the prefix preserves submission order and per-claim histories across interleaved events', () => {
  const published = snapshot(3);
  published.ledger.claims.push(snapshot(2,{id:'FMR-101'}).ledger.claims[0]);
  assert.equal(check(null, published, ids), true);
  const a = snapshot(4).ledger.claims[0].events;
  const b = snapshot(4,{id:'FMR-101'}).ledger.claims[0].events;
  const compare = events => compareLedger(published, jsonl(events), ids);
  assert.deepEqual({...compare([a[0],b[0],b[1],a[1],a[2],b[2],a[3],b[3]])},
    {published:5,pending:3,challenges:2});
  for (const changed of [
    [b[0],a[0],b[1],a[1],a[2]], // swapped submissions
    [a[0],b[0],b[1],a[2],a[1]], // swapped reviews
    [a[0],b[0],a[1],a[2],a[3],b[1]], // omitted challenge inside the prefix
    [a[0],b[0],b[1],a[1]], // shorter history
    [a[0],b[0],b[1],a[1],{...a[2],notes:'Rewritten review'}]
  ]) assert.throws(() => compare(changed));
});

test('the entire unpublished tail must replay consistently with published receipts', () => {
  const published = snapshot(3), {ledger} = published, saved = structuredClone(ledger);
  const events = ledger.claims[0].events;
  const challenge = snapshot(4).ledger.claims[0].events[3];
  for (const tail of [
    {...challenge,round:2}, {...challenge,submission:'a'.repeat(64)},
    {...challenge,actor_id:events[0].actor_id}, {...challenge,url:events[0].url},
    {...challenge,type:'reopen'}, events[0], snapshot(1,{id:'FMR-101',problem:'unknown'}).ledger.claims[0].events[0],
    otherSubmission('SomeoneElse',events[1].actor_id).events[0]
  ]) assert.throws(() => compareLedger(published, jsonl([...events,tail]), ids));
  assert.deepEqual(ledger, saved);
});

test('pending actors and exclusions must agree with research before scoping by problem', () => {
  const {ledger,credit} = empty(), catalog = new Set([problem,'research','unrelated']);
  const receipts = team(4).ledger.claims[0].events, raw = jsonl(receipts);
  const request = {problem:'research',kind:'request',role:'editor',summary:'Check the reference for this lemma',
    evidence:'',actor:'Writer',actor_id:99,url:base+'1',parent:'',at:'2020-01-01T00:00:00Z'};
  const accounts = [...receipts.map(e => [e.actor,e.actor_id]),...Object.entries(receipts[0].excluded_ids)];
  for (const [name,id] of accounts) {
    const offer = {...request,kind:'offer',summary:'I can check the text against the original source',
      actor:name.toUpperCase(),actor_id:id,parent:request.url,url:base+'2'};
    const events = [request,offer], saved = structuredClone(events);
    assert.equal(check(null,{ledger,credit,events},catalog),true);
    assert.deepEqual({...compareLedger({ledger,credit,events},raw,catalog)}, {published:0,pending:4,challenges:1});
    assert.deepEqual(events,saved);
    for (const conflict of [{...offer,actor_id:88},{...offer,actor:'AnotherLogin'}]) {
      const notes = [request,conflict];
      assert.equal(check(null,{ledger,credit,events:notes},catalog),true);
      for (const scope of [undefined,problem,'unrelated'])
        assert.throws(() => compareLedger({ledger,credit,events:notes},raw,catalog,scope), /inconsistent account/);
    }
  }
  assert.throws(() => compareLedger({ledger,credit,events:[{...request,summary:''}]},raw,catalog,'unrelated'), /invalid summary/);
});

test('a new submission may use Unicode and lexically sorted numeric login names', () => {
  const claim = snapshot(1,{id:'FMR-101',title:'∀ x ∈ ℕ · 𝕂',conflicts:['2','10']}).ledger.claims[0];
  claim.events[0].excluded_ids = {'2':52,'10':51};
  const published = snapshot(1), {ledger} = published;
  const raw = jsonl([...ledger.claims[0].events,...claim.events]);
  assert.match(raw, /"excluded_ids":\{"10":51,"2":52\}/);
  assert.deepEqual({...compareLedger(published,raw,ids)}, {published:1,pending:1,challenges:0});
});

test('raw JSONL must be bounded, newline-terminated and canonical even inside exclusion maps', () => {
  const published = empty();
  const raw = jsonl(team(1).ledger.claims[0].events);
  assert.deepEqual({...compareLedger(published,raw,ids)}, {published:0,pending:1,challenges:0});
  for (const bad of [
    null, 'null\n', '[]\n', '{\n', raw.trimEnd(), raw+'\n', ' '+raw,
    raw.replace('"round":1','"round":1.0'),
    raw.replace('"round":1','"round":2,"round":1'),
    raw.replace('"adviser":52','"adviser":61,"adviser":52')
  ]) assert.throws(() => compareLedger(published,bad,ids));
  assert.throws(() => compareLedger(published,'𝕂'.repeat(1024*1024+1),ids), /ledger size/);
  assert.throws(() => compareLedger(published,'x'.repeat(512*1024+1)+'\n',ids), /oversized ledger line/);
});
