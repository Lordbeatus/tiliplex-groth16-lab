import {prepareResearchVerifier} from './pairing-v15-verifier.mjs';
import {prepareResearchVerifier as prepareParent} from '../research-v14/pairing-v14-verifier.mjs';
import {prepareResearchVerifier as prepareV8} from '../research-v8/research-verifier.mjs';
import {runCorrectness,correctnessCases} from './correctness.mjs';
import {encodeBinaryPacket} from './binary.mjs';
import {encodeResiduePacket,decodeResidueFixtureSet} from './packet.mjs';
import {runLoad,statistics} from './load.mjs';
import {VARIANTS,BUILD_ID,PARENT} from './variants.mjs';
export const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
export function profileIndices(count,phase=0){
 if(!Number.isSafeInteger(count)||count<=0||!Number.isSafeInteger(phase)||phase<0||phase>15)throw Error('Invalid profiling phase');
 return Array.from({length:Math.ceil(count/97)},(_,i)=>(97*i+phase)%count).sort((a,b)=>a-b);
}
export function createSession({send,rootURL=new URL('../../',import.meta.url),fetchAsset=globalThis.fetch.bind(globalThis)}={}){
 let state='new',engine,packets,metadata,runIndex=0;
 const createdAt=performance.now();
 async function bytes(relative){const r=await fetchAsset(new URL(relative,rootURL),{cache:'no-store'});if(!r.ok)throw Error('Could not load '+relative);return r.arrayBuffer();}
 const json=async p=>JSON.parse(new TextDecoder().decode(await bytes(p)));
 async function initialize({variant,release}){
  const preparationStartedAt=performance.now();
  if(state!=='new'||!Object.hasOwn(VARIANTS,variant)||release.version!==15||release.buildId!==BUILD_ID)throw Error('Invalid v15 initialization');state='preparing';
  const fmanifest=await json('fixtures/manifest.json'),entry=fmanifest.digest;
  if(!entry||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(entry.file))throw Error('Existing digest fixture is missing');
  const raw=await bytes('fixtures/'+entry.file),fixtureSha256=await sha(raw),f=JSON.parse(new TextDecoder().decode(raw));
  if(fixtureSha256!==entry.sha256||raw.byteLength!==entry.bytes||fixtureSha256!==release.fixtureSha256)throw Error('Fixture integrity mismatch');
  if(fmanifest.bundleSha256!==release.controlSha256)throw Error('Existing fixture manifest changed');
  const option=VARIANTS[variant];let kernelSha256=null,residueFixture=null,residueBinary=null;
  const encode=option.kernel?encodeResiduePacket:encodeBinaryPacket;
  if(option.kernel){
   const jsonPath='web/research-v15/fixtures/count-2.json',binPath='web/research-v15/fixtures/count-2.bin',jb=await bytes(jsonPath),bb=await bytes(binPath);
   if(await sha(jb)!==release.files[jsonPath]||await sha(bb)!==release.files[binPath])throw Error('Residue fixture integrity mismatch');
   residueFixture=JSON.parse(new TextDecoder().decode(jb));residueBinary=decodeResidueFixtureSet(bb,2);
   if(JSON.stringify(residueFixture.vk)!==JSON.stringify(f.vk)||JSON.stringify(residueBinary.vk)!==JSON.stringify(f.vk)||residueFixture.packets.length!==16)throw Error('Original verifier key changed');
   for(let i=0;i<16;i++){const p=JSON.parse(residueFixture.packets[i]);delete p.residueHint;if(JSON.stringify(p)!==JSON.stringify(JSON.parse(f.packets[i])))throw Error('Original proof fixture changed');const encoded=encodeResiduePacket(residueFixture.packets[i],2);if(encoded.some((x,j)=>x!==residueBinary.packets[i][j]))throw Error('Residue fixture codec mismatch');}
  }
  const testPackets=residueFixture?.packets??f.packets;
  if(variant==='v8-control'){
   const stem='vendor/research-v8/compressed',kernel=await bytes(stem+'.wasm'),km=await json(stem+'.json');kernelSha256=await sha(kernel);
   if(kernelSha256!==km.sha256||kernelSha256!==release.v8Reference.kernelSha256||kernelSha256!==release.referenceFiles[stem+'.wasm'])throw Error('Pinned v8 anchor mismatch');
   engine=await prepareV8(kernel,km,f.vk,2,{shared:true,pointChecks:'wasm'});
  }else if(variant===PARENT){
   const stem='vendor/research-v14/fe-adapter',kernel=await bytes(stem+'.wasm'),km=await json(stem+'.json');kernelSha256=await sha(kernel);
   if(kernelSha256!==km.sha256||kernelSha256!==release.parentReference.kernelSha256||kernelSha256!==release.referenceFiles[stem+'.wasm'])throw Error('Pinned v14 adapter parent mismatch');
   engine=await prepareParent(kernel,km,f.vk,2);
  }else{
   const stem='vendor/research-v15/'+option.kernel,kernel=await bytes(stem+'.wasm'),km=await json(stem+'.json');kernelSha256=await sha(kernel);
   if(km.version!==15||km.variant!==variant||km.buildId!==BUILD_ID||kernelSha256!==km.sha256||kernelSha256!==release.files[stem+'.wasm'])throw Error('V15 kernel integrity mismatch');
   if(JSON.stringify(km.experimentConfiguration)!==JSON.stringify(option.configuration))throw Error('Candidate feature manifest mismatch');
   if(km.features.normalizedFixedLines!==option.normalizedFixedLines||km.features.checkedG2Preparation!==true)throw Error('Unexpected Miller/preparation configuration');
   engine=await prepareResearchVerifier(kernel,km,f.vk,2,option);
  }
  send({type:'status',message:'Checking valid proofs and malformed-proof rejection…'});
  const selfTestStart=performance.now(),correctness=await runCorrectness(engine,testPackets);
  let binaryChecks=0,encoderRejections=0,binaryValidChecks=0;const binaryCases=[];
  for(const c of correctnessCases(testPackets)){
   let packet;try{packet=encode(c.json,2);}catch(error){if(c.expected)throw error;encoderRejections++;binaryCases.push({name:c.name,phase:'encoder',expected:false,rejected:true});continue;}
   const accepted=await engine.verify(packet);if(accepted!==c.expected)throw Error('Binary proof check failed: '+c.name);
   binaryChecks++;binaryValidChecks+=Number(c.expected);binaryCases.push({name:c.name,phase:'verifier',expected:c.expected,accepted,passed:true});
  }
  packets=residueBinary?.packets??f.packets.map(p=>encodeBinaryPacket(p,2));
  const invalid=[];for(const i of [0,4,5,6,7,8,10,12,400,packets[0].length-1]){const p=packets[0].slice();p[i]^=1;invalid.push(p);}
  const field=packets[0].slice();field.fill(255,16,64);invalid.push(field,packets[0].subarray(1),packets[0].subarray(0,-1),new Uint8Array(packets[0].length+1));
  for(const [i,p]of invalid.entries()){if(await engine.verify(p))throw Error('Malformed binary proof accepted');binaryChecks++;binaryCases.push({name:'raw-binary-mutation-'+i,phase:'verifier',expected:false,accepted:false,passed:true});}
  const selfTestFinish=performance.now(),jsonValidChecks=correctness.filter(c=>c.expected).length;
  const selfTestHistory={startedWorkerMs:selfTestStart-createdAt,finishedWorkerMs:selfTestFinish-createdAt,jsonVerifyCalls:correctness.length,binaryVerifyCalls:binaryChecks,encoderRejections,validProofVerifyCalls:jsonValidChecks+binaryValidChecks,invalidProofVerifyCalls:correctness.length-jsonValidChecks+binaryChecks-binaryValidChecks,binaryCases,scope:'Actual verifier calls before timing; these newly allocated workers have already executed correctness tests. No unreported throughput warmup.'};
  metadata={variant,variantConfiguration:VARIANTS[variant],preparationElapsedMs:performance.now()-preparationStartedAt,buildId:BUILD_ID,fixtureSha256,controlSha256:fmanifest.bundleSha256,kernelSha256,transport:{packetBytes:packets[0].length,extraWitnessBytes:option.kernel?864:0,proofsPerSecond:40,producerWorkIncluded:false,originalProofsIdentical:true},correctness,binaryChecks,encoderRejections,selfTestHistory,backend:engine.backend,preparation:engine.preparation};
  state='ready';send({type:'initialized',metadata});
 }
 async function run({mode,durationSeconds,profilePhase=0}){
  if(state!=='ready'||![10,30,120].includes(durationSeconds)||typeof mode!=='string')throw Error('Invalid run request');state='running';
  const selectedIndices=profileIndices(40*durationSeconds,profilePhase),selectedSet=new Set(selectedIndices);
  const blockStartedAt=performance.now(),startedAt=new Date().toISOString();
  const stages=[],latency=[],proofTimeline=[];let ordinal=0;const before=engine.diagnosticState?.();
  const result=await runLoad({config:{targetRate:40,durationSeconds,publicInputCount:2,backend:'three-term-fixed',wireFormat:'binary',scheduler:'event-driven',telemetry:'event-driven',proofWorkload:'lab'},packets,
   verify:async p=>{const i=ordinal++;if(!selectedSet.has(i))return engine.verify(p);const r=await engine.profile(p);stages.push({proofIndex:i,fixtureIndex:i%packets.length,stages:r.stages});return r.accepted;},
   onVerified:r=>{latency.push(r.latencyMs);proofTimeline.push({proofIndex:r.id,fixtureIndex:r.id%packets.length,scheduledArrivalWorkerMs:r.scheduledArrivalTimeMs-createdAt,startWorkerMs:r.startTimeMs-createdAt,finishWorkerMs:r.finishTimeMs-createdAt,serviceMs:r.serviceMs,latencyMs:r.latencyMs});},progress:metrics=>send({type:'progress',mode,variant:metadata.variant,metrics})});
  result.config.backend=engine.backend;result.windows30s=[];
  for(let i=0;i<result.samplesMs.length;i+=1200){const window=result.samplesMs.slice(i,i+1200);result.windows30s.push({startSecond:i/40,completed:window.length,...statistics(window)});}
  result.windows5sScope='Consecutive groups of 200 scheduled arrivals at40/s, allservice samples retained; not completion-time buckets.';result.windows5s=[];for(let i=0;i<result.samplesMs.length;i+=200){const window=result.samplesMs.slice(i,i+200);result.windows5s.push({startSecond:i/40,completed:window.length,...statistics(window)});}
  result.latency={samplesMs:latency,arrivalToCompletion:statistics(latency),deadlineMs:25};
  const runStartWorkerMs=result.timing.startedAtMonotonicMs-createdAt;
  for(const p of proofTimeline){p.startRunMs=p.startWorkerMs-runStartWorkerMs;p.finishRunMs=p.finishWorkerMs-runStartWorkerMs;p.scheduledArrivalRunMs=p.scheduledArrivalWorkerMs-runStartWorkerMs;}
  result.proofTimeline=proofTimeline;result.clock={runStartWorkerMs,runFinishWorkerMs:result.timing.finishedAtMonotonicMs-createdAt,scope:'Monotonic performance clock relative to worker/session creation and run start. Not CPU-frequency or temperature telemetry.'};delete result.timing;
  result.diagnostics={stride:97,profilePhase,profileIndices:selectedIndices,samples:stages,ordinalZeroProfile:stages.find(s=>s.proofIndex===0)??null,before,after:engine.diagnosticState?.(),scope:'Deterministic rotated profile schedule; paired workers use the same phase. Five profiles per 10s block, all profile costs retained. Ordinal zero is reported separately; no samples are discarded.'};
  state='ready';send({type:'finished',run:{mode,variant:metadata.variant,profilePhase,sessionRunIndex:runIndex++,startedAt,workerAgeAtRunMs:blockStartedAt-createdAt,...result}});
 }
 return {async dispatch(message){try{if(message.type==='initialize')await initialize(message);else if(message.type==='run')await run(message);else throw Error('Unknown message');}catch(error){state='failed';send({type:'error',message:String(error.stack??error)});}}};
}
