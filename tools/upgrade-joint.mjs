// Full authorized source update followed by actual native setup/proving.
// Stop the old server first. Re-running resumes hash-validated checkpoints.
import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';import path from 'node:path';
if(process.argv.length!==3)throw Error('Expected the existing installed lab directory as the sole argument');
const target=path.resolve(process.argv[2]),source=fileURLToPath(new URL('../',import.meta.url));
async function child(file,args,cwd){await new Promise((resolve,reject)=>{const p=spawn(process.execPath,args.concat(file),{cwd,stdio:'inherit'});p.once('error',reject);p.once('close',(code,signal)=>code===0?resolve():reject(Error('Stopped ('+(signal??code)+'); completed checkpoints retained')));});}
await new Promise((resolve,reject)=>{const p=spawn(process.execPath,[path.join(source,'tools','upgrade-verifier.mjs'),target],{cwd:source,stdio:'inherit'});p.once('error',reject);p.once('close',code=>code===0?resolve():reject(Error('Source/verifier update failed; native preparation not started')));});
console.log('Starting genuine native proof preparation: four authors; 25.6 million constraints; power-25 development parameters. This is a large prover/setup workload. All new files use .build/native-* and old lab keys/proofs are preserved.');
await child(path.join(target,'tools','prepare-joint.mjs'),['--max-old-space-size=12288'],target);
