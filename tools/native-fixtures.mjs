import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {createNativeVerifier} from '../src/crypto.mjs';
import {NATIVE_CIRCUIT_ID,decodeNativeHeader} from '../src/joint/public.mjs';
import {configurationFromCore} from '../src/joint/model.mjs';
import {runCorrectness} from '../src/correctness.mjs';import {runDifferential} from '../src/differential.mjs';
import {checkBinaryTransport} from './binary-checks.mjs';import {jointSourceHash} from './joint-source.mjs';
export async function checkNativeFixtures(entry){
  if(entry.circuitId!==NATIVE_CIRCUIT_ID||!/^native-v1-[0-9a-f]{16}\.json$/.test(entry.file))throw Error('Unknown native fixture version');
  const bytes=await readFile('fixtures/'+entry.file);
  if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Native fixture hash mismatch');
  const set=JSON.parse(bytes),source=await jointSourceHash(),c=configurationFromCore(set.configuration);
  if(set.schema!=='tiliplex.groth16.native-fixtures.v1'||set.circuitId!==NATIVE_CIRCUIT_ID||set.count!==2||set.headerBytes!==633||![1,4,16].includes(set.packets?.length)||set.programSha256!==source||c.core.programId!==source||set.nativeProfile?.configurationDigest!==c.digest||set.nativeProfile?.programId!==source||set.nativeProfile?.authors!==c.core.authors.length)throw Error('Native configuration/source/fixture schema mismatch; prepare the genuine circuit for these sources');
  if(!Array.isArray(set.fallbackPackets)||set.fallbackPackets.length!==2||!Array.isArray(set.standalonePairs)||set.standalonePairs.length!==set.packets.length)throw Error('Missing independently proved standalone fallback fixtures');
  const all=[...set.packets,...set.standalonePairs.flat(),...set.fallbackPackets];
  for(const packet of set.packets)if(decodeNativeHeader(JSON.parse(packet).header).kind!==2)throw Error('Joint workload contains a standalone proof');
  for(let i=0;i<set.standalonePairs.length;i++){
    const pair=set.standalonePairs[i];if(pair.length!==2)throw Error('Wrong standalone pair size');
    const j=decodeNativeHeader(JSON.parse(set.packets[i]).header),o=decodeNativeHeader(JSON.parse(pair[0]).header),e=decodeNativeHeader(JSON.parse(pair[1]).header);
    if(o.kind!==0||e.kind!==1)throw Error('Standalone workload is not ORDER plus older EXEC');
    for(const k of ['configuration','program','orderBefore','orderAfter','orderSequenceBefore','orderSequenceAfter','mBefore','mAfter','creditPosition','creditStateRoot','creditReceiptRoot','orderOutput','finalizedSequence','finalizedThrough'])if(o[k]!==j[k])throw Error('Standalone ORDER differs from its joint projection: '+k);
    for(const k of ['configuration','program','executionBefore','executionAfter','executionSequenceBefore','executionSequenceAfter','pBefore','pAfter','receiptsBefore','receiptsAfter','finalizedSequence','finalizedThrough'])if(e[k]!==j[k])throw Error('Standalone EXEC differs from its joint projection: '+k);
  }
  const reference=await createNativeVerifier(set.vk,set.nativeProfile,'baseline');
  const results=[];
  for(const mode of ['three-term','three-term-fixed']){
    const candidate=await createNativeVerifier(set.vk,set.nativeProfile,mode);
    const correctness=await runCorrectness(candidate,all),differential=await runDifferential(reference,candidate,all),binary=await checkBinaryTransport(reference,candidate,all,2,{headerKind:'native'});
    const changed=JSON.parse(set.packets[0]);changed.header=changed.header.slice(0,-2)+(changed.header.endsWith('00')?'01':'00');
    const {nativePublicSignals}=await import('../src/joint/public.mjs');changed.publicSignals=(await nativePublicSignals(changed.header)).map(String);
    if(await candidate.verify(JSON.stringify(changed)))throw Error('Proof accepted a changed native public statement');
    results.push({mode,correctness:correctness.length,differential,binary});
  }
  return {circuitId:NATIVE_CIRCUIT_ID,sourceSha256:source,constraints:set.constraintCount,authors:c.core.authors.length,orderBatchLimit:1,historyCapacity:4,checks:results,scope:'Actual bounded native transition proofs and fallback cases; not network, producer-throughput, recovery or full-validator qualification'};
}
