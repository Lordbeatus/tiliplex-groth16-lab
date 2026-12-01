import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
try{
  const manifest=JSON.parse(await readFile('fixtures/manifest.json','utf8'));
  const {checkFixtures,MODES}=await import('./fixture-suite.mjs');
  console.log('Keeping existing proofs and keys. Checking all candidate modes before bundling…');
  const checks=await checkFixtures(manifest);
  const {buildBinaryFixtures}=await import('./build-binary-fixtures.mjs');
  const binaryFixtures=await buildBinaryFixtures(manifest);
  const esbuild=await import('esbuild');
  const built=await esbuild.build({entryPoints:['src/crypto.mjs'],outfile:'vendor/crypto.mjs',bundle:true,format:'esm',platform:'browser',target:['safari15'],minify:true,legalComments:'linked',define:{global:'globalThis'},write:false});
  await mkdir('vendor',{recursive:true});await mkdir('results',{recursive:true});
  for(const f of built.outputFiles)await writeFile(f.path,f.contents);
  for(const [pkg,name] of [['snarkjs','COPYING'],['@noble/curves','LICENSE']])await copyFile('node_modules/'+pkg+'/'+name,'vendor/'+pkg.replaceAll('/','-')+'-'+name);
  manifest.bundleSha256=createHash('sha256').update(await readFile('vendor/crypto.mjs')).digest('hex');
  manifest.packageLockSha256=createHash('sha256').update(await readFile('package-lock.json')).digest('hex');
  manifest.optimizationBuild={version:8,builtAt:new Date().toISOString(),node:process.version,modes:MODES,validatedAgainstSameFixtures:true,wireFormats:['json','binary'],jointOrderExec:false};
  const report={schema:'tiliplex.verifier-build-checks.v8',...manifest.optimizationBuild,checks,binaryFixtures,bundleSha256:manifest.bundleSha256,scope:'Host correctness and diagnostic timings only; not iPhone qualification'};
  await writeFile('results/verifier-build-checks.json',JSON.stringify(report,null,2)+'\n');
  await writeFile('fixtures/manifest.json',JSON.stringify(manifest,null,2)+'\n');
  console.log('Verifier built; fixture hashes are unchanged. Run npm run serve and compare modes.');process.exit(0);
}catch(e){console.error('VERIFIER BUILD BLOCKED OR FAILED: '+e.message);process.exit(2);}
