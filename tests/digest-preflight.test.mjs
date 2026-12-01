import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {nativeDigestFields,assertDigestOutputs,digestPreflight} from '../tools/digest-preflight.mjs';

test('native digest fields match the known 64-zero-byte SHA-256 vector',()=>{
  const hex='f5a5fd42d16a20302798ef6ed309979b43003d2320d9f0e8ea9831a92759fb4b';
  assert.deepEqual(nativeDigestFields(Buffer.alloc(64)),[BigInt('0x'+hex.slice(0,32)).toString(),BigInt('0x'+hex.slice(32)).toString()]);
});
test('word-reversed SHA outputs are rejected before any proof is made',()=>{
  const expected=nativeDigestFields(Buffer.alloc(64));
  const hex=expected.map(x=>BigInt(x).toString(16).padStart(32,'0')).join('');
  const bits=[...Buffer.from(hex,'hex')].flatMap(x=>Array.from({length:8},(_,j)=>(x>>(7-j))&1));
  const reversed=bits.map((_,i)=>bits[Math.floor(i/32)*32+31-(i%32)]);
  const limb=offset=>BigInt('0b'+reversed.slice(offset,offset+128).join('')).toString();
  assert.throws(()=>assertDigestOutputs(['1',limb(0),limb(128)],expected,'word-order'),/Witness digest mismatch/);
  assert.deepEqual(assertDigestOutputs(['1',...expected],expected,'correct'),expected);
});
test('preflight rejects a wrong compiled output without advancing to another vector',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'tiliplex-preflight-'));let calculates=0,checks=0;
  try {
    const snarkjs={wtns:{calculate:async()=>{calculates++},exportJson:async()=>['1','0','0'],check:async()=>{checks++;return true}}};
    await assert.rejects(digestPreflight({snarkjs,wasm:'unused',r1cs:'unused',directory:dir,log:()=>{}}),/Witness digest mismatch/);
    assert.equal(calculates,1);assert.equal(checks,0);
  } finally {await rm(dir,{recursive:true,force:true});}
});
