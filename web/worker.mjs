let busy=false,stopped=false,waiter;
const emit=(type,body)=>postMessage({type,...body,sentAtEpochMs:performance.timeOrigin+performance.now()});
emit('ready',{version:'binary-events-lab-v8'});
async function loadModule(path){
  try{return await import(path);}catch(e){throw Error(`Cannot import ${path}: ${e?.message??e}. Check this file and its imports in the served project.`);}
}
async function json(url){const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error('Cannot load '+url+' (HTTP '+r.status+'). Preserve existing fixtures. If the manifest is missing, use npm run recover:fixtures; otherwise check the server path.');return r.json();}
onmessage=async({data})=>{
  if(data?.type==='abort'){stopped=true;waiter?.wake();return;}
  if(data?.type!=='start'||busy)return;
  busy=true;stopped=false;
  try{
    const {runLoad,validateConfig}=await loadModule('../src/load.mjs');
    const {runCorrectness}=await loadModule('../src/correctness.mjs');
    const {runDifferential,profileFixtures}=await loadModule('../src/differential.mjs');
    const {decodeBinaryFixtureSet,binaryPacketToJson,packetBytes}=await loadModule('../src/binary.mjs');
    const {createDeadlineWaiter}=await loadModule('../src/events.mjs');
    waiter=createDeadlineWaiter();
    const config=validateConfig(data.config),initStart=performance.now();
    const manifest=await json('../fixtures/manifest.json');
    if(manifest.optimizationBuild?.version!==8)throw Error('Version 0.6.0 verifier not built. Run npm run build:verifier with the existing fixtures. Do not regenerate them.');
    if(manifest.schema!=='tiliplex.groth16.fixtures.v1'||manifest.protocolCircuit!==false)throw Error('Unexpected fixture manifest');
    const digestMode=config.publicInputCount===2;
    const entry=digestMode?manifest.digest:manifest.sets.find(s=>s.count===config.publicInputCount);
    if(!entry||(digestMode?!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(entry.file):entry.file!==`inputs-${config.publicInputCount}.json`))throw Error(digestMode?'Missing corrected digest v2 fixtures. Run npm run prepare:digest first.':'Missing input-count fixture');
    const binaryMode=config.wireFormat==='binary',wireEntry=binaryMode?entry.binary:entry;
    if(!wireEntry||binaryMode&&!/^binary-v1-[0-9a-f]{16}\.bin$/.test(wireEntry.file))throw Error('Binary fixtures missing. Build the verifier using the existing JSON fixtures.');
    const response=await fetch('../fixtures/'+wireEntry.file,{cache:'no-store'});
    if(!response.ok)throw Error('Fixture fetch failed');
    const bytes=await response.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==wireEntry.sha256||bytes.byteLength!==wireEntry.bytes)throw Error('Fixture hash/length mismatch');
    const set=binaryMode?decodeBinaryFixtureSet(bytes,config.publicInputCount):JSON.parse(new TextDecoder().decode(bytes));
    if(set.count!==config.publicInputCount||set.packets.length!==16)throw Error('Fixture shape mismatch');
    const jsonPackets=binaryMode?set.packets.map(p=>binaryPacketToJson(p,set.count)):set.packets;
    emit('status',{message:'Loading cryptographic bundle…'});
    const {createVerifier,VERIFIER_BUILD_VERSION}=await loadModule('../vendor/crypto.mjs?build='+encodeURIComponent(manifest.bundleSha256));
    if(typeof createVerifier!=='function'||VERIFIER_BUILD_VERSION!==8)throw Error('Stale verifier bundle. Rebuild with npm run build:verifier and reload.');
    const mode=config.backend??'baseline';
    emit('status',{message:'Initializing cryptographic engine…'});
    const verifier=await createVerifier(set.vk,set.count,mode),initializationMs=performance.now()-initStart;
    emit('status',{message:'Checking actual valid proofs and deliberate invalid mutations…'});
    const correctStart=performance.now(),correctness=await runCorrectness(verifier,jsonPackets),correctnessElapsedMs=performance.now()-correctStart;
    let differential=null;
    if(mode!=='baseline'){
      emit('status',{message:'Cross-checking this candidate against the original verifier…'});
      const reference=await createVerifier(set.vk,set.count,'baseline');
      differential=await runDifferential(reference,verifier,jsonPackets);
    }
    let wireCorrectness=null;
    if(binaryMode){
      let checked=0;
      for(const packet of set.packets){if(!await verifier.verify(packet))throw Error('Valid binary proof rejected');checked++;}
      for(const offset of [0,4,5,6,7,8,10,12,16,400,set.packets[0].length-1]){
        const packet=new Uint8Array(set.packets[0]);packet[offset]^=1;
        if(await verifier.verify(packet))throw Error('Changed binary proof accepted');checked++;
      }
      wireCorrectness={checked,passed:checked,scope:'Binary fixtures and deliberate byte mutations'};
    }
    const diagnostic=await profileFixtures(verifier,set.packets);
    if(stopped){emit('result',{result:{status:'aborted',aborted:true,reason:'Stopped during initialization',correctness}});return;}
    emit('status',{message:'Running the scheduled proof stream. Keep this page visible.'});
    const result=await runLoad({config,verify:s=>verifier.verify(s),packets:set.packets,sleep:ms=>waiter.sleep(ms),cancelled:()=>stopped,progress:metrics=>emit('progress',{metrics})});
    result.backend=verifier.backend;result.initializationMs=initializationMs;result.correctness=correctness;
    result.differential=differential;result.stageProfile=diagnostic;result.preparation=verifier.preparation??null;
    result.correctnessElapsedMs=correctnessElapsedMs;result.fixtureSha256=entry.sha256;result.bundleSha256=manifest.bundleSha256;
    result.wireCorrectness=wireCorrectness;
    result.wire={format:config.wireFormat??'json',fixtureSha256:hash,fixtureBytes:wireEntry.bytes,packetBytes:set.packets.map(packetBytes),jsonPacketBytes:jsonPackets.map(packetBytes),proofCoordinates:'uncompressed affine',transferredDuringLoad:false,scope:'Worker-local fixture stream; production network and transfer savings are not measured'};
    result.fixtureDiversity={distinctProofs:16,cycling:true,verificationResultCaching:false,publicValues:digestMode?'SHA-256 of complete 64-byte lab headers':'Random full-width scalar-field square outputs'};
    result.circuitId=digestMode?set.circuitId:'tiliplex.lab.squares.v1';
    result.labVersion='0.6.0';
    result.protocolCapabilities={jointOrderExec:false,requiredJointCircuit:'Missing ORDER and EXEC transition circuits and their conjunction; lab hash proof is not eligible',normalJointChecksPerSecond:null};
    result.timingBoundary={included:(binaryMode?'Canonical binary decoding, ':'Packet JSON parsing, ')+(digestMode?'complete-header SHA-256 and public digest binding, ':'')+'canonical field/shape checks, proof curve/subgroup checks, public-input MSM and '+(verifier.preparation?.pairingTerms===3?'three-term prepared':'four-term')+' pairing verification',excluded:'Fixture download, module initialization, fixed-key preparation/validation, preflight/differential tests and separate stage profile',fixedKeyPreparation:mode==='baseline'?'snarkjs internal repeated preparation is included':'fixed-key parse, IC packing, fixed GT/G2 preparation, and (for fixed-base mode) lookup-table construction moved to initialization; no proof-result caching',cpuTimeMeasured:false};
    emit('result',{result});
  }catch(e){emit('error',{message:String(e?.message??e),result:{status:'blocked',qualification:{fullValidatorQualified:false,iphoneQualified:false,cpuBudgetQualified:false}}});}
  finally{waiter?.close();waiter=null;busy=false;}
};
