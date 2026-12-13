'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {gzipSync} = require('node:zlib');
const {createHash,webcrypto} = require('node:crypto');
const {register,reviews} = require('./credit-fixtures.cjs');
const read = name => readFileSync(join(__dirname,'../dist',name),'utf8');
const ref = 'https://api.github.com/repos/blakestone-x/Finish-Math-Responsibly/git/ref/heads/main';
const sha = 'b'.repeat(40);
const base = 'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/' + sha + '/dist/';
const head = {ref:'refs/heads/main',object:{type:'commit',sha}};
const empty = {schema:1,events:[]};
function catalog(revision,synced) {
  const bytes = gzipSync(JSON.stringify({meta:{schema:2,revision,synced},columns:['id','title','source'],
    rows:[['fixture','One','Source'],['other','Two','Source']]}));
  return {bytes,manifest:{schema:2,revision,synced,total:2,sha256:createHash('sha256').update(bytes).digest('hex')}};
}
const bundled = catalog('a'.repeat(40),'2020-01-01T00:00:00Z');

// Exercise the real editor startup and permalink handler with synthetic downloads.
async function editor(local,remote) {
  const fields = {}, choices = [], requests = [];
  const element = () => ({value:'',setAttribute(){},addEventListener(){},classList:{toggle(){}},
    querySelectorAll:()=>[],remove(){},append(){},replaceChildren(){},focus(){},add:item=>choices.push(item.id)});
  const field = id => fields[id] ??= element();
  field('type').value = 'submit';
  const document = {documentElement:{dataset:{}},getElementById:field,createElement:element,querySelector:element};
  const ctx = {window:{},document,location:{search:''},matchMedia:()=>({matches:false}),
    Option:class {constructor(name,id){this.id=id;}},URL,URLSearchParams,TextEncoder,crypto:webcrypto,
    Blob,Response,DecompressionStream,AbortSignal,async fetch(path,options) {
      requests.push({path,options});
      const data = path.startsWith('https:') ? remote : local;
      if (!data) throw Error('Offline');
      if (path === ref) return new Response(JSON.stringify(data.head ?? head),{status:data.status ?? 200});
      const name = path.startsWith(base) ? path.slice(base.length) : path;
      const {manifest,bytes,research=empty} = {...bundled,...data};
      const value = {'manifest.json':manifest,'reviews.json':data.ledger,'credit.json':data.credit,
        'research.json':research,'catalog.json.gz':bytes}[name];
      if (!value) return new Response(null,{status:404});
      return new Response(name==='catalog.json.gz'?value:JSON.stringify(value));
    }};
  runInNewContext(read('continuity.js'),ctx);
  await runInNewContext(read('submit.js'),ctx);
  return {fields,choices,field,requests};
}

test('the editor resolves one project commit for all updates, including a changed catalog',async()=>{
  const local = {ledger:reviews(),credit:register()};
  for (const snapshot of [bundled,catalog('c'.repeat(40),'2020-01-02T00:00:00Z')]) {
    const {fields,choices,requests} = await editor(local,{...snapshot,ledger:reviews(13),credit:register(11,12)});
    const files = ['manifest.json','reviews.json','credit.json','research.json'];
    if (snapshot !== bundled) files.push('catalog.json.gz');
    const online = requests.filter(({path})=>path.startsWith('https:'));
    assert.equal(online[0].path,ref);
    assert.deepEqual(online.slice(1).map(({path})=>path).sort(),files.map(name=>base+name).sort());
    for (const {options} of online) {
      assert.equal(options.signal,online[0].options.signal);
      assert.equal(options.credentials,'omit');
      assert.equal(options.referrerPolicy,'no-referrer');
      assert.equal(options.redirect,'error');
    }
    assert.ok(fields.edition.textContent.includes(sha.slice(0,12)));
    assert.ok(fields.snapshot.textContent.includes(snapshot.manifest.revision.slice(0,12)));
    assert.deepEqual(choices,['FMR-42']);
  }
});

test('an unavailable or malformed GitHub ref never leads to unpinned requests',async()=>{
  const local = {ledger:reviews(13),credit:register()};
  for (const error of [{status:403},{head:{...head,object:{type:'commit',sha:'main'}}}]) {
    const {fields,choices,requests} = await editor(local,{...local,...error});
    assert.deepEqual(requests.map(r=>r.path).filter(path=>path.startsWith('https:')),[ref]);
    assert.match(fields.edition.textContent,/Using bundled records/);
    assert.equal(fields.build.disabled,false);
    assert.deepEqual(choices,['FMR-42']);
  }
});

test('the editor checks research identities and preserves the entire bundled history',async()=>{
  const event = {problem:'fixture',kind:'interest',role:'editor',actor:'FixtureAuthor',actor_id:1,
    summary:'Checking the original manuscript',at:'2020-01-01T00:00:00Z',evidence:'',parent:'',
    url:'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/8'};
  const research = {schema:1,events:[event]};
  const local = {ledger:reviews(),credit:register()};
  const next = {ledger:reviews(13),credit:register(),research};
  assert.deepEqual((await editor(local,next)).choices,['FMR-42']);
  for (const invalid of [null,{schema:2,events:[]},{schema:1,events:[{...event,actor_id:2}]}]) {
    const broken = {...next,research:invalid};
    const {fields,requests} = await editor(broken,next);
    assert.equal(fields.build.disabled,true);
    assert.equal(fields.retry.hidden,false);
    assert.ok(requests.every(({path})=>!path.startsWith('https:')));
    const fallback = await editor(local,broken);
    assert.match(fallback.fields.edition.textContent,/Using bundled records/);
    assert.deepEqual(fallback.choices,[]);
  }
  const truncated = await editor({...local,research},{...next,research:empty});
  assert.match(truncated.fields.edition.textContent,/Using bundled records/);
  assert.deepEqual(truncated.choices,[]);
});

test('the editor requires paired inputs and falls back to its good bundled edition',async()=>{
  const local = {ledger:reviews(13),credit:register(11,12)};
  for (const invalid of [{ledger:reviews()}, {...local,ledger:reviews(11)}]) {
    const {fields,choices} = await editor(invalid,local);
    assert.equal(fields.build.disabled,true);
    assert.equal(fields.retry.hidden,false);
    assert.deepEqual(choices,[]);
  }
  for (const remote of [undefined,{ledger:reviews(11)},{ledger:reviews(11),credit:local.credit},
      {ledger:reviews(11),credit:register()}]) {
    const {fields,choices} = await editor({...local,ledger:reviews()},remote);
    assert.match(fields.edition.textContent,/Using bundled records/);
    assert.equal(fields.build.disabled,false);
    assert.deepEqual(choices,[]);
  }
  const {fields,choices} = await editor({ledger:reviews(),credit:register()},local);
  assert.match(fields.edition.textContent,/Loaded the public/);
  assert.deepEqual(choices,['FMR-42']);
});

test('offline drafting works but the editor declines a known credit permalink on another issue',async()=>{
  const {fields,field} = await editor({ledger:reviews(),credit:register('9007199254740992',12)});
  const {id,actor,problem,title,kind,credits,ai,statement,artifact,statement_sha256,artifact_sha256}=reviews(13).claims[0];
  for (const [key,value] of Object.entries({id,actor,participants:actor,problem,title,kind,credits,ai,
    statement,artifact,statement_sha256,artifact_sha256})) field(key).value=value;
  fields.fixed.checked=true;
  await fields.editor.onsubmit({preventDefault(){}});
  assert.match(fields.preview.textContent,/FMR v1/);
  const link='https://github.com/blakestone-x/Finish-Math-Responsibly/issues/42#issuecomment-';
  fields.permalink.value=link+'9007199254740992';
  fields.permalink.oninput();
  assert.equal(fields.record.hidden,true);
  assert.match(fields.linkHint.textContent,/credit approval/);
  fields.permalink.value=link+'9007199254740993';
  fields.permalink.oninput();
  assert.equal(fields.record.hidden,false);
  assert.match(fields.commands.textContent,/--record/);
});

test('a matching catalog digest cannot override the edition metadata in the editor',async()=>{
  const local = {ledger:reviews(),credit:register()};
  for (const changes of [{schema:3},{synced:'2021-02-01T00:00:00Z'},{revision:'e'.repeat(40)},{total:1}]) {
    const {fields,choices} = await editor(local,{...local,ledger:reviews(13),manifest:{...bundled.manifest,...changes}});
    assert.match(fields.edition.textContent,/Using bundled records/);
    assert.deepEqual(choices,[]);
  }
});
