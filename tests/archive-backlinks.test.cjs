'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const archive=require('../dist/math-data.js');
const script=readFileSync(require.resolve('../dist/math-related.js'),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const sha256='a'.repeat(64), other='b'.repeat(64);
const id='mo-123', byId=new Map([[id,{id}]]);
const card={title:'Notes <1>',folder:'A & B',entry:'A & B/paper.md',index:'notes',files:[]};
function edition(meta={catalogIdsSha256:sha256},targets=[id]){
  return {meta,cards:[card],files:[],related:new Map(targets.map(key=>[key,[card]]))};
}
function element(tag='div'){
  return {tag,children:[],isConnected:true,
    append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){this.children=nodes;},
    setAttribute(key,value){this[key]=value;}};
}
const anchors=node=>node.tag==='a'?[node]:node.children.flatMap(anchors);
const links=node=>anchors(node).map(link=>link.href);
function status(node){
  const p=node.children[0].children.find(child=>child.role==='status');
  assert.ok(p);
  return p.textContent;
}
function reader(data,options={}){
  const window={FmrArchive:{...archive,load:async()=>data,latest:async()=>data,
    fingerprint:async ids=>({ids,sha256}),...options}};
  runInNewContext(script,{window,document:{createElement:element},URLSearchParams});
  return window.FmrMathRelated;
}

test('current, different and legacy archives distinguish source suggestions from decisions',async()=>{
  for(const [meta,notice] of [[{catalogIdsSha256:sha256},/reference the problem ID/],
      [{catalogIdsSha256:other},/different set.*suggestions/],[{},/older archive.*suggestions/]]){
    const node=element();
    reader(edition(meta)).problem(node,id,byId);
    await settle();
    assert.match(status(node),notice);
    assert.match(status(node),/no review decision/);
    assert.deepEqual(links(node),['math.html?folder=A+%26+B','math.html?file=A+%26+B%2Fpaper.md']);
  }
});

test('a matching digest with any unknown target suppresses backlinks, but source search still works',async()=>{
  const node=element(), results=element();
  const ui=reader(edition(undefined,[id,'other-target']));
  ui.problem(node,id,byId);
  ui.search(results,'Notes');
  await settle();
  assert.match(status(node),/conflict/);
  assert.deepEqual(links(node),[]);
  assert.deepEqual(links(results),['math.html?q=Notes','math.html?folder=A+%26+B']);
});

test('missing or uncheckable IDs cannot produce backlinks even for old archives',async()=>{
  for(const map of [undefined,new Map([['MO-123',{}]]),byId]){
    const node=element();
    const options=map===byId?{fingerprint:async()=>{throw Error('Unavailable');}}:{};
    reader(edition({}),options).problem(node,id,map);
    await settle();
    assert.match(status(node),/unavailable/);
    assert.deepEqual(links(node),[]);
  }
});

test('fingerprints are lazy, shared in flight, and scoped to the displayed map',async()=>{
  const calls=[];
  const ui=reader(edition(),{fingerprint:async ids=>{
    calls.push(ids);
    return {ids,sha256:ids===byId?sha256:other};
  }});
  const node=element();
  ui.search(element(),'Notes');
  ui.problem(node,'unrelated',byId);
  await settle();
  assert.deepEqual(calls,[]);
  assert.deepEqual(node.children,[]);
  ui.problem(node,id,byId);
  ui.problem(element(),id,byId);
  await settle();
  assert.equal(calls.length,1);
  assert.equal(calls[0],byId);
  const refreshed=new Map([...byId,['new',{}]]);
  ui.problem(node,id,refreshed);
  await settle();
  assert.equal(calls.length,2);
  assert.equal(calls[1],refreshed);
  assert.match(status(node),/different set/);
});

test('republishing the same archive preserves individual related and search links',async()=>{
  let publish;
  const newer=new Promise(resolve=>{publish=resolve;});
  const data=edition(), node=element(), results=element();
  const ui=reader(data,{latest:()=>newer});
  ui.problem(node,id,byId);
  ui.search(results,'Notes');
  await settle();
  const [related]=anchors(node), [result]=anchors(results);
  assert.ok(related && result);
  publish({...data,base:'new-publication/'});
  await settle();
  assert.equal(anchors(node)[0],related);
  assert.equal(anchors(results)[0],result);
});

test('republishing the same archive keeps a pending catalog check active',async()=>{
  let publish,finish;
  const newer=new Promise(resolve=>{publish=resolve;});
  const catalog=new Promise(resolve=>{finish=resolve;});
  const data=edition(), node=element();
  reader(data,{latest:()=>newer,fingerprint:()=>catalog}).problem(node,id,byId);
  await settle();
  const block=node.children[0];
  assert.match(status(node),/Checking/);
  publish({...data,base:'new-publication/'});
  await settle();
  assert.equal(node.children[0],block);
  finish({ids:byId,sha256});
  await settle();
  assert.match(status(node),/reference the problem ID/);
  assert.equal(links(node).length,2);
});

test('a newer archive can remove a suggestion during a pending check',async()=>{
  let publish,finish;
  const newer=new Promise(resolve=>{publish=resolve;});
  const catalog=new Promise(resolve=>{finish=resolve;});
  const node=element();
  reader(edition(),{latest:()=>newer,fingerprint:()=>catalog}).problem(node,id,byId);
  await settle();
  assert.match(status(node),/Checking/);
  assert.deepEqual(links(node),[]);
  publish(edition({},[]));
  await settle();
  assert.deepEqual(node.children,[]);
  finish({ids:byId,sha256});
  await settle();
  assert.deepEqual(node.children,[]);
});

test('a slow initial archive cannot replace the latest response',async()=>{
  let finish;
  const initial=new Promise(resolve=>{finish=resolve;});
  const node=element();
  reader(edition({}),{load:()=>initial}).problem(node,id,byId);
  await settle();
  assert.match(status(node),/older archive/);
  finish(edition());
  await settle();
  assert.match(status(node),/older archive/);
});
