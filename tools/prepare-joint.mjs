// Actual R1CS -> development Groth16 setup -> ORDER/EXEC/JOINT proofs. Existing
// header/square circuits, keys, setup and fixture bytes are never regenerated.
import {readFile,writeFile,mkdir,stat,statfs,rename} from 'node:fs/promises';import {spawn} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';import path from 'node:path';
import {compileJoint} from './compile-joint.mjs';import {jointSourceHash} from './joint-source.mjs';import {fileHash,inspectPreparedPtau} from './setup-files.mjs';
import {fixtureWitness} from '../src/joint/model.mjs';import {normalizeWitness,nativeHeader,publicSignals} from '../src/joint/layout.mjs';
import {buildNativeCircuit} from '../src/joint/circuit.mjs';import {R1CS,writeR1CS,writeWitness} from '../src/joint/r1cs.mjs';
import {NATIVE_CIRCUIT_ID,NATIVE_HEADER_BYTES} from '../src/joint/public.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
const json=async p=>{try{return JSON.parse(await readFile(p,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}};
const exists=async p=>{try{return (await stat(p)).isFile();}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const save=async(p,x)=>writeFile(p,JSON.stringify(x,null,2)+'\n');
const entropy=()=>randomBytes(48).toString('hex');
async function timed(label,fn){const start=performance.now();console.log('[native] '+label);const ticker=setInterval(()=>console.log(`[native] ${label}: still working (${Math.round((performance.now()-start)/1000)} s)`),30000);try{return await fn();}finally{clearInterval(ticker);}}
async function cli(args,cwd=root){
  const meta=await json(path.join(root,'node_modules','snarkjs','package.json')),bin=typeof meta?.bin==='string'?meta.bin:meta?.bin?.snarkjs;if(!bin)throw Error('Use the existing installed snarkjs 0.7.6 lab');
  await timed('snarkjs '+args.slice(0,3).join(' '),()=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(root,'node_modules','snarkjs',bin),...args],{cwd,stdio:'inherit'});child.once('error',reject);child.once('close',(code,signal)=>code===0?resolve():reject(Error('snarkjs stopped: '+(signal??code))));}));
}
async function completedOutput(file,make){
  if(await exists(file))return;
  // A failed attempt can leave a .part file; a completed target is installed
  // only after the child succeeds. Existing completed targets are retained.
  const partial=file+'.'+randomBytes(6).toString('hex')+'.part';await make(partial);await rename(partial,file);
}
async function formatGate(snarkjs,dir){
  const file=path.join(dir,'format.r1cs'),constraints=path.join(dir,'format.constraints'),witness=path.join(dir,'format.wtns');
  const b=new R1CS({publicValues:[35n,12n],constraintFile:constraints}),a=b.uint(5n,8,'a'),c=b.uint(7n,8,'c');b.eq(b.mul(a,c),b.public[0]);b.eq(b.add(a,c),b.public[1]);
  writeR1CS(file,constraints,b.finish());writeWitness(witness,b.values);
  if(await snarkjs.wtns.check(file,witness)!==true)throw Error('snarkjs rejected the direct R1CS/WTNS format; no large setup started');
}
async function run(){
  const args=process.argv.slice(2);if(args.some(x=>!/^--authors=(1|4)$/.test(x)&&!/^--fixtures=(1|4|16)$/.test(x)&&x!=='--compile-only'))throw Error('Options: --authors=4 (default) or --authors=1 smoke; --fixtures=1|4|16; --compile-only');
  const authors=Number(args.find(x=>x.startsWith('--authors='))?.split('=')[1]??4),fixtures=Number(args.find(x=>x.startsWith('--fixtures='))?.split('=')[1]??4);
  await mkdir('results',{recursive:true});
  let snarkjs;if(!args.includes('--compile-only')){snarkjs=await import('snarkjs');const gateDir=path.join(root,'.build','native-format-gate');await mkdir(gateDir,{recursive:true});await formatGate(snarkjs,gateDir);}
  const compiled=await compileJoint({root,authors}),c=compiled.configuration,dir=compiled.directory;
  if(args.includes('--compile-only'))return;
  const manifestText=await readFile('fixtures/manifest.json','utf8'),manifest=JSON.parse(manifestText);
  if(manifest.schema!=='tiliplex.groth16.fixtures.v1'||manifest.protocolCircuit!==false||manifest.sets?.length!==5||!manifest.digest)throw Error('The existing prepared lab manifest and digest fixtures are required');
  const r1cs=path.join(dir,'circuit.r1cs'),power=compiled.requiredPower,paramsDir=path.join(root,'.build','native-parameters','bls12-381-power-'+power);await mkdir(paramsDir,{recursive:true});
  const p0=path.join(paramsDir,'pot0.ptau'),p1=path.join(paramsDir,'pot1.ptau'),ptau=path.join(paramsDir,'pot-final.ptau');
  // These are hard lower bounds from the four monomial point arrays, before
  // phase-2 additions, keys, temporary files or witness caches. They deliberately
  // do NOT claim that the displayed lower bound is sufficient disk capacity.
  const monomialMinimum=576n*(1n<<BigInt(power))-96n;let remainingMinimum=0n;
  for(const file of [p0,p1,ptau])if(!await exists(file))remainingMinimum+=monomialMinimum;
  try{const fs=await statfs(paramsDir,{bigint:true}),free=fs.bavail*fs.bsize;console.log(`[native] Free disk ${(Number(free)/2**30).toFixed(1)} GiB; missing parameter files alone need MORE THAN ${(Number(remainingMinimum)/2**30).toFixed(1)} GiB. Keys and temporary files are additional. RAM/runtime are not qualified.`);if(free<remainingMinimum)throw Error('Insufficient free disk even for the parameter-file lower bound; no parameter setup started');}catch(e){if(e.code==='ENOSYS'||e.code==='ENOTSUP')console.log('[native] Disk availability could not be queried; see resource notes.');else throw e;}
  console.log(`[native] REAL bounded circuit: ${compiled.constraints.toLocaleString()} constraints, ${authors} authors, one transfer/output, parameter power ${power}. Development setup only.`);
  await completedOutput(p0,out=>cli(['powersoftau','new','bls12-381',String(power),out,'-v']));
  await completedOutput(p1,out=>cli(['powersoftau','contribute',p0,out,'--name=native-development','-e='+entropy(),'-v']));
  await completedOutput(ptau,out=>cli(['powersoftau','prepare','phase2',p1,out,'-v']));
  const parameters=await inspectPreparedPtau(ptau,power);await cli(['powersoftau','verify',ptau,'-v']);
  const inputs={sourceSha256:compiled.sourceSha256,r1csSha256:compiled.r1csSha256,ptauSha256:parameters.sha256};
  const keyDir=path.join(dir,'key-'+parameters.sha256.slice(0,16));await mkdir(keyDir,{recursive:true});
  const initial=path.join(keyDir,'initial.zkey'),key=path.join(keyDir,'final.zkey'),marker=path.join(keyDir,'key-complete.json'),prior=await json(marker);
  if(!prior||JSON.stringify(prior.inputs)!==JSON.stringify(inputs)||!await exists(key)||await fileHash(key)!==prior.keySha256){
    await completedOutput(initial,out=>cli(['groth16','setup',r1cs,ptau,out,'-v']));
    await completedOutput(key,out=>cli(['zkey','contribute',initial,out,'--name=native-development','-e='+entropy(),'-v']));
    await cli(['zkey','verify',r1cs,ptau,key,'-v']);await save(marker,{inputs,keySha256:await fileHash(key)});
  }
  const vk=await snarkjs.zKey.exportVerificationKey(key);if(vk.nPublic!==2)throw Error('Native key must have exactly two public fields');
  const keySha256=await fileHash(key),cacheFile=path.join(keyDir,'proof-packets.json'),oldCache=await json(cacheFile);
  const cache=oldCache?.keySha256===keySha256&&oldCache?.sourceSha256===compiled.sourceSha256?oldCache:{keySha256,sourceSha256:compiled.sourceSha256,packets:{},timings:{}};
  const packets=[],standalonePairs=[],preflight=[];
  for(let index=0;index<fixtures;index++){
    const base=fixtureWitness(c,index+1),byMode={};
    for(const mode of ['JOINT','ORDER','EXEC']){
      const id=index+':'+mode,w=normalizeWitness(c,base,mode),header=nativeHeader(c,w).header,expected=publicSignals(header).map(String),cached=cache.packets[id];
      if(cached){const p=JSON.parse(cached);if(p.header!==header.toString('hex')||JSON.stringify(p.publicSignals)!==JSON.stringify(expected)||!await snarkjs.groth16.verify(vk,expected,p.proof))throw Error('Cached native proof does not match its exact statement');byMode[mode]=cached;continue;}
      const witness=path.join(dir,mode.toLowerCase()+'-'+index+'.wtns');
      const witnessMarker=witness+'.json',priorWitness=await json(witnessMarker);
      if(index===0&&mode==='JOINT'){
        if(await fileHash(witness)!==compiled.witnessSha256||header.toString('hex')!==compiled.headerHex)throw Error('First native witness checkpoint mismatch');
      }else if(!priorWitness||priorWitness.constraintSha256!==compiled.constraintSha256||priorWitness.headerHex!==header.toString('hex')||!await exists(witness)||await fileHash(witness)!==priorWitness.witnessSha256){
        const result=await timed(`build witness ${index+1}/${fixtures} ${mode}`,()=>buildNativeCircuit(w,{authentication:true,progress:x=>console.log('[native] '+JSON.stringify(x))}));
        if(result.summary.failed.length||result.summary.constraintSha256!==compiled.constraintSha256||result.header.toString('hex')!==header.toString('hex'))throw Error('Witness-dependent constraint structure, header mismatch or invalid transition');
        writeWitness(witness,result.builder.values);await save(witnessMarker,{constraintSha256:compiled.constraintSha256,headerHex:header.toString('hex'),witnessSha256:await fileHash(witness),authenticationConstrained:true});
      }
      if(await timed('snarkjs checks exact serialized '+mode+' witness',()=>snarkjs.wtns.check(r1cs,witness))!==true)throw Error('Native '+mode+' witness failed actual R1CS checks');
      const started=performance.now(),{proof,publicSignals:actual}=await timed(`Groth16 proof ${index+1}/${fixtures} ${mode}`,()=>snarkjs.groth16.prove(key,witness));
      if(JSON.stringify(actual)!==JSON.stringify(expected)||!await snarkjs.groth16.verify(vk,expected,proof))throw Error('Genuine native proof rejected or bound the wrong statement');
      const packet=JSON.stringify({header:header.toString('hex'),proof,publicSignals:actual});cache.packets[id]=packet;cache.timings[id]=performance.now()-started;await save(cacheFile,cache);byMode[mode]=packet;preflight.push({index,mode,constraintsPassed:true,proofVerified:true});
    }
    packets.push(byMode.JOINT);standalonePairs.push([byMode.ORDER,byMode.EXEC]);
  }
  if(await jointSourceHash()!==compiled.sourceSha256)throw Error('Native sources changed during proving; completed artifacts retained, fixture publication stopped');
  const nativeProfile={configurationDigest:c.digest,programId:compiled.sourceSha256,authors,accounts:2,batchLimit:1,historyCapacity:4,pendingCapacity:2,tickets:4,scope:authors===1?'Single-author cryptographic smoke profile':'Four-author bounded OPEN-epoch native correctness profile'};
  const set={schema:'tiliplex.groth16.native-fixtures.v1',circuitId:NATIVE_CIRCUIT_ID,count:2,headerBytes:NATIVE_HEADER_BYTES,programSha256:compiled.sourceSha256,configuration:c.core,nativeProfile,constraintCount:compiled.constraints,vk,packets,standalonePairs,fallbackPackets:standalonePairs[0]};
  const content=JSON.stringify(set,null,2)+'\n',sha256=createHash('sha256').update(content).digest('hex'),file='native-v1-'+sha256.slice(0,16)+'.json';await writeFile(path.join(root,'fixtures',file),content);
  const next={...manifest,native:{circuitId:NATIVE_CIRCUIT_ID,count:2,file,sha256,bytes:Buffer.byteLength(content),fixtures,authors,sourceSha256:compiled.sourceSha256,configurationDigest:c.digest,developmentParameters:true,scope:nativeProfile.scope}};delete next.optimizationBuild;delete next.bundleSha256;
  await save('fixtures/manifest.json',next);
  try{await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(root,'tools','build-verifier.mjs')],{cwd:root,stdio:'inherit'});child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error('Full native verifier build gate failed')));});}
  catch(e){await writeFile('fixtures/manifest.json',manifestText);throw e;}
  await save('results/native-generation.json',{schema:'tiliplex.native-generation.v1',sourceSha256:compiled.sourceSha256,r1csSha256:compiled.r1csSha256,configurationDigest:c.digest,authors,constraints:compiled.constraints,requiredPower:power,fixtures,proofs:fixtures*3,timings:cache.timings,preflight,scope:'Actual bounded native Groth16 proofs; neither high TPS nor full protocol/phone qualification'});
  console.log('[native] Genuine joint and standalone proofs generated, checked and published. Run npm run serve; compare Native separate at 40 checks/s against Native joint at 20, both at 20 application batches/s.');
}
run().then(()=>process.exit(0)).catch(e=>{console.error('NATIVE PROOF PREPARATION STOPPED: '+e.message+'\nExisting completed proof/setup checkpoints are retained. No hash-only substitute was published.');process.exit(2);});
