import {prepareFusedVerifier} from './fused-verifier.mjs?v=6';
import {runCorrectness} from './correctness.mjs';
import {runDifferential} from './differential.mjs';
import {encodeBinaryPacket} from './binary.mjs';
import {runLoad,statistics} from './load.mjs?v=5';

const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const mathStages=['wasmEncodingMs','subgroupChecksMs','publicInputMsmMs','pointPreparationMs','millerLoopMs','finalExponentiationMs'];

// The page and worker use this SAME module and unchanged v6 WASM bytes.
// Dependency hooks are for the Node integration harness only. The browser
// adapters use the defaults and verify the existing reference bundle's hash.
export function createPlacementSession({send,baseURL=new URL('../',import.meta.url),fetchAsset=globalThis.fetch.bind(globalThis),loadReference=url=>import(url)}={}) {
 let state='new',stopped=false,control,candidate,packets;
 const get=async relative=>{const r=await fetchAsset(new URL(relative,baseURL).href,{cache:'no-store'});if(r.ok===false)throw Error('Could not load '+relative);return r;};
 async function initialize(){
  if(state!=='new'||stopped)throw Error('Session already initialized or stopped');state='initializing';
  const release=await(await get('./placement-release.json?v=7')).json();
  if(release.version!==7)throw Error('Install all files from version 7');
  for(const [url,expected] of Object.entries(release.files))if(await sha(await(await get(url+'?v=7')).arrayBuffer())!==expected)throw Error('Version 7 file mismatch: '+url);
  const manifest=await(await get('../fixtures/manifest.json')).json(),entry=manifest.digest;
  if(!entry||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(entry.file))throw Error('Missing existing digest fixtures');
  const raw=await(await get('../fixtures/'+entry.file)).arrayBuffer(),fixtureSha256=await sha(raw);
  if(fixtureSha256!==entry.sha256||raw.byteLength!==entry.bytes)throw Error('Fixture integrity mismatch');
  const referenceURL=new URL('../vendor/crypto.mjs?build='+manifest.bundleSha256,baseURL).href;
  const actualBundleSha256=await sha(await(await get(referenceURL)).arrayBuffer());
  if(actualBundleSha256!==manifest.bundleSha256)throw Error('Existing control bundle differs from manifest');
  const {createVerifier}=await loadReference(referenceURL),f=JSON.parse(new TextDecoder().decode(raw));
  const wasm=await(await get('../vendor/fused/fused-bls12381.wasm?v=6')).arrayBuffer();
  const kernel=await(await get('../vendor/fused/fused-bls12381.json?v=6')).json();
  send({type:'status',message:'Checking the same verifier and real proof fixtures in both locations…'});
  candidate=await prepareFusedVerifier(wasm,kernel,f.vk,2);control=await createVerifier(f.vk,2,'three-term-fixed');
  const correctness=await runCorrectness(candidate,f.packets),differential=await runDifferential(control,candidate,f.packets);
  packets=f.packets.map(p=>encodeBinaryPacket(p,2));
  for(const p of packets)if(!await candidate.verify(p)||!await control.verify(p))throw Error('Binary proof rejected');
  const invalid=[];for(const offset of [0,4,5,6,7,8,10,12,400,495]){const b=new Uint8Array(packets[0]);b[offset]^=1;invalid.push(b);}
  const badField=new Uint8Array(packets[0]);badField.fill(255,16,64);invalid.push(badField,packets[0].subarray(0,-1));
  for(const p of invalid)if(await candidate.verify(p))throw Error('Malformed binary proof accepted');
  if(stopped)throw Error('Stopped during preparation');
  state='ready';send({type:'initialized',metadata:{fixtureSha256,actualBundleSha256,kernelSha256:await sha(wasm),release,
   correctness,differential,binaryValidChecks:packets.length,binaryInvalidChecks:invalid.length,kernel,preparation:candidate.preparation,
   executionEnvironment:{documentPresent:typeof document!=='undefined',hardwareConcurrency:navigator.hardwareConcurrency,
    secureContext:globalThis.isSecureContext,crossOriginIsolated:globalThis.crossOriginIsolated}}});
 }
 async function run({mode,engine:engineName='candidate',durationSeconds=30}){
  if(state!=='ready'||stopped||!['candidate','control'].includes(engineName)||![30,120].includes(durationSeconds)||typeof mode!=='string')throw Error('Invalid run request');
  state='running';const engine=engineName==='candidate'?candidate:control,stages=[],latency=[],longTasks=[];let ordinal=0,observer;
  const longTasksSupported=typeof document!=='undefined'&&globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')===true;
  if(longTasksSupported){observer=new PerformanceObserver(list=>{for(const e of list.getEntries())longTasks.push({startTime:e.startTime,duration:e.duration});});observer.observe({type:'longtask'});}
  let result;
  try {
   result=await runLoad({config:{targetRate:40,durationSeconds,publicInputCount:2,backend:'three-term-fixed',wireFormat:'binary',scheduler:'event-driven',telemetry:'event-driven',proofWorkload:'lab'},packets,
    cancelled:()=>stopped,verify:async p=>{const i=ordinal++;if(i%97!==0)return engine.verify(p);const r=await engine.profile(p);stages.push({proofIndex:i,stages:r.stages});return r.accepted;},
    onVerified:r=>latency.push(r.latencyMs),progress:metrics=>send({type:'progress',mode,metrics})});
  }finally{if(observer){for(const e of observer.takeRecords())longTasks.push({startTime:e.startTime,duration:e.duration});observer.disconnect();}}
  result.config.backend=engine.backend;
  const windows=[];for(let start=0;start<result.samplesMs.length;start+=1200){const samples=result.samplesMs.slice(start,start+1200);windows.push({startSecond:start/40,completed:samples.length,...statistics(samples)});}
  result.windows30s=windows;result.diagnostics={stride:97,samples:stages,scope:'Same profiling in both locations; overhead stays in the timed samples. No unpaced probes.'};
  result.latency={arrivalToCompletion:statistics(latency),samplesMs:latency,deadlineMs:25};
  result.pageBlocking={applicable:typeof document!=='undefined',longTasksSupported,longTasks,
   sampledSynchronousMathMs:engineName==='candidate'?statistics(stages.map(s=>mathStages.reduce((n,k)=>n+s.stages[k],0))):null,
   scope:'Candidate math stages execute synchronously after header hashing. Samples estimate page-blocking spans only on the main thread; not a frame-rate or input-latency qualification. Long Tasks, if supported, only reports tasks of at least 50 ms.'};
  state=stopped?'stopped':'ready';send({type:'finished',run:{mode,engine:engineName,...result}});
 }
 return {
  async dispatch(data){try{if(data.type==='initialize')await initialize();else if(data.type==='run')await run(data);else throw Error('Unknown request');}
   catch(error){state='failed';send({type:'error',message:String(error.stack??error)});}},
  stop(){stopped=true;candidate?.close();void control?.close();}
 };
}
