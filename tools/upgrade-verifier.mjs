// Update an existing prepared lab using this extracted archive. This command
// does not invoke Circom, setup, key generation, or proof generation.
import {readFile,cp,copyFile,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';import path from 'node:path';
async function run() {
  if(process.argv.length!==3)throw Error('Usage: node tools/upgrade-verifier.mjs "EXISTING_LAB_DIRECTORY"');
  const source=fileURLToPath(new URL('../',import.meta.url)),target=path.resolve(process.argv[2]);
  const meta=JSON.parse(await readFile(path.join(source,'package.json'),'utf8'));
  if(meta.name!=='tiliplex-groth16-lab'||meta.version!=='0.6.0')throw Error('The source archive must be Tiliplex lab 0.6.0');
  const installed=JSON.parse(await readFile(path.join(target,'package.json'),'utf8'));
  if(installed.name!=='tiliplex-groth16-lab')throw Error('Target is not the existing lab');
  const manifest=JSON.parse(await readFile(path.join(target,'fixtures','manifest.json'),'utf8'));
  if(manifest.digest?.circuitId!=='tiliplex.lab.header-sha256-64.v2'||!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(manifest.digest.file))throw Error('This update requires the existing completed digest-v2 fixtures. Do not regenerate them just for this verifier change.');
  await stat(path.join(target,'fixtures',manifest.digest.file));
  if(path.resolve(source)!==target) {
    for(const folder of ['src','tools','web','tests','docs'])await cp(path.join(source,folder),path.join(target,folder),{recursive:true,force:true});
    for(const file of ['package.json','README.md'])await copyFile(path.join(source,file),path.join(target,file));
  }
  console.log('Updated verifier sources to 0.6.0. Existing keys, proofs, package lock and .build preserved. No dependency install or circuit compilation. Binary fixtures are derived from the existing proofs.');
  await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(target,'tools','build-verifier.mjs')],{cwd:target,stdio:'inherit'});
    child.once('error',reject);
    child.once('close',(code,signal)=>code===0?resolve():reject(Error(`Real-crypto gate failed (${signal??code}); do not serve the candidate. Send the error above.`)));
  });
  console.log('Crypto gate passed. Run npm run serve. Keep 2 public inputs and 40 checks/s for the first comparison; compare JSON/polling against binary/event-driven. Repeat with reversed order. Joint ORDER/EXEC is not activated by lab fixtures.');
}
run().catch(e=>{console.error('VERIFIER UPDATE STOPPED: '+e.message);process.exitCode=1;});
