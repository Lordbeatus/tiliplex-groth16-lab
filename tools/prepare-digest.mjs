import {mkdir,readFile,writeFile,stat,mkdtemp} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {digestFields,DIGEST_CIRCUIT_ID} from '../src/header-digest.mjs';
import {flattenCircom} from './flatten-circom.mjs';
import {digestPreflight,nativeDigestFields} from './digest-preflight.mjs';
import {fileHash,circuitCapacity,inspectPreparedPtau} from './setup-files.mjs';
import {selectCompiledDigest,stagedSourceHash} from './compiled-digest.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
// Keep the failed v1 circuit/key untouched. Only its curve-specific prepared
// Powers of Tau can be reused; it is not a circuit-specific verification key.
const dir=path.join(root,'.build','digest-two-v2');
const key=path.join(dir,'final.zkey');
const entropy=()=>randomBytes(48).toString('hex');
async function readJson(file) {
  try{return JSON.parse(await readFile(file,'utf8'));}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function writeJson(file,value){await writeFile(file,JSON.stringify(value,null,2)+'\n');}
async function timed(label,operation) {
  const start=performance.now();console.log(`[digest] Starting ${label}`);
  const heartbeat=setInterval(()=>console.log(`[digest] ${label} still running (${Math.round((performance.now()-start)/1000)} s)`),30000);
  try{return await operation();}
  finally{clearInterval(heartbeat);console.log(`[digest] ${label} ended after ${((performance.now()-start)/1000).toFixed(1)} s`);}
}
async function node(script,args,cwd,label) {
  return timed(label,()=>new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[script,...args],{cwd,stdio:'inherit'});
    child.once('error',reject);
    child.once('close',(code,signal)=>code===0?resolve():reject(Error(`${label} failed (${signal??code})`)));
  }));
}
async function cli(pkg,name,args,cwd=dir) {
  const meta=JSON.parse(await readFile(path.join(root,'node_modules',pkg,'package.json'),'utf8'));
  const bin=typeof meta.bin==='string'?meta.bin:meta.bin[name];
  if(!bin)throw Error('Missing CLI '+name);
  return node(path.join(root,'node_modules',pkg,bin),args,cwd,`${name} ${args.slice(0,3).join(' ')}`);
}
async function run() {
  const args=process.argv.slice(2);
  if(args.some(a=>!['--check-only','--reuse-ptau','--resume-preflight'].includes(a)))throw Error('Supported options: --check-only, --reuse-ptau, --resume-preflight');
  await mkdir(dir,{recursive:true});await mkdir('results',{recursive:true});
  const snarkjs=await import('snarkjs');
  console.log('Digest v2: validate compiled artifacts and native SHA-256 BEFORE any setup. Development parameters only.');
  const stagedDirectory=await mkdtemp(path.join(dir,'compile-'));
  const staged=await flattenCircom({libraryRoot:path.join(root,'node_modules','circomlib','circuits'),
    mainSource:path.join(root,'circuits','header-digest.circom'),outputDirectory:stagedDirectory});
  console.log(`[digest] Staged ${staged.dependencyFiles} SHA-256 sources with local includes`);
  const sourceSha256=await stagedSourceHash(stagedDirectory);
  const compiled=await selectCompiledDigest({root,buildDirectory:dir,stagedDirectory,sourceHash:sourceSha256,
    report:await readJson('results/digest-preflight.json'),circuitId:DIGEST_CIRCUIT_ID,
    allowLegacy:args.includes('--resume-preflight'),
    compile:cwd=>cli('circom2','circom2',['header-digest.circom','--r1cs','--wasm','--sym','--prime','bls12381','-o','.'],cwd)});
  const {r1cs,wasm}=compiled;
  const capacity=await circuitCapacity(r1cs);
  const vectors=await timed('witness-only native SHA-256 preflight',()=>digestPreflight({snarkjs,wasm,r1cs,directory:dir}));
  const fingerprint={circuitId:DIGEST_CIRCUIT_ID,r1csSha256:await fileHash(r1cs),wasmSha256:await fileHash(wasm)};
  await writeJson('results/digest-preflight.json',{...fingerprint,sourceSha256,artifactDirectory:path.relative(root,compiled.directory),capacity,vectors,passed:true,scope:'Actual witness outputs and R1CS checks, before setup/proving'});
  if(args.includes('--check-only')) {
    console.log('PREFLIGHT PASS. No Powers of Tau or key generation was run. To continue using the old prepared parameters: npm run prepare:digest -- --reuse-ptau');
    return;
  }
  await import('esbuild');
  const oldManifest=await readFile('fixtures/manifest.json','utf8'),manifest=JSON.parse(oldManifest);
  if(manifest.schema!=='tiliplex.groth16.fixtures.v1'||manifest.protocolCircuit!==false||manifest.sets?.length!==5)throw Error('The five original fixture sets and their manifest are required.');
  const ptau=args.includes('--reuse-ptau')?path.join(root,'.build','digest-two-v1','pot-final.ptau'):path.join(dir,'pot-final.ptau');
  if(!args.includes('--reuse-ptau')) {
    // Never silently restart setup if an existing file is incomplete.
    let exists=true;try{await stat(ptau);}catch(e){if(e.code==='ENOENT')exists=false;else throw e;}
    if(!exists) {
      const power=String(capacity.power);
      console.log(`[digest] Circuit has ${capacity.constraints} constraints; using parameter power ${power}`);
      await cli('snarkjs','snarkjs',['powersoftau','new','bls12-381',power,'pot0.ptau','-v']);
      await cli('snarkjs','snarkjs',['powersoftau','contribute','pot0.ptau','pot1.ptau','--name=lab-development','-e='+entropy(),'-v']);
      await cli('snarkjs','snarkjs',['powersoftau','prepare','phase2','pot1.ptau','pot-final.ptau','-v']);
    }
  }
  console.log('[digest] Reusing prepared parameters read-only: '+ptau);
  const parameters=await inspectPreparedPtau(ptau,capacity.power);
  await cli('snarkjs','snarkjs',['powersoftau','verify',ptau,'-v']);
  parameters.cryptographicallyVerified=true;
  const keyInputs={...fingerprint,ptauSha256:parameters.sha256};
  const keyMarker=path.join(dir,'key-complete.json'),cachedKey=await readJson(keyMarker);
  if(cachedKey&&JSON.stringify(cachedKey.inputs)===JSON.stringify(keyInputs)&&await fileHash(key)===cachedKey.keySha256) {
    console.log('[digest] Reusing hash-matched v2 circuit key; no key regeneration');
  } else {
    console.log('[digest] Generating a NEW key for corrected v2 circuit; old v1 key is not reused');
    await cli('snarkjs','snarkjs',['groth16','setup',r1cs,ptau,'initial.zkey','-v']);
    await cli('snarkjs','snarkjs',['zkey','contribute','initial.zkey','final.zkey','--name=lab-development','-e='+entropy(),'-v']);
    await cli('snarkjs','snarkjs',['zkey','verify',r1cs,ptau,key,'-v']);
    await writeJson(keyMarker,{inputs:keyInputs,keySha256:await fileHash(key)});
  }
  const vk=await snarkjs.zKey.exportVerificationKey(key);
  if(vk.nPublic!==2)throw Error('Digest key must expose exactly two fields');
  const keySha256=await fileHash(key),packetCache=path.join(dir,'proof-packets.json');
  const cachedPackets=await readJson(packetCache);
  const packets=cachedPackets?.keySha256===keySha256?cachedPackets.packets:[];
  const timings=cachedPackets?.keySha256===keySha256?cachedPackets.fullProveMs:[];
  if(!Array.isArray(packets)||packets.length>16||!Array.isArray(timings))throw Error('Invalid local proof checkpoint');
  for(const json of packets) {
    const p=JSON.parse(json),expected=await digestFields(p.header);
    if(JSON.stringify(p.publicSignals)!==JSON.stringify(expected)||!await snarkjs.groth16.verify(vk,expected,p.proof))throw Error('Stored proof checkpoint failed validation');
  }
  for(let j=packets.length;j<16;j++) {
    const header=randomBytes(64),hex=header.toString('hex'),start=performance.now();
    const {proof,publicSignals}=await timed(`proof ${j+1}/16`,()=>snarkjs.groth16.fullProve({header:[...header]},wasm,key));
    const proveMs=performance.now()-start,expected=nativeDigestFields(header);
    if(JSON.stringify(publicSignals)!==JSON.stringify(expected))throw Error('Proven public outputs differ from native SHA-256; refusing fixture publication');
    if(!await snarkjs.groth16.verify(vk,expected,proof))throw Error('Generated proof rejected');
    packets.push(JSON.stringify({header:hex,proof,publicSignals}));timings.push(proveMs);
    await writeJson(packetCache,{keySha256,packets,fullProveMs:timings});
    console.log(`[digest] Proven, verified, and saved ${j+1}/16 headers`);
  }
  const {prepareVerifier}=await import('../src/crypto.mjs');
  const {runCorrectness}=await import('../src/correctness.mjs');
  await runCorrectness(prepareVerifier(vk,2),packets);
  const fixture={schema:'tiliplex.groth16.digest-fixtures.v1',circuitId:DIGEST_CIRCUIT_ID,count:2,headerBytes:64,vk,packets};
  const content=JSON.stringify(fixture,null,2)+'\n',hash=createHash('sha256').update(content).digest('hex');
  const filename=`digest-two-v2-${hash.slice(0,16)}.json`;
  await writeFile(path.join(root,'fixtures',filename),content);
  const next={...manifest,digest:{circuitId:DIGEST_CIRCUIT_ID,count:2,file:filename,sha256:hash,bytes:Buffer.byteLength(content),developmentParameters:true,fixtures:16,scope:'Lab header SHA-256 only; no ORDER/EXEC validity'}};
  delete next.optimizationBuild;delete next.bundleSha256;
  await writeJson('fixtures/manifest.json',next);
  try {await node(path.join(root,'tools','build-verifier.mjs'),[],root,'full real-crypto build gate');}
  catch(e){await writeFile('fixtures/manifest.json',oldManifest);throw e;}
  await writeJson('results/digest-generation.json',{...fingerprint,capacity,parameters,fixtureSha256:hash,proofs:16,fullProveMs:timings,scope:'Fixed lab-header circuit, not producer TPS'});
  console.log('Digest v2 generated and checked. Run npm run serve. Existing control fixtures were preserved.');
}
run().then(()=>process.exit(0)).catch(e=>{console.error('DIGEST BUILD BLOCKED: '+e.message);process.exit(2);});
