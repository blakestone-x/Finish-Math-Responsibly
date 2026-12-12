'use strict';
// Offline, synthetic display fixtures only. No fixture reaches the public ledger.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

function render(claims) {
  const window = {};
  runInNewContext(readFileSync(join(__dirname, '../dist/review-workflow.js'), 'utf8'), {
    window, URLSearchParams, project:'https://fixture.invalid', num:String, fmt:String,
    esc:String, enc:encodeURIComponent, href:(url,label) => '<a>'+label+'</a>',
    urlFor:String, icon:()=>'', doc:String, issue:String, block:(title,s)=>title+s,
    entries:items=>items.join('')
  });
  return window.FmrReview.render({claims,verified:[]}, [], null);
}

test('review details show intake IDs by role and separate the reviewer from the participants', () => {
  const claim = {
    id:'FMR-123', title:'Example', problem:'fixture', status:'in_review', author:'Owner',
    participants:['owner','Contributor'], conflicts:['LABmate','Constructor'], round:1,
    approvals:{statement:'reader'}, credits:'Example', submission:'a'.repeat(64),
    events:[
      {type:'submit', actor:'Owner', actor_id:21, round:1, excluded_ids:{contributor:22,labmate:31,constructor:32}},
      {type:'statement', actor:'Reader', actor_id:44, round:1}
    ]
  };
  const html=render([claim]);
  assert.ok(html.includes('Participants · <a>@owner</a> (GitHub ID 21), <a>@Contributor</a> (GitHub ID 22)'));
  assert.ok(html.includes('Declared conflicts · <a>@LABmate</a> (GitHub ID 31), <a>@Constructor</a> (GitHub ID 32)'));
  assert.ok(html.includes('Statement · <a>@Reader</a> (GitHub ID 44)'));
  assert.ok(html.includes('outside the submission digest'));
  assert.ok(!html.includes('ID unavailable'));
});

test('the empty ledger explains eligibility without inventing a reviewer or claim', () => {
  const html = render([]);
  assert.ok(html.includes('No claims have entered'));
  assert.ok(html.includes('Who can approve?'));
  assert.ok(!html.includes('(GitHub ID '));
});
