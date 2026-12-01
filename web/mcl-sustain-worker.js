importScripts('../vendor/mcl-candidate.js?v=5');
let state='new',verifier,mclVerifier,fixedVerifier,fixtures,queue,probe,mode;
let runLoad,createDiagnosticProbe,runUnpacedProbe,createProofQueue,statistics;
let before;
const send=(type,data={})=>postMessage({type,...data});
async function initialize(){
 if(state!=='new')throw Error('Already initialized');state='initializing';
 const {prepareMclVerifier}=await import('./mcl-src/mcl-candidate.mjs?v=5');
 ({runLoad,statistics}=await import('./mcl-src/load.mjs?v=5'));
 ({createDiagnosticProbe}=await import('./mcl-src/mcl-diagnostics.mjs'));
 ({runUnpacedProbe}=await import('./mcl-src/mcl-pacing-probe.mjs'));
 ({createProofQueue}=await import('./mcl-src/message-queue.mjs?v=5'));
 const {runCorrectness}=await import('./mcl-src/correctness.mjs'),{runDifferential}=await import('./mcl-src/differential.mjs'),{encodeBinaryPacket}=await import('./mcl-src/binary.mjs');
 const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 const manifest=await(await fetch('../fixtures/manifest.json',{cache:'no-store'})).json(),e=manifest.digest;
 if(!e||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(e.file))throw Error('Missing digest v2 fixtures');
 const bytes=await(await fetch('../fixtures/'+e.file,{cache:'no-store'})).arrayBuffer(),fixtureSha256=await sha(bytes);
 if(fixtureSha256!==e.sha256||bytes.byteLength!==e.bytes)throw Error('Fixture integrity mismatch');
 const actualBundleSha256=await sha(await(await fetch('../vendor/crypto.mjs?build='+manifest.bundleSha256,{cache:'no-store'})).arrayBuffer());
 if(actualBundleSha256!==manifest.bundleSha256)throw Error('Existing verifier bundle differs from its manifest');
 const adapterSha256=await sha(await(await fetch('./mcl-src/mcl-candidate.mjs?v=5',{cache:'no-store'})).arrayBuffer());
 const f=JSON.parse(new TextDecoder().decode(bytes));fixtures=f.packets;
 const {createVerifier}=await import('../vendor/crypto.mjs?build='+manifest.bundleSha256);
 await mcl.init(mcl.BLS12_381);mclVerifier=await prepareMclVerifier(mcl,f.vk,2,{directCoordinates:true,singleValidation:true});verifier=mclVerifier;fixedVerifier=await createVerifier(f.vk,2,'three-term-fixed');
 send('status',{message:'Checking proofs, malformed inputs and binary transport…'});
 const baseline=await createVerifier(f.vk,2,'baseline'),correctness=await runCorrectness(verifier,fixtures),differential=await runDifferential(baseline,verifier,fixtures);
 const binary=fixtures.map(p=>encodeBinaryPacket(p,2));
 for(const p of binary)if(!await verifier.verify(p))throw Error('Binary preflight rejected');
 const fixedCorrectness=await runCorrectness(fixedVerifier,fixtures);
 state='ready';send('initialized',{packets:{json:fixtures,binary},metadata:{fixtureSha256,actualBundleSha256,adapterSha256,correctness,differential,fixedCorrectness,binaryValidChecks:binary.length,workerEnvironment:{hardwareConcurrency:navigator.hardwareConcurrency,secureContext:isSecureContext,crossOriginIsolated}}});
}
async function begin(m){
 if(state!=='ready'||!['timer','message'].includes(m.kind)||!['json','binary'].includes(m.wireFormat)||![1,2].includes(m.batchSize))throw Error('Invalid begin');
 if(m.kind==='timer'&&(m.batchSize!==1||m.wireFormat!=='json'))throw Error('Invalid timer control');
 mode=m;verifier=m.engine==='fixed'?fixedVerifier:mclVerifier;state='warming';send('status',{message:'Recording pre-run back-to-back checks…'});
 before=await runUnpacedProbe(verifier,fixtures,mcl);
 probe=createDiagnosticProbe(verifier,mcl);
 if(mode.kind==='timer'){
  state='running';const latency=[];
  const result=await runLoad({config:{targetRate:40,durationSeconds:30,publicInputCount:2,backend:'three-term-fixed',wireFormat:'json',scheduler:'event-driven',telemetry:'event-driven',proofWorkload:'lab'},packets:fixtures,verify:p=>probe.verify(p),onVerified:x=>latency.push(x.latencyMs),progress:metrics=>send('progress',{metrics})});
  result.config.backend=verifier.backend;
  result.latency={arrivalToResult:statistics(latency),samplesMs:latency,scope:'Scheduled worker arrival to verifier completion; result-message delivery to UI excluded',deadlineMs:25};
  const diagnostics=probe.result();state='recovery';const after=await runUnpacedProbe(verifier,fixtures,mcl);state='ready';send('finished',{workerResult:result,diagnostics,unpacedBefore:before,unpacedAfter:after});
 }else{
  queue=createProofQueue({verify:p=>probe.verify(p),onResult:r=>send('verified',r),maxPending:64});
  state='running';send('accepting');
 }
}
async function finish(){
 if(state!=='running'||mode.kind!=='message')throw Error('Unexpected finish');state='draining';
 await queue.drain();const counts=queue.metrics();
 if(counts.received!==1200||counts.completed!==1200)throw Error('Missing proof jobs');
 const diagnostics=probe.result();state='recovery';send('status',{message:'Recording post-run back-to-back checks…'});
 const after=await runUnpacedProbe(verifier,fixtures,mcl);state='ready';send('finished',{queue:counts,diagnostics,unpacedBefore:before,unpacedAfter:after});
}
onmessage=async({data})=>{try{
 if(data.type==='initialize')await initialize();
 else if(data.type==='begin')await begin(data.mode);
 else if(data.type==='jobs'){
  if(state!=='running'||mode.kind!=='message')throw Error('Jobs outside active message run');
  if(queue.metrics().received+data.jobs.length>1200)throw Error('Too many jobs');queue.push(data.jobs);
 }else if(data.type==='finish')await finish();
 else throw Error('Unknown worker message');
}catch(e){state='failed';send('error',{message:String(e.stack??e)});}};
