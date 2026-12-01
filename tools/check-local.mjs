import {readdir,readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())out.push(...await walk(p));else if(p.endsWith('.mjs'))out.push(p);}return out;}
const files=(await Promise.all(['src','tools','web','producer','tests'].map(walk))).flat().sort();
const sourceHashes={};await mkdir('results',{recursive:true});
try{
  for(const f of files){execFileSync(process.execPath,['--check',f],{stdio:'pipe'});sourceHashes[f]=createHash('sha256').update(await readFile(f)).digest('hex');}
  const tests=files.filter(f=>f.endsWith('.test.mjs'));
  const output=execFileSync(process.execPath,['--test','--test-reporter=tap',...tests],{encoding:'utf8',timeout:120000});
  await writeFile('results/local-tests.tap',output);
  const n=Number(output.match(/^# tests (\d+)$/m)?.[1]);
  if(!Number.isFinite(n)||!/^# fail 0$/m.test(output))throw Error('Could not establish test success');
  const result={schema:'tiliplex.local-checks.v1',recordedAt:new Date().toISOString(),node:process.version,syntaxCheckedModules:files.length,tests:n,failed:0,sourceHashes,
    scope:'Local dependency-free logic only. Scheduler uses a fake clock; UI uses DOM/Worker doubles. Cryptographic verification and real-browser compatibility are NOT tested by this command.'};
  await writeFile('results/local-checks.json',JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({syntaxCheckedModules:files.length,tests:n,failed:0,scope:result.scope},null,2));
}catch(e){await writeFile('results/local-checks.json',JSON.stringify({status:'failed',recordedAt:new Date().toISOString(),message:e.message},null,2)+'\n');console.error(e.stdout??e.message);process.exitCode=1;}
