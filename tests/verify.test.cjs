const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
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
