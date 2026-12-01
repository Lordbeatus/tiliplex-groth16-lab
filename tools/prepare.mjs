import { mkdir, readFile, writeFile, rm, copyFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { COUNTS, FR } from '../src/encoding.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const build=path.join(root,'.build'), fixtures=path.join(root,'fixtures');
await mkdir(build,{recursive:true});await mkdir(fixtures,{recursive:true});await mkdir('vendor',{recursive:true});
await rm(path.join(fixtures,'manifest.json'),{force:true}); // Failed generation must not advertise readiness.
let snarkjs, esbuild;
try { snarkjs=await import('snarkjs');esbuild=await import('esbuild');await import('@noble/curves/bls12-381'); }
catch(e) { console.error('Real cryptographic dependencies are missing. Run npm install, then npm run prepare:lab. No fixtures were fabricated.\n'+e.message);process.exit(2); }
function sampleScalar() { while(true){const x=BigInt('0x'+randomBytes(32).toString('hex')); if(x>0n&&x<FR)return x.toString();} }
async function cli(pkg, name, args, workingDirectory=root) {
  const dir=path.join(root,'node_modules',pkg);
  const meta=JSON.parse(await readFile(path.join(dir,'package.json'),'utf8'));
  const bin=typeof meta.bin==='string'?meta.bin:meta.bin[name];
  if(!bin)throw Error('Missing CLI '+name);
  await runNode(path.join(dir,bin),args,workingDirectory,`${name} ${args.slice(0,3).join(' ')}`);
}
async function runNode(script,args,workingDirectory,label) {
  const start=performance.now();
  console.log(`[prepare] Starting ${label}`);
  await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[script,...args],{cwd:workingDirectory,stdio:'inherit'});
    const heartbeat=setInterval(()=>console.log(`[prepare] ${label} still running (${Math.round((performance.now()-start)/1000)} s); press Ctrl+C to stop`),30000);
    const finish=(error)=>{clearInterval(heartbeat);error?reject(error):resolve();};
    child.once('error',error=>finish(error));
    child.once('close',(code,signal)=>{
      if(code===0)finish();
      else finish(Error(`${label} stopped with ${signal?`signal ${signal}`:`exit code ${code}`} after ${Math.round((performance.now()-start)/1000)} s`));
    });
  });
  console.log(`[prepare] Finished ${label} in ${Math.round((performance.now()-start)/1000)} s`);
}
const entropy=()=>randomBytes(48).toString('hex');
console.log('Creating disposable development parameters. These are never production ceremony parameters.');
await cli('snarkjs','snarkjs',['powersoftau','new','bls12-381','10',path.join(build,'pot0.ptau')]);
await cli('snarkjs','snarkjs',['powersoftau','contribute',path.join(build,'pot0.ptau'),path.join(build,'pot1.ptau'),'--name=local-development','-e='+entropy()]);
await cli('snarkjs','snarkjs',['powersoftau','prepare','phase2',path.join(build,'pot1.ptau'),path.join(build,'pot-final.ptau')]);
const manifest={schema:'tiliplex.groth16.fixtures.v1',curve:'bls12381',generatedAt:new Date().toISOString(),developmentParameters:true,
  protocolCircuit:false,fixturesPerCount:16,dependencies:{snarkjs:'0.7.6',nobleCurves:'1.9.7',circom2:'0.2.22',esbuild:'0.25.10'},sets:[]};
const timings=[];
for(const count of COUNTS){
  const label='inputs-'+count,dir=path.join(build,label);await mkdir(dir,{recursive:true});
  const circuit='pragma circom 2.1.6;\ntemplate Squares(N) {\nsignal input x[N];\nsignal output y[N];\nfor (var i=0;i<N;i++) { y[i] <== x[i]*x[i]; }\n}\ncomponent main = Squares('+count+');\n';
  await writeFile(path.join(dir,'circuit.circom'),circuit);
  // circom2 runs its compiler in WASI. Use its output directory as the process
  // working directory, so neither its input nor -o has a Windows drive letter.
  await cli('circom2','circom2',['circuit.circom','--r1cs','--wasm','--sym','--prime','bls12381','-o','.'],dir);
  await cli('snarkjs','snarkjs',['groth16','setup',path.join(dir,'circuit.r1cs'),path.join(build,'pot-final.ptau'),path.join(dir,'initial.zkey')]);
  await cli('snarkjs','snarkjs',['zkey','contribute',path.join(dir,'initial.zkey'),path.join(dir,'final.zkey'),'--name=local-development','-e='+entropy()]);
  const vk=await snarkjs.zKey.exportVerificationKey(path.join(dir,'final.zkey'));
  if(vk.nPublic!==count)throw Error('Compiler did not emit expected public count');
  const packets=[];
  for(let j=0;j<16;j++){
    const input={x:Array.from({length:count},sampleScalar)}, t=performance.now();
    const {proof,publicSignals}=await snarkjs.groth16.fullProve(input,path.join(dir,'circuit_js','circuit.wasm'),path.join(dir,'final.zkey'));
    const ms=performance.now()-t;
    if(!(await snarkjs.groth16.verify(vk,publicSignals,proof)))throw Error('Generated proof rejected');
    packets.push(JSON.stringify({proof,publicSignals}));timings.push({count,sample:j,fullProveMs:ms});
  }
  const {prepareVerifier}=await import('../src/crypto.mjs');
  const {runCorrectness}=await import('../src/correctness.mjs');
  const correctness=await runCorrectness(prepareVerifier(vk,count),packets);
  const bytes=JSON.stringify({schema:manifest.schema,count,vk,packets,correctness},null,2)+'\n';
  const file=label+'.json';await writeFile(path.join(fixtures,file),bytes);
  manifest.sets.push({count,file,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:Buffer.byteLength(bytes)});
  console.log('Generated and checked '+packets.length+' actual proofs for '+count+' public inputs.');
}
manifest.buildNode=process.version;
const lock=await readFile('package-lock.json');manifest.packageLockSha256=createHash('sha256').update(lock).digest('hex');
await mkdir('results',{recursive:true});
await writeFile('results/fixture-generation.json',JSON.stringify({scope:'Small synthetic Squares circuits only; not Tiliplex producer capacity',timings,generatedAt:manifest.generatedAt},null,2)+'\n');
await writeFile('fixtures/manifest.json',JSON.stringify(manifest,null,2)+'\n');
await runNode('tools/build-verifier.mjs',[],root,'build-verifier');
console.log('Prepared and candidate modes checked. Run npm run serve. Host the static project via HTTPS for physical iPhone runs.');
process.exit(0);
