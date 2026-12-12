const test = require('node:test');
const assert = require('node:assert/strict');
const check = require('../dist/freshness.js');
const walk = require('../dist/walkthrough.json');
const events = walk.steps.map(step=>step.event);
const {id,problem} = events[0], ids=new Set([problem]);
const view = i => ({claims:[{id,problem,submission:'fixture',events:events.slice(0,i+1),round:1,
  status:walk.steps[i].status}], verified:walk.steps[i].verified?[problem]:[]});
const activity={schema:1,events:[]};
test('a challenge invalidates verification even on an unchanged catalog',()=>{
  assert.equal(check(view(2),[],view(3),activity,ids),true);
  assert.equal(check(view(3),[],view(3),activity,ids),false);
  assert.throws(()=>check(view(3),[],view(2),activity,ids));
  const falseFlag=view(3); falseFlag.verified=[problem];
  assert.throws(()=>check(view(2),[],falseFlag,activity,ids));
});
test('publication cannot rewrite a receipt or roll back a research event',()=>{
  const updated=structuredClone(view(3)); updated.claims[0].events[0].actor='changed';
  assert.throws(()=>check(view(2),[],updated,activity,ids));
  assert.throws(()=>check(view(2),[{note:'preserve'}],view(3),activity,ids));
  assert.equal(check(view(2),[],view(2),{schema:1,events:[{note:'added'}]},ids),true);
});
