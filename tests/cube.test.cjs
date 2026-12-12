const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = {window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve('../dist/cube.js'),'utf8'),sandbox);
const cube = sandbox.window.FmrCube;

test('integer dot products agree with the Python Hamming-distance counts', () => {
  assert.deepEqual({...cube.enumerate(1)}, {blockInputsChecked:16,blockHits:8,score:'1/2',hitFraction:'1/2'});
  assert.deepEqual({...cube.enumerate(2)}, {blockInputsChecked:65536,blockHits:896,score:'17479/1048576',hitFraction:'7/512'});
});

test('enumeration refuses larger and malformed powers before allocation', () => {
  for (const k of [0,-1,3,4,100000,1.5,NaN,Infinity,true,'1',null,undefined,2n,{}]) {
    assert.throws(() => cube.enumerate(k), /requires k = 1 or 2/);
  }
});

test('changing powers clears the previous result and blocks the 64-coordinate case', () => {
  const nodes = {};
  for (const [,key] of cube.html().matchAll(/data-fc="([^"]+)"/g)) {
    nodes[key] = {setAttribute(){},addEventListener(event,fn){this[event]=fn;}};
  }
  nodes.power.value='2';
  const root = {dataset:{},querySelector: selector => nodes[selector.split('"')[1]]};
  sandbox.document={querySelectorAll:()=>[root]};
  cube.bind();
  nodes.run.click();
  assert.match(nodes.result.textContent,/17479\/1048576.*7\/512.*896 hits/);
  nodes.power.value='3';
  nodes.power.change();
  assert.ok(nodes.run.disabled && nodes.run.hidden);
  nodes.run.click();
  assert.match(nodes.result.textContent,/Enumeration is off/);
  nodes.power.value='1';
  nodes.power.change();
  assert.equal(nodes.result.textContent,'');
  assert.equal(nodes.run.disabled,false);
  nodes.run.click();
  assert.match(nodes.result.textContent,/1\/2.*8 hits in 16 inputs/);
});
