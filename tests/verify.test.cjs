const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
globalThis.crypto ??= crypto.webcrypto; // Node 18 lacks the browser global by default.
const {checkRamsey,graph,powers}=require('../dist/verify.js');
const data = fs.readFileSync('dist/ramsey.txt','utf8');
test('published certificate matches Python, including the five-point lower bound',()=>{
  assert.equal(data,fs.readFileSync('formal/ramsey/certificate.txt','utf8'));
  assert.equal(crypto.createHash('sha256').update(data).digest('hex'),require('../dist/computation.json').fingerprint);
  assert.equal(graph(5).triangles.length,10);
  assert.equal(graph(6).triangles.length,20);
  assert.equal(checkRamsey(data),32768);
});
test('reject a missing witness, wrong triangle, and invalid lower bound',()=>{
  assert.throws(()=>checkRamsey(data.slice(0,-2)+'\n'),/layout/);
  const index=11+512+4;
  assert.throws(()=>checkRamsey(data.slice(0,index)+'A'+data.slice(index+1)),/512/);
  assert.throws(()=>checkRamsey('0000000000'+data.slice(10)),/five-point/);
});
test('a fifth-power witness never transfers to the sixth-power test',()=>{
  assert.deepEqual(powers(5),[61917364224n,61917364224n]);
  const [a,b]=powers(6);
  assert.notEqual(a,b);
});
test('the Euler comparison matches the linked certificate and catalog scope',()=>{
  const cert=require('../dist/certificate.json');
  const html=fs.readFileSync('dist/verify.html','utf8');
  assert.ok(html.includes('href="./#p/'+cert.problem+'"'));
  assert.match(html,/starts at exponent six/);
  assert.match(html,/two or more positive integer fifth powers/);
  assert.deepEqual(cert.input,{bound:144,exponent:5,terms:4});
  const {bases,target,total}=cert.witness;
  assert.equal(bases.length,4);
  assert.ok(bases.every(n=>Number.isInteger(n)&&n>0&&n<target));
  for(const k of [5,6]) {
    const power=x=>Array(k).fill(BigInt(x)).reduce((a,b)=>a*b,1n);
    assert.deepEqual(powers(k),[bases.map(power).reduce((a,b)=>a+b,0n),power(target)]);
  }
  assert.equal(powers(5)[0],BigInt(total));
});
test('a saved Lean log is tied to the precise CI receipt',async()=>{
  const {savedLeanLog}=require('../dist/verify.js');
  const original=fs.readFileSync('formal/receipt.json');
  assert.deepEqual(fs.readFileSync('dist/lean.json'),original);
  assert.equal(await savedLeanLog(original),"'fmrChecked' does not depend on any axioms\n");
  for(const patch of [{log:'arbitrary output'}, {axioms:['sorryAx']}, {assumptions:['x']},
      {placeholders:['sorry']}, {statement_sha256:'0'.repeat(64)}, {revision:'0'.repeat(40)}]) {
    const changed=Buffer.from(JSON.stringify({...JSON.parse(original),...patch})+'\n');
    await assert.rejects(savedLeanLog(changed),/Unexpected Lean receipt/);
  }
});
test('browser certificate decoding rejects malformed UTF-8 and a leading BOM',()=>{
  const {decode}=require('../dist/verify.js');
  assert.throws(()=>decode(Buffer.from([255])),TypeError);
  assert.throws(()=>checkRamsey(decode(Buffer.from('\ufeff'+data))),/layout/);
});

test('prime and Euler receipts bind distinct targets, exact bytes and axiom reports', async () => {
  const {savedLeanLog} = require('../dist/verify.js');
  const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
  for(const [path,dir,name,axioms] of [
    ['prime-lean.json','mathlib','primeChecked',['propext','Classical.choice','Quot.sound']],
    ['euler-lean.json','euler','eulerChecked',[]]
  ]){
    const bytes=fs.readFileSync('dist/'+path), r=JSON.parse(bytes);
    assert.equal(await savedLeanLog(bytes,path),r.log);
    assert.equal(r.theorem,name);
    assert.deepEqual(r.axioms,axioms);
    assert.deepEqual(r.placeholders,[]);
    assert.deepEqual(r.assumptions,[]);
    for(const [file,key] of [['Target.lean','statement_sha256'],['Proof.lean','artifact_sha256'],['Check.lean','check_sha256']]){
      assert.equal(hash(fs.readFileSync('formal/'+dir+'/'+file)),r.inputs?.[file]??r[key]);
    }
    await assert.rejects(savedLeanLog(bytes,'lean.json'));
    await assert.rejects(savedLeanLog(Buffer.from(JSON.stringify({...r,log:"forged output"})),path));
  }
});
