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
const bytes = gzipSync(JSON.stringify({meta:{schema:2,revision:'test'},columns:['id','title','source'],
  rows:[['fixture','One','Source'],['other','Two','Source']]}));
const manifest = {revision:'test',total:2,sha256:createHash('sha256').update(bytes).digest('hex')};

// Exercise the real editor startup and permalink handler with synthetic downloads.
async function editor(local,remote) {
  const fields = {}, choices = [];
  const element = () => ({value:'',setAttribute(){},addEventListener(){},classList:{toggle(){}},
    querySelectorAll:()=>[],remove(){},append(){},replaceChildren(){},focus(){},add:item=>choices.push(item.id)});
  const field = id => fields[id] ??= element();
  field('type').value = 'submit';
  const document = {documentElement:{dataset:{}},getElementById:field,createElement:element,querySelector:element};
  const ctx = {window:{},document,location:{search:''},matchMedia:()=>({matches:false}),
    Option:class {constructor(name,id){this.id=id;}},URL,URLSearchParams,TextEncoder,crypto:webcrypto,
    Blob,Response,DecompressionStream,AbortSignal,async fetch(path) {
      const data = path.startsWith('https:') ? remote : local;
      if (!data) throw Error('Offline');
      const value = {'manifest.json':manifest,'reviews.json':data.ledger,'credit.json':data.credit,
        'catalog.json.gz':bytes}[path.split('/').pop()];
      return {ok:!!value,json:async()=>value,arrayBuffer:async()=>value};
    }};
  runInNewContext(read('continuity.js'),ctx);
  await runInNewContext(read('submit.js'),ctx);
  return {fields,choices,field};
}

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
