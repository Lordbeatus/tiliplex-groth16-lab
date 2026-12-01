let state='new',control,candidate,packets,runLoad,statistics,metadata;
const send=(type,data={})=>postMessage({type,...data});
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const get=async url=>{const r=await fetch(url,{cache:'no-store'});if(r.ok===false)throw Error('Could not load '+url);return r;};
async function initialize(){
 if(state!=='new')throw Error('Already initialized');state='initializing';
 const release=await(await get('./fused-release.json?v=6')).json();
 if(release.version!==6)throw Error('Install all files from version 6');
 const manifest=await(await get('../fixtures/manifest.json')).json(),entry=manifest.digest;
 if(!entry||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(entry.file))throw Error('Missing existing digest fixtures');
 const raw=await(await get('../fixtures/'+entry.file)).arrayBuffer(),fixtureSha256=await sha(raw);
 if(fixtureSha256!==entry.sha256||raw.byteLength!==entry.bytes)throw Error('Fixture integrity mismatch');
 const actualBundleSha256=await sha(await(await get('../vendor/crypto.mjs?build='+manifest.bundleSha256)).arrayBuffer());
 if(actualBundleSha256!==manifest.bundleSha256)throw Error('Existing control bundle differs from manifest');
 for(const [url,expected] of Object.entries(release.files))if(await sha(await(await get(url+'?v=6')).arrayBuffer())!==expected)throw Error('Version 6 file mismatch: '+url);
 const {prepareFusedVerifier}=await import('./mcl-src/fused-verifier.mjs?v=6');
 const {createVerifier}=await import('../vendor/crypto.mjs?build='+manifest.bundleSha256);
 const {runCorrectness}=await import('./mcl-src/correctness.mjs'),{runDifferential}=await import('./mcl-src/differential.mjs'),{encodeBinaryPacket}=await import('./mcl-src/binary.mjs');
 ({runLoad,statistics}=await import('./mcl-src/load.mjs?v=5'));
 const f=JSON.parse(new TextDecoder().decode(raw));
 const wasm=await(await get('../vendor/fused/fused-bls12381.wasm?v=6')).arrayBuffer();
 const kernel=await(await get('../vendor/fused/fused-bls12381.json?v=6')).json();
 send('status',{message:'Preparing fixed tables and checking real proofs and rejection cases…'});
 candidate=await prepareFusedVerifier(wasm,kernel,f.vk,2);control=await createVerifier(f.vk,2,'three-term-fixed');
 const correctness=await runCorrectness(candidate,f.packets),differential=await runDifferential(control,candidate,f.packets);
 packets=f.packets.map(p=>encodeBinaryPacket(p,2));
 for(const p of packets)if(!await candidate.verify(p)||!await control.verify(p))throw Error('Binary proof rejected');
 // Negative binary checks run on the physical device before any timing run.
 const invalid=[];for(const offset of [0,4,5,6,7,8,10,12,400,495]){const b=new Uint8Array(packets[0]);b[offset]^=1;invalid.push(b);}
 const badField=new Uint8Array(packets[0]);badField.fill(255,16,64);invalid.push(badField,packets[0].subarray(0,-1));
 for(const p of invalid)if(await candidate.verify(p))throw Error('Malformed binary proof accepted');
 metadata={fixtureSha256,actualBundleSha256,kernelSha256:await sha(wasm),release,correctness,differential,
   binaryValidChecks:packets.length,binaryInvalidChecks:invalid.length,kernel,preparation:candidate.preparation,
   workerEnvironment:{hardwareConcurrency:navigator.hardwareConcurrency,secureContext:isSecureContext,crossOriginIsolated}};
 state='ready';send('initialized',{metadata});
}
async function run(index){
 const modes=[{id:'existing-fixed-before',duration:30,engine:control},{id:'fused-fixed-candidate',duration:120,engine:candidate},{id:'existing-fixed-after',duration:30,engine:control}];
 if(state!=='ready'||!Number.isInteger(index)||!modes[index])throw Error('Invalid run request');state='running';
 const mode=modes[index],stages=[],latency=[];let ordinal=0;
 const result=await runLoad({config:{targetRate:40,durationSeconds:mode.duration,publicInputCount:2,backend:'three-term-fixed',wireFormat:'binary',scheduler:'event-driven',telemetry:'event-driven',proofWorkload:'lab'},packets,
   verify:async p=>{const i=ordinal++;if(i%97!==0)return mode.engine.verify(p);const r=await mode.engine.profile(p);stages.push({proofIndex:i,stages:r.stages});return r.accepted;},
   onVerified:r=>latency.push(r.latencyMs),progress:metrics=>send('progress',{mode:mode.id,metrics})});
 result.config.backend=mode.engine.backend;
 const windows=[];for(let start=0;start<result.samplesMs.length;start+=1200){const samples=result.samplesMs.slice(start,start+1200);windows.push({startSecond:start/40,completed:samples.length,...statistics(samples)});}
 result.windows30s=windows;result.diagnostics={stride:97,samples:stages,scope:'Stage-clock overhead included in timed verification; no unpaced probes'};
 result.latency={arrivalToWorkerCompletion:statistics(latency),samplesMs:latency,deadlineMs:25};
 state='ready';send('finished',{run:{mode:mode.id,...result}});
}
onmessage=async({data})=>{try{if(data.type==='initialize')await initialize();else if(data.type==='run')await run(data.index);else throw Error('Unknown message');}catch(error){state='failed';send('error',{message:String(error.stack??error)});}};
