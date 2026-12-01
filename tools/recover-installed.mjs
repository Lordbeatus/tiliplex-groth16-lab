// Historical digest recovery (not needed for a verifier-only update). Pass the existing lab
// directory as the sole argument. It preserves fixtures, vendor, and .build.
import {readFile,stat,cp,copyFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
async function run() {
  if(process.argv.length!==3)throw Error('Usage: node tools/recover-installed.mjs "PATH_TO_EXISTING_LAB"');
  const source=fileURLToPath(new URL('../',import.meta.url)),target=path.resolve(process.argv[2]);
  const meta=JSON.parse(await readFile(path.join(source,'package.json'),'utf8'));
  if(!['0.4.6','0.5.0','0.6.0'].includes(meta.version))throw Error('Unsupported digest recovery source version');
  const installed=JSON.parse(await readFile(path.join(target,'package.json'),'utf8'));
  if(installed.name!=='tiliplex-groth16-lab')throw Error('Target is not the existing Tiliplex lab');
  const parameters=path.join(target,'.build','digest-two-v1','pot-final.ptau');
  if(!(await stat(parameters)).isFile())throw Error('Completed v1 Powers of Tau file not found; stop before retrying setup');
  if(path.resolve(source)!==target) {
    for(const folder of ['src','tools','circuits','web','tests','docs'])await cp(path.join(source,folder),path.join(target,folder),{recursive:true,force:true});
    await copyFile(path.join(source,'package.json'),path.join(target,'package.json'));
  }
  async function prepare(options) {
    await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[path.join(target,'tools','prepare-digest.mjs'),...options],{cwd:target,stdio:'inherit'});
      child.once('error',reject);
      child.once('close',(code,signal)=>code===0?resolve():reject(Error(`Digest recovery failed (${signal??code}). Stop here; completed files are retained.`)));
    });
  }
  console.log(`Sources updated to ${meta.version}. Reusing validated compiled artifacts and saved parameters. One preparation process; no duplicate compilation.`);
  await prepare(['--reuse-ptau','--resume-preflight']);
  console.log('Recovery complete. In the existing project, run npm run serve.');
}
run().catch(e=>{console.error('RECOVERY STOPPED: '+e.message);process.exitCode=1;});
