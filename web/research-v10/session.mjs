import {prepareResearchVerifier} from './pairing-v10-verifier.mjs';
import {prepareResearchVerifier as prepareV9} from '../research-v9/pairing-v9-verifier.mjs';
import {prepareResearchVerifier as prepareV8} from '../research-v8/research-verifier.mjs';
import {runCorrectness,correctnessCases} from './correctness.mjs';
import {encodeBinaryPacket} from './binary.mjs';
import {runLoad,statistics} from './load.mjs';
import {VARIANTS,BUILD_ID} from './variants.mjs';
export const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');

export function createSession({send,rootURL=new URL('../../',import.meta.url),fetchAsset=globalThis.fetch.bind(globalThis)}={}){
 let state='new',engine,packets,metadata,runIndex=0;
 const createdAt=performance.now();
 async function bytes(relative){const r=await fetchAsset(new URL(relative,rootURL),{cache:'no-store'});if(!r.ok)throw Error('Could not load '+relative);return r.arrayBuffer();}
 const json=async p=>JSON.parse(new TextDecoder().decode(await bytes(p)));
 async function initialize({variant,release}){
  const preparationStartedAt=performance.now();
  if(state!=='new'||!Object.hasOwn(VARIANTS,variant)||release.version!==10||release.buildId!==BUILD_ID)throw Error('Invalid v10 initialization');state='preparing';
  const fmanifest=await json('fixtures/manifest.json'),entry=fmanifest.digest;
  if(!entry||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(entry.file))throw Error('Existing digest fixture is missing');
  const raw=await bytes('fixtures/'+entry.file),fixtureSha256=await sha(raw),f=JSON.parse(new TextDecoder().decode(raw));
  if(fixtureSha256!==entry.sha256||raw.byteLength!==entry.bytes||fixtureSha256!==release.fixtureSha256)throw Error('Fixture integrity mismatch');
  if(fmanifest.bundleSha256!==release.controlSha256)throw Error('Existing fixture manifest changed');
  const option=VARIANTS[variant];let kernelSha256=null;
  if(variant==='v8-control'){
    const stem='vendor/research-v8/compressed',kernel=await bytes(stem+'.wasm'),km=await json(stem+'.json');kernelSha256=await sha(kernel);
    if(kernelSha256!==km.sha256||kernelSha256!==release.v8Reference.kernelSha256||kernelSha256!==release.referenceFiles[stem+'.wasm'])throw Error('The pinned v8 control differs from the measured phone verifier');
    engine=await prepareV8(kernel,km,f.vk,2,{shared:true,pointChecks:'wasm'});
  }else if(variant==='pairing'){
    const stem='vendor/research-v9/pairing',kernel=await bytes(stem+'.wasm'),km=await json(stem+'.json');kernelSha256=await sha(kernel);
    if(kernelSha256!==km.sha256||kernelSha256!==release.referenceFiles[stem+'.wasm'])throw Error('Pinned v9 reference mismatch');
    engine=await prepareV9(kernel,km,f.vk,2);
  }else{
    const stem='vendor/research-v10/'+option.kernel,kernel=await bytes(stem+'.wasm'),km=await json(stem+'.json');kernelSha256=await sha(kernel);
    if(km.version!==10||km.variant!==variant||km.buildId!==BUILD_ID||kernelSha256!==km.sha256||kernelSha256!==release.files[stem+'.wasm'])throw Error('V10 kernel integrity mismatch');
    engine=await prepareResearchVerifier(kernel,km,f.vk,2,option);
  }
  send({type:'status',message:'Checking valid proofs and malformed-proof rejection…'});
  const correctness=await runCorrectness(engine,f.packets);
  let binaryChecks=0,encoderRejections=0;
  for(const c of correctnessCases(f.packets)){
    let packet;try{packet=encodeBinaryPacket(c.json,2);}catch(error){if(c.expected)throw error;encoderRejections++;continue;}
    if(await engine.verify(packet)!==c.expected)throw Error('Binary proof check failed: '+c.name);binaryChecks++;
  }
  packets=f.packets.map(p=>encodeBinaryPacket(p,2));
  const invalid=[];for(const i of [0,4,5,6,7,8,10,12,400,packets[0].length-1]){const p=packets[0].slice();p[i]^=1;invalid.push(p);}
  const field=packets[0].slice();field.fill(255,16,64);invalid.push(field,packets[0].subarray(1),packets[0].subarray(0,-1),new Uint8Array(packets[0].length+1));
  for(const p of invalid){if(await engine.verify(p))throw Error('Malformed binary proof accepted');binaryChecks++;}
  metadata={variant,preparationElapsedMs:performance.now()-preparationStartedAt,buildId:BUILD_ID,fixtureSha256,controlSha256:fmanifest.bundleSha256,kernelSha256,correctness,binaryChecks,encoderRejections,backend:engine.backend,preparation:engine.preparation};
  state='ready';send({type:'initialized',metadata});
 }
 async function run({mode,durationSeconds}){
  if(state!=='ready'||![10,30,120].includes(durationSeconds)||typeof mode!=='string')throw Error('Invalid run request');state='running';
  const blockStartedAt=performance.now(),startedAt=new Date().toISOString();
  const stages=[],latency=[];let ordinal=0;const before=engine.diagnosticState?.();
  const result=await runLoad({config:{targetRate:40,durationSeconds,publicInputCount:2,backend:'three-term-fixed',wireFormat:'binary',scheduler:'event-driven',telemetry:'event-driven',proofWorkload:'lab'},packets,
    verify:async p=>{const i=ordinal++;if(i%97!==0)return engine.verify(p);const r=await engine.profile(p);stages.push({proofIndex:i,stages:r.stages});return r.accepted;},
    onVerified:r=>latency.push(r.latencyMs),progress:metrics=>send({type:'progress',mode,variant:metadata.variant,metrics})});
  result.config.backend=engine.backend;result.windows30s=[];
  for(let i=0;i<result.samplesMs.length;i+=1200){const window=result.samplesMs.slice(i,i+1200);result.windows30s.push({startSecond:i/40,completed:window.length,...statistics(window)});}
  result.latency={samplesMs:latency,arrivalToCompletion:statistics(latency),deadlineMs:25};
  result.diagnostics={stride:97,samples:stages,before,after:engine.diagnosticState?.(),scope:'Profiling is included in timed samples. Every proof keeps full validation. No unpaced warmup or discarded samples.'};
  state='ready';
  send({type:'finished',run:{mode,variant:metadata.variant,sessionRunIndex:runIndex++,startedAt,workerAgeAtRunMs:blockStartedAt-createdAt,...result}});
 }
 return {async dispatch(message){try{if(message.type==='initialize')await initialize(message);else if(message.type==='run')await run(message);else throw Error('Unknown message');}catch(error){state='failed';send({type:'error',message:String(error.stack??error)});}}};
}
