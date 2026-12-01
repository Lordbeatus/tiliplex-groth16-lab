// Statement/transport tests use synthetic coordinates, not Groth16 proofs.
import test from 'node:test';import assert from 'node:assert/strict';
import {makeConfiguration,fixtureWitness} from '../src/joint/model.mjs';
import {nativeHeader,normalizeWitness,publicSignals} from '../src/joint/layout.mjs';
import {NATIVE_CIRCUIT_ID,decodeNativeHeader,nativePublicSignals,nativeStatementBinding} from '../src/joint/public.mjs';
import {encodeBinaryPacket,decodeBinaryPacket,binaryPacketToJson,encodeBinaryFixtureSet,decodeBinaryFixtureSet} from '../src/binary.mjs';
const c=makeConfiguration({authors:4}),w=fixtureWitness(c,1),profile={configurationDigest:c.digest,programId:c.core.programId,authors:4,batchLimit:1,historyCapacity:4};
function packet(mode='JOINT'){
  const header=nativeHeader(c,normalizeWitness(c,w,mode)).header;
  return JSON.stringify({header:header.toString('hex'),publicSignals:publicSignals(header).map(String),proof:{protocol:'groth16',curve:'bls12381',pi_a:['1','2','1'],pi_b:[['3','4'],['5','6'],['1','0']],pi_c:['7','8','1']}});
}
test('native canonical header binds full digest limbs and the pinned program/configuration',async()=>{
  for(const mode of ['ORDER','EXEC','JOINT']){
    const p=JSON.parse(packet(mode)),header=decodeNativeHeader(p.header),signals=p.publicSignals.map(BigInt);
    assert.equal(p.header.length,1266);assert.deepEqual(await nativePublicSignals(p.header),signals);
    assert.equal(header.kind,{ORDER:0,EXEC:1,JOINT:2}[mode]);assert.equal(await nativeStatementBinding(profile)({header:p.header,signals}),true);
    assert.equal(await nativeStatementBinding({...profile,programId:'12'.repeat(32)})({header:p.header,signals}),false);
    const changed=p.header.slice(0,-2)+(p.header.endsWith('00')?'01':'00');assert.equal(await nativeStatementBinding(profile)({header:changed,signals}),false);
  }
});
test('native binary kind is explicit and the complete 633-byte header shares its buffer',()=>{
  const json=packet(),bytes=encodeBinaryPacket(json,2,{headerKind:'native'}),d=decodeBinaryPacket(bytes,2,{headerKind:'native'});
  assert.equal(bytes.length,1065);assert.equal(d.header.length,633);assert.equal(d.header.buffer,bytes.buffer);
  assert.deepEqual(JSON.parse(binaryPacketToJson(bytes,2,{headerKind:'native'})),JSON.parse(json));
  assert.throws(()=>decodeBinaryPacket(bytes,2));assert.throws(()=>encodeBinaryPacket(json,2));
  const bad=new Uint8Array(bytes);bad[6]=1;assert.throws(()=>decodeBinaryPacket(bad,2,{headerKind:'native'}));
  const pair=[packet('ORDER'),packet('EXEC')],set={circuitId:NATIVE_CIRCUIT_ID,count:2,vk:{nPublic:2},nativeProfile:profile,packets:[json],standalonePairs:[pair],fallbackPackets:pair};
  const decoded=decodeBinaryFixtureSet(encodeBinaryFixtureSet(set),2,{headerKind:'native'});
  assert.deepEqual(decoded.standalonePairs,[pair]);assert.deepEqual(decoded.nativeProfile,profile);assert.equal(decoded.packets.length,1);
});
