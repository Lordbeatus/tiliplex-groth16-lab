importScripts('../vendor/mcl-candidate.js?v=4');
onmessage=async()=>{try{
 const {prepareMclVerifier}=await import('./mcl-src/mcl-candidate.mjs?v=4');
 const {runCorrectness}=await import('./mcl-src/correctness.mjs');
 const {runDifferential}=await import('./mcl-src/differential.mjs');
 const {runLoad}=await import('./mcl-src/load.mjs');
 const {createDiagnosticProbe}=await import('./mcl-src/mcl-diagnostics.mjs?v=4');
 const {runUnpacedProbe}=await import('./mcl-src/mcl-pacing-probe.mjs?v=4');
 const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 const manifest=await(await fetch('../fixtures/manifest.json',{cache:'no-store'})).json();
 const e=manifest.digest;
 if(!e||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(e.file))throw Error('Missing existing digest-v2 fixtures');
 const bytes=await(await fetch('../fixtures/'+e.file,{cache:'no-store'})).arrayBuffer(),hash=await sha(bytes);
 if(hash!==e.sha256||bytes.byteLength!==e.bytes)throw Error('Fixture integrity mismatch');
 const f=JSON.parse(new TextDecoder().decode(bytes));
 // Earlier diagnostics recorded the manifest's bundle ID. Record the actual
 // served bytes too, so a stale local bundle cannot masquerade as the same code.
 const bundleBytes=await(await fetch('../vendor/crypto.mjs?build='+manifest.bundleSha256,{cache:'no-store'})).arrayBuffer();
 const actualBundleSha256=await sha(bundleBytes);
 if(actualBundleSha256!==manifest.bundleSha256)throw Error('Existing verifier bundle differs from its manifest; stop and send this error.');
 const adapterSha256=await sha(await(await fetch('./mcl-src/mcl-candidate.mjs?v=4',{cache:'no-store'})).arrayBuffer());
 const {createVerifier}=await import('../vendor/crypto.mjs?build='+manifest.bundleSha256);
 await mcl.init(mcl.BLS12_381);
 const fixed=await createVerifier(f.vk,2,'three-term-fixed');
 const direct=await prepareMclVerifier(mcl,f.vk,2,{directCoordinates:true});
 const refined=await prepareMclVerifier(mcl,f.vk,2,{directCoordinates:true,singleValidation:true});
 const baseline=await createVerifier(f.vk,2,'baseline');
 const checks={};
 for(const [mode,verifier] of [['fixed',fixed],['mcl-direct',direct],['mcl-refined',refined]]){
  postMessage({status:`Checking ${mode}: valid proofs and malformed inputs…`});
  checks[mode]={correctness:await runCorrectness(verifier,f.packets),differential:await runDifferential(baseline,verifier,f.packets)};
 }
 const runs=[],modes=['fixed','mcl-direct','mcl-refined','mcl-refined','mcl-direct','fixed'];
 for(const mode of modes){
  const verifier=mode==='fixed'?fixed:mode==='mcl-direct'?direct:refined;
  const label=`Run ${runs.length+1}/${modes.length}: ${mode}`;
  postMessage({status:label+' · recording warmup…'});
  const before=await runUnpacedProbe(verifier,f.packets,mcl);
  const probe=createDiagnosticProbe(verifier,mcl);
  const result=await runLoad({config:{targetRate:40,durationSeconds:30,publicInputCount:2,backend:'three-term-fixed',wireFormat:'json',scheduler:'event-driven',telemetry:'event-driven',proofWorkload:'lab'},packets:f.packets,verify:p=>probe.verify(p),progress:metrics=>postMessage({status:label+' · paced at 40/s',metrics})});
  result.diagnostics=probe.result();
  result.config.backend=mode==='fixed'?'three-term-fixed':verifier.backend;
  if(result.status!=='completed')throw Error('Incomplete comparison: '+result.reason);
  // Same verifier instance and fixtures. Keep this outside all paced metrics.
  postMessage({status:label+' · recording recovery probe…'});
  const after=await runUnpacedProbe(verifier,f.packets,mcl);
  runs.push({mode,...result,unpacedBefore:before,unpacedAfter:after});
  postMessage({status:`Finished ${mode}: ${result.metrics.meanMs.toFixed(2)} ms paced`,runs});
 }
 direct.close();refined.close();await fixed.close?.();
 postMessage({done:{schema:'tiliplex.mcl-comparison.v4',diagnosticVersion:4,fixtureSha256:hash,baselineBundleSha256:manifest.bundleSha256,actualBundleSha256,adapterSha256,checks,runs,workerEnvironment:{hardwareConcurrency:navigator.hardwareConcurrency,secureContext:isSecureContext,crossOriginIsolated},scope:'Six 30-second JSON runs at 40/s. Each has 64 full back-to-back verifications before and after, recorded separately. Sparse profiles every 19th check. Memory snapshots refer only to MCL. No direct CPU-core, frequency, temperature, battery, GC or JIT measurement. No production throughput qualification.'}});
}catch(e){postMessage({error:String(e.stack??e)});}};
