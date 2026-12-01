import test from 'node:test';import assert from 'node:assert/strict';
import {prepareFixedBaseMsm} from '../src/fixed-base.mjs';
import {FR,FQ} from '../src/encoding.mjs';
import {BASE,add,multiply,encode,decode,referenceG1,onCurve} from './g1-reference.mjs';

test('test reference point is on BLS12-381 and has prime subgroup order',()=>{
  assert.equal(onCurve(BASE),true);assert.equal(multiply(BASE,FR),null);assert.notEqual(multiply(BASE,1n),null);
});
test('positional tables match independent double/add at 128-bit boundaries on actual G1 points',()=>{
  const other=multiply(BASE,7n),G1=referenceG1();
  const inputs=[encode(BASE),encode(other)];
  const prepared=prepareFixedBaseMsm(G1,inputs,{scalarBits:128});
  inputs[0].fill(0); // Caller-owned buffers cannot change prepared key points.
  const vectors=[[0n,0n],[1n,1n],[15n,16n],[16n,15n],[(1n<<127n)+17n,(1n<<128n)-1n],[0x123456789abcdef0123456789abcdefn,0xfedcba9876543210fedcba9876543210n]];
  for(const [a,b] of vectors) {
    const actual=decode(prepared.evaluate([a,b]));
    assert.deepEqual(actual,add(multiply(BASE,a),multiply(other,b)));assert.equal(onCurve(actual),true);
  }
  assert.equal(prepared.preparation.fixedBaseTableBytes,138240);
  const before=G1.calls(),one=prepared.evaluate([1n,1n]),after=G1.calls();
  one.fill(0);
  assert.deepEqual(decode(prepared.evaluate([1n,1n])),add(BASE,other));
  assert.ok(after>before);assert.ok(G1.calls()>after,'Repeated public values must be recomputed');
});
test('full scalar-field tables cover high bits, FR-1 and a zero accumulator',()=>{
  const G1=referenceG1(),negative={x:BASE.x,y:FQ-BASE.y};
  const prepared=prepareFixedBaseMsm(G1,[encode(BASE)]);
  assert.deepEqual(decode(prepared.evaluate([FR-1n])),negative);
  assert.deepEqual(add(BASE,decode(prepared.evaluate([FR-1n]))),null);
  assert.deepEqual(decode(prepared.evaluate([1n<<254n])),multiply(BASE,1n<<254n));
  assert.equal(decode(prepared.evaluate([0n])),null);
});
test('affine seeds and nonunit projective seeds represent the same fixed base',()=>{
  const G1=referenceG1(),projective=encode(BASE),z=3n;
  const values=[BASE.x*z*z%FQ,BASE.y*z*z*z%FQ,z];
  for(let coordinate=0;coordinate<3;coordinate++) {
    let n=values[coordinate];for(let i=0;i<48;i++){projective[48*coordinate+i]=Number(n&255n);n>>=8n;}
  }
  for(const point of [encode(BASE).slice(0,96),projective]) {
    const fixed=prepareFixedBaseMsm(G1,[point],{scalarBits:128});
    assert.deepEqual(decode(fixed.evaluate([255n])),multiply(BASE,255n));
  }
});
test('fixed-base range, count, identity, and memory bounds fail closed',()=>{
  const G1=referenceG1();
  assert.throws(()=>prepareFixedBaseMsm(G1,Array(128).fill(encode(BASE)),{maxTableBytes:1}),/memory budget/);
  assert.equal(G1.calls(),0,'Memory bound must be checked before table construction');
  assert.throws(()=>prepareFixedBaseMsm(G1,[encode(null)]),/Identity/);
  const prepared=prepareFixedBaseMsm(G1,[encode(BASE)],{scalarBits:128});
  for(const n of [-1n,FR,1n<<128n,'1',1])assert.throws(()=>prepared.evaluate([n]),/canonical range/);
  assert.throws(()=>prepared.evaluate([]),/count mismatch/);
  assert.throws(()=>prepared.evaluate([1n,1n]),/count mismatch/);
});
