import test from 'node:test';import assert from 'node:assert/strict';
import {decodePacket,parsePacket,scalarBytesLE,FR,FQ} from '../src/encoding.mjs';
import {validateConfig} from '../src/load.mjs';
// Structural test points are deliberately not claimed cryptographically valid.
const packet=()=>({publicSignals:['1',String(FR-1n)],proof:{curve:'bls12381',protocol:'groth16',pi_a:['1','2','1'],pi_b:[['1','2'],['3','4'],['1','0']],pi_c:['3','4','1']}});
test('retained decoding preserves canonical scalars and Fq2 order',()=>{
  const p=packet(),d=decodePacket(JSON.stringify(p),2);
  assert.deepEqual(d.signals,[1n,FR-1n]);assert.deepEqual(d.b.x,{c0:1n,c1:2n});assert.deepEqual(d.b.y,{c0:3n,c1:4n});
  assert.deepEqual(d.a,{x:1n,y:2n});
});
test('prepared and baseline parsers reject the same malformed boundaries',()=>{
  const mutations=[p=>p.publicSignals.push('1'),p=>p.publicSignals.pop(),p=>p.publicSignals[0]='00',p=>p.publicSignals[0]=String(FR),p=>p.publicSignals[0]='-1',p=>p.proof.pi_a[0]=String(FQ),p=>p.proof.pi_b[0][0]='00',p=>p.proof.pi_b[2]=['0','0'],p=>p.proof.curve='bn128',p=>p.proof.pi_c[2]='0'];
  for(const fn of mutations){const p=packet();fn(p);const json=JSON.stringify(p);assert.throws(()=>parsePacket(json,2));assert.throws(()=>decodePacket(json,2));}
});
test('scalar encoding is fixed-width, canonical and little-endian',()=>{
  for(const n of [0n,1n,255n,256n,1n<<200n,FR-1n]){
    const b=scalarBytesLE(n);assert.equal(b.length,32);
    const decoded=[...b].reduceRight((v,byte)=>(v<<8n)+BigInt(byte),0n);assert.equal(decoded,n);
  }
  assert.deepEqual([...scalarBytesLE(256n)].slice(0,3),[0,1,0]);
  for(const n of [-1n,FR,'1',1])assert.throws(()=>scalarBytesLE(n));
});
test('backend is explicit and unknown modes fail closed',()=>{
  const c={targetRate:40,durationSeconds:120,publicInputCount:64};
  for(const backend of ['baseline','prepared','prepared-single','three-term','three-term-single','three-term-fixed'])assert.equal(validateConfig({...c,backend}).backend,backend);
  assert.throws(()=>validateConfig({...c,backend:'skip-checks'}));
});
