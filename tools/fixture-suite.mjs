import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {createVerifier} from '../src/crypto.mjs';import {runCorrectness} from '../src/correctness.mjs';
import {runDifferential,profileFixtures} from '../src/differential.mjs';
import {COUNTS} from '../src/encoding.mjs';
import {checkG2SubgroupFixture,checkKeyIsolation,checkPairingEdges} from './key-checks.mjs';
import {digestFields,DIGEST_CIRCUIT_ID} from '../src/header-digest.mjs';
import {checkFixedBaseArithmetic} from './fixed-base-checks.mjs';
import {checkBinaryTransport} from './binary-checks.mjs';
export const MODES=['baseline','prepared','prepared-single','three-term','three-term-single','three-term-fixed'];
export async function checkFixtures(manifest) {
  const results=[];
  if(manifest.schema!=='tiliplex.groth16.fixtures.v1'||manifest.protocolCircuit!==false)throw Error('Unexpected manifest');
  if(!Array.isArray(manifest.sets)||manifest.sets.length!==COUNTS.length||
    COUNTS.some(c=>manifest.sets.filter(s=>s.count===c).length!==1))throw Error('All five unique fixture sets are required');
  checkG2SubgroupFixture();
  console.log('Checking real BLS pairing edge cases, including a zero public-input accumulator…');
  const equationEdges=await checkPairingEdges(MODES);
  results.push({equationEdges});
  for(const e of manifest.sets){
    if(e.file!==`inputs-${e.count}.json`)throw Error('Unexpected fixture filename');
    const b=await readFile('fixtures/'+e.file);
    if(b.length!==e.bytes||createHash('sha256').update(b).digest('hex')!==e.sha256)throw Error('Fixture integrity error');
    const f=JSON.parse(b);
    if(f.count!==e.count||f.packets.length!==16)throw Error('Fixture count mismatch');
    const baseline=await createVerifier(f.vk,f.count,'baseline');
    results.push({publicInputs:f.count,fixedBaseArithmetic:await checkFixedBaseArithmetic(f.vk,f.count)});
    const baselineChecks=await runCorrectness(baseline,f.packets);
    results.push({publicInputs:f.count,mode:'baseline',passed:baselineChecks.length});
    for(const mode of MODES.slice(1)){
      console.log(`Checking ${f.count} public inputs / ${mode}…`);
      const candidate=await createVerifier(f.vk,f.count,mode);
      try{
        const correctness=await runCorrectness(candidate,f.packets);
        const differential=await runDifferential(baseline,candidate,f.packets);
        const diagnostic=await profileFixtures(candidate,f.packets);
        const binary=await checkBinaryTransport(baseline,candidate,f.packets,f.count);
        results.push({publicInputs:f.count,mode,passed:correctness.length,differential,diagnostic,binary});
      }finally{await candidate.close?.();}
    }
    if(f.count===1){console.log('Checking malformed keys, wrong keys and key-isolation…');results.push({keyChecks:await checkKeyIsolation(f,MODES)});}
    console.log(JSON.stringify({publicInputs:f.count,correctnessPerMode:baselineChecks.length,modes:MODES.length,differentialCasesPerCandidate:baselineChecks.length+3+f.count,scope:'Actual valid/invalid crypto and reference agreement, not throughput qualification'}));
  }
  if(manifest.digest){
    const e=manifest.digest;
    if(e.circuitId!==DIGEST_CIRCUIT_ID||e.count!==2||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(e.file))throw Error('Unrecognized digest fixture version');
    const bytes=await readFile('fixtures/'+e.file);
    if(bytes.length!==e.bytes||createHash('sha256').update(bytes).digest('hex')!==e.sha256)throw Error('Digest fixture integrity error');
    const f=JSON.parse(bytes);
    if(f.schema!=='tiliplex.groth16.digest-fixtures.v1'||f.circuitId!==DIGEST_CIRCUIT_ID||f.count!==2||f.headerBytes!==64||f.vk.nPublic!==2||f.packets?.length!==16)throw Error('Digest fixture shape error');
    for(const json of f.packets){
      const p=JSON.parse(json),expected=await digestFields(p.header);
      if(p.publicSignals?.[0]!==expected[0]||p.publicSignals?.[1]!==expected[1])throw Error('Proof statement does not match the complete header SHA-256 digest');
    }
    const reference=await createVerifier(f.vk,2,'baseline');
    results.push({publicInputs:2,fixedBaseArithmetic:await checkFixedBaseArithmetic(f.vk,2)});
    results.push({circuitId:DIGEST_CIRCUIT_ID,publicInputs:2,mode:'baseline',passed:(await runCorrectness(reference,f.packets)).length});
    for(const mode of MODES.slice(1)){
      console.log(`Checking digest circuit / ${mode}…`);
      const candidate=await createVerifier(f.vk,2,mode);
      try{
        const correctness=await runCorrectness(candidate,f.packets),differential=await runDifferential(reference,candidate,f.packets);
        const diagnostic=await profileFixtures(candidate,f.packets);
        const binary=await checkBinaryTransport(reference,candidate,f.packets,2);
        results.push({circuitId:DIGEST_CIRCUIT_ID,publicInputs:2,mode,passed:correctness.length,differential,diagnostic,binary,preparation:candidate.preparation});
        console.log(JSON.stringify({publicInputs:2,mode,diagnosticMeans:diagnostic.means,scope:'Separate short host profile; not iPhone timing'}));
      }
      finally{await candidate.close?.();}
    }
    results.push({publicInputs:2,keyChecks:await checkKeyIsolation(f,MODES)});
  }
  return results;
}
