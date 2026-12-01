import {readFile,writeFile,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {COUNTS} from '../src/encoding.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifestPath=path.join(root,'fixtures','manifest.json');
let wroteProvisionalManifest=false;

try {
  try {
    await readFile(manifestPath);
    throw Error('fixtures/manifest.json already exists. Use npm run build:verifier with that manifest; recovery is only for a missing manifest.');
  } catch(error) { if(error.code!=='ENOENT')throw error; }
  const sets=[];
  for(const count of COUNTS) {
    const file=`inputs-${count}.json`;
    let bytes;
    try { bytes=await readFile(path.join(root,'fixtures',file)); }
    catch { throw Error(`Missing ${file}. Restore the complete fixture set from a previous successful run; recovery cannot make proofs or a missing WASM circuit.`); }
    const fixture=JSON.parse(bytes);
    if(fixture.schema!=='tiliplex.groth16.fixtures.v1'||fixture.count!==count||
       !Array.isArray(fixture.packets)||fixture.packets.length!==16||
       !fixture.vk||fixture.vk.nPublic!==count)
      throw Error(`Invalid ${file}: wrong schema, count, key or number of proofs.`);
    sets.push({count,file,sha256:sha256(bytes),bytes:bytes.length});
  }
  const manifest={schema:'tiliplex.groth16.fixtures.v1',curve:'bls12381',
    recoveredAt:new Date().toISOString(),developmentParameters:true,protocolCircuit:false,
    fixturesPerCount:16,
    dependencies:{snarkjs:'0.7.6',nobleCurves:'1.9.7',circom2:'0.2.22',esbuild:'0.25.10'},
    sets,packageLockSha256:sha256(await readFile(path.join(root,'package-lock.json')))};
  console.log('Found five complete fixture files. Their current hashes are recorded below; without the old manifest, this does not authenticate them against a prior saved hash.');
  for(const entry of sets)console.log(`${entry.file}: ${entry.sha256}`);
  wroteProvisionalManifest=true;
  await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
  console.log('Checking all proofs and invalid cases, then building the browser verifier. No Circom compilation or setup is needed.');
  const code=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['tools/build-verifier.mjs'],{cwd:root,stdio:'inherit'});
    child.once('error',reject);
    child.once('close',(exitCode,signal)=>signal?reject(Error(`Verifier build stopped: ${signal}`)):resolve(exitCode));
  });
  if(code!==0)throw Error(`Verifier build rejected the recovered fixtures (exit code ${code}).`);
  console.log('Recovery complete. Run npm run test:crypto, then npm run serve.');
}catch(error){
  if(wroteProvisionalManifest)await rm(manifestPath,{force:true});
  console.error('FIXTURE RECOVERY BLOCKED: '+error.message);
  process.exitCode=2;
}
