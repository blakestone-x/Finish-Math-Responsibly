'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash,webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {gzipSync} = require('node:zlib');
const read = name => readFileSync(join(__dirname,'../dist',name),'utf8');
const refURL = 'https://api.github.com/repos/blakestone-x/Finish-Math-Responsibly/git/ref/heads/main';
const sha = 'a'.repeat(40);
const base = 'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/'+sha+'/dist/';
const ref = {ref:'refs/heads/main',object:{type:'commit',sha}};

function catalog(next,fields=['Algebra']) {
  const revision = (next?'2':'1').repeat(40);
  const meta = {schema:2,revision,synced:next?'2026-02-01T00:00:00Z':'2026-01-01T00:00:00Z',total:1,conflicts:1};
  const columns = ['id','title','source','sourceRevision','proof','conflicts','archived','evidence','authors','fields','references'];
  const rows = [['case',next?'New title':'Old title','Journal',revision,true,['Conflict'],false,[],[],fields,[]]];
  const bytes = gzipSync(JSON.stringify({meta,columns,rows}));
  return {bytes,manifest:{...meta,sha256:createHash('sha256').update(bytes).digest('hex')}};
}

function element() {
  return {value:'',hidden:true,children:[],options:[{}],addEventListener(){},contains(){return false;},focus(){},
    add(option){this.options.push(option);},
    replaceChildren(...nodes){this.children=nodes;this.options=[...nodes];this.value='';},
    append(...nodes){this.children.push(...nodes);},
    set textContent(value){this.children=[value];},
    get textContent(){return this.children.map(node=>node.textContent??node).join('');}};
}

async function openQueue({remote=catalog(true),head=Response.json(ref),interact,status=200}={}) {
  const local=catalog(false), calls=[], nodes={};
  const document={documentElement:{dataset:{}},createElement:element,getElementById:id=>nodes[id]??=element()};
  const context={window:{},document,location:{search:''},matchMedia:()=>({matches:false}),
    Option:class {},URL,URLSearchParams,AbortSignal,TextEncoder,TextDecoder,Blob,DecompressionStream,Response,crypto:webcrypto,
    async fetch(url,options) {
      calls.push({url,options});
      if (url==='manifest.json') return Response.json(local.manifest);
      if (url==='catalog.json.gz') return new Response(local.bytes);
      if (url===refURL) {
        interact?.(nodes);
        return head;
      }
      if (url===base+'manifest.json') return Response.json(remote.manifest);
      if (url===base+'catalog.json.gz') return new Response(remote.bytes,{status});
      throw Error('Unexpected download');
    }};
  runInNewContext(read('continuity.js'),context);
  await runInNewContext(read('triage.js'),context);
  assert.equal(nodes.work.hidden,false);
  for (const {options} of calls) {
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
  }
  return {nodes,urls:calls.map(call=>call.url)};
}

const start = ['manifest.json','catalog.json.gz',refURL];
test('triage resolves one project commit for both catalog requests and distinguishes its upstream source',async()=>{
  const {nodes,urls}=await openQueue();
  assert.deepEqual(urls,[...start,base+'manifest.json',base+'catalog.json.gz']);
  assert.match(nodes.queue.textContent,/New title/);
  assert.match(nodes.fresh.textContent,/FMR commit a{12}/);
  assert.match(nodes.snapshot.textContent,/Upstream revision 2{12}/);
  const same=await openQueue({remote:catalog(false)});
  assert.deepEqual(same.urls,[...start,base+'manifest.json']);
  assert.match(same.nodes.fresh.textContent,/matches.*FMR commit a{12}/);
});

test('a reader filtering the bundled queue chooses when to switch and keeps the filters',async()=>{
  const filters={query:'algebra',reason:'Conflict',source:'Journal',proof:'true'};
  const {nodes}=await openQueue({interact(nodes){
    for (const [key,value] of Object.entries(filters)) nodes[key].value=value;
    nodes.query.oninput();
  }});
  assert.match(nodes.queue.textContent,/Old title/);
  assert.equal(nodes.update.hidden,false);
  nodes.update.onclick();
  assert.equal(nodes.update.hidden,true);
  assert.match(nodes.queue.textContent,/New title/);
  for (const [key,value] of Object.entries(filters)) assert.equal(nodes[key].value,value);
});

test('failed resolution or a bad pinned catalog keeps the complete bundled conflict queue',async()=>{
  const inconsistent=catalog(false);
  inconsistent.manifest.conflicts++;
  for (const options of [
    {head:new Response('',{status:403})},
    {head:Response.json({...ref,object:{type:'commit',sha:'main'}})},
    {status:206},
    {remote:inconsistent},
    {remote:{...catalog(true),bytes:catalog(false).bytes}},
    {remote:catalog(true,null)}
  ]) {
    const {nodes,urls}=await openQueue(options);
    if (options.head) assert.deepEqual(urls,start);
    assert.match(nodes.fresh.textContent,/could not be confirmed/);
    assert.match(nodes.snapshot.textContent,/Upstream revision 1{12}/);
    nodes.query.oninput();
    assert.match(nodes.queue.textContent,/Old title/);
    assert.notEqual(nodes.update?.hidden,false);
  }
});
