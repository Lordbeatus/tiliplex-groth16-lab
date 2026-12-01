// Parser/transport tests use synthetic coordinates, not valid proof fixtures.
import test from 'node:test';import assert from 'node:assert/strict';
import {encodeBinaryPacket,decodeBinaryPacket,binaryPacketToJson,encodeBinaryFixtureSet,decodeBinaryFixtureSet} from '../src/binary.mjs';
import {decodePacket,FQ,FR} from '../src/encoding.mjs';
import {checkDecodedHeaderBinding,digestFields} from '../src/header-digest.mjs';
function packet(count){return JSON.stringify({proof:{protocol:'groth16',curve:'bls12381',pi_a:['1','2','1'],pi_b:[['3','4'],['5','6'],['1','0']],pi_c:['7','8','1']},publicSignals:Array.from({length:count},(_,i)=>String(i)),...(count===2?{header:'00'.repeat(64)}:{})});}
test('binary round trips every supported count and retains affine component order',()=>{
  for(const count of [1,2,16,32,64,128]){
    const json=packet(count),bytes=encodeBinaryPacket(json,count),d=decodeBinaryPacket(bytes,count);
    assert.deepEqual(decodePacket(binaryPacketToJson(bytes,count),count),decodePacket(json,count));
    assert.equal(d.b.x.c0,3n);assert.equal(d.b.y.c1,6n);
    assert.equal(bytes.length,16+384+count*(count===2?16:32)+(count===2?64:0));
    const wrapped=new Uint8Array(bytes.length+17);wrapped.set(bytes,9);
    assert.deepEqual(decodeBinaryPacket(wrapped.subarray(9,9+bytes.length),count),d);
    if(count===2)assert.equal(d.header.buffer,bytes.buffer);
  }
});
test('binary rejects every framing field mutation, wrong counts and trailing/truncated bytes',()=>{
  const good=encodeBinaryPacket(packet(2),2);
  for(let at=0;at<16;at++){const b=new Uint8Array(good);b[at]^=1;assert.throws(()=>decodeBinaryPacket(b,2),String(at));}
  for(let n=0;n<good.length;n++)assert.throws(()=>decodeBinaryPacket(good.subarray(0,n),2));
  assert.throws(()=>decodeBinaryPacket(new Uint8Array(good.length+1),2));
  assert.throws(()=>decodeBinaryPacket(good,1));assert.throws(()=>decodeBinaryPacket(good,3));
  assert.throws(()=>decodeBinaryPacket(new SharedArrayBuffer(good.length),2));
});
test('binary integer ranges are checked without modular reduction',()=>{
  const bad=encodeBinaryPacket(packet(1),1);bad.fill(255,16,64);assert.throws(()=>decodeBinaryPacket(bad,1));
  const badScalar=encodeBinaryPacket(packet(1),1);badScalar.fill(255,400);assert.throws(()=>decodeBinaryPacket(badScalar,1));
  for(const value of [String(FQ),'-1','01']){const p=JSON.parse(packet(1));p.proof.pi_a[0]=value;assert.throws(()=>encodeBinaryPacket(JSON.stringify(p),1));}
  const p=JSON.parse(packet(2));p.publicSignals[0]=String(1n<<128n);assert.throws(()=>encodeBinaryPacket(JSON.stringify(p),2));
  p.publicSignals[0]=String(FR);assert.throws(()=>encodeBinaryPacket(JSON.stringify(p),2));
});
test('binary complete-header binding rejects changes to either limb or the complete header',async()=>{
  const p=JSON.parse(packet(2));p.publicSignals=await digestFields(p.header);
  const b=encodeBinaryPacket(JSON.stringify(p),2);
  assert.equal(await checkDecodedHeaderBinding(decodeBinaryPacket(b,2)),true);
  for(const at of [400,416,432,495]){const mutated=new Uint8Array(b);mutated[at]^=1;assert.equal(await checkDecodedHeaderBinding(decodeBinaryPacket(mutated,2)),false);}
});
test('binary fixture views share one buffer and retain exact key and packet meanings',()=>{
  const set={count:2,vk:{nPublic:2,IC:['fixture-only']},circuitId:'lab-only',packets:Array(16).fill(packet(2))};
  const bytes=encodeBinaryFixtureSet(set),decoded=decodeBinaryFixtureSet(bytes,2);
  assert.deepEqual(decoded.vk,set.vk);assert.equal(decoded.circuitId,'lab-only');
  assert.equal(decoded.packets.length,16);assert.equal(decoded.packets[0].buffer,bytes.buffer);
  for(const p of decoded.packets)assert.deepEqual(decodePacket(binaryPacketToJson(p,2),2),decodePacket(set.packets[0],2));
  assert.throws(()=>decodeBinaryFixtureSet(bytes.subarray(0,-1),2));
  const bad=new Uint8Array(bytes);new DataView(bad.buffer).setUint32(8,0xffffffff);assert.throws(()=>decodeBinaryFixtureSet(bad,2));
});
