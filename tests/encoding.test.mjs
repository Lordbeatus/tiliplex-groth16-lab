// These are parser boundary tests, not proof or subgroup validation tests.
import test from 'node:test';import assert from 'node:assert/strict';
import {integer,FR,FQ,parsePacket,g1Coordinates,g2Coordinates} from '../src/encoding.mjs';
const packet=()=>({publicSignals:['1'],proof:{protocol:'groth16',curve:'bls12381',pi_a:['1','2','1'],pi_b:[['1','2'],['3','4'],['1','0']],pi_c:['1','2','1']}});
test('scalar boundary accepts exactly canonical nonnegative field elements',()=>{
  assert.equal(integer('0',FR),0n);assert.equal(integer(String(FR-1n),FR),FR-1n);
  for(const s of ['00','01','-1','+1',' 1','1 ','1e2','0x1','',1,null,String(FR),'1'.repeat(117)]) assert.throws(()=>integer(s,FR));
});
test('points require finite affine shape and canonical coordinate ranges',()=>{
  assert.deepEqual(g1Coordinates(['1','2','1']),{x:1n,y:2n});
  for(const p of [['1','2','0'],['1','2'],['1','2','1','0'],[String(FQ),'2','1']]) assert.throws(()=>g1Coordinates(p));
  assert.throws(()=>g2Coordinates([['1','2'],['3','4'],['0','1']]));
});
test('packet shape, public count, curve and size are checked',()=>{
  const p=packet();assert.deepEqual(parsePacket(JSON.stringify(p),1),p);
  assert.throws(()=>parsePacket(JSON.stringify(p),2));
  for(const mutate of [p=>{p.proof.curve='bn128';},p=>{p.proof.protocol='plonk';},p=>{p.publicSignals=['00'];},p=>{p.proof.pi_b[0][0]=String(FQ);}]){
    const q=packet();mutate(q);assert.throws(()=>parsePacket(JSON.stringify(q),1));
  }
  for(const value of [null,{},'!',' '.repeat(100001)]) assert.throws(()=>parsePacket(value,1));
});
