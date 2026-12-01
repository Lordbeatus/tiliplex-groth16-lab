import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {selectCompiledDigest,stagedSourceHash} from '../tools/compiled-digest.mjs';
import {fileHash} from '../tools/setup-files.mjs';
async function fixture(fn) {
  const root=await mkdtemp(path.join(os.tmpdir(),'tiliplex-compile-cache-'));
  try {
    const buildDirectory=path.join(root,'.build','digest-two-v2'),stagedDirectory=path.join(buildDirectory,'compile-new');
    await mkdir(path.join(buildDirectory,'header-digest_js'),{recursive:true});await mkdir(stagedDirectory);
    const r1cs=path.join(buildDirectory,'header-digest.r1cs'),wasm=path.join(buildDirectory,'header-digest_js','header-digest.wasm');
    await writeFile(r1cs,'completed r1cs');await writeFile(wasm,'completed wasm');
    const report={passed:true,circuitId:'test-v2',r1csSha256:await fileHash(r1cs),wasmSha256:await fileHash(wasm)};
    await fn({root,buildDirectory,stagedDirectory,r1cs,wasm,report,circuitId:'test-v2',sourceHash:'new-source',log:()=>{}});
  }finally{await rm(root,{recursive:true,force:true});}
}
test('0.4.5 preflight hashes resume without invoking the compiler',()=>fixture(async options=>{
  let count=0;
  const result=await selectCompiledDigest({...options,allowLegacy:true,compile:async()=>{count++;throw Error('Compiler must not be called')}});
  assert.equal(count,0);assert.equal(result.reused,true);assert.equal(result.wasm,options.wasm);
}));
test('an interrupted second compile triggers one fresh build without overwriting old artifacts',()=>fixture(async options=>{
  await writeFile(options.wasm,'partial second compile');let count=0;
  const result=await selectCompiledDigest({...options,allowLegacy:true,compile:async directory=>{
    count++;assert.equal(directory,options.stagedDirectory);assert.notEqual(directory,options.buildDirectory);
    await writeFile(path.join(directory,'header-digest.r1cs'),'new r1cs');
    await mkdir(path.join(directory,'header-digest_js'));
    await writeFile(path.join(directory,'header-digest_js','header-digest.wasm'),'new wasm');
  }});
  assert.equal(count,1);assert.equal(result.reused,false);
  assert.equal(await readFile(options.wasm,'utf8'),'partial second compile');
}));
test('source-bound cache rejects changed sources; legacy reuse requires explicit migration',()=>fixture(async options=>{
  let count=0;const compile=async()=>{count++};
  await selectCompiledDigest({...options,report:{...options.report,sourceSha256:'old-source'},compile});
  assert.equal(count,1);
  await selectCompiledDigest({...options,allowLegacy:false,compile});assert.equal(count,2);
  await assert.rejects(selectCompiledDigest({...options,report:{...options.report,artifactDirectory:'../outside'},allowLegacy:true,compile}),/escaped/);
}));
test('staged source fingerprint is independent of file listing order and changes with included code',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'tiliplex-source-hash-'));
  try {
    await writeFile(path.join(dir,'b.circom'),'b');await writeFile(path.join(dir,'a.circom'),'a');
    const hash=await stagedSourceHash(dir);assert.equal(await stagedSourceHash(dir),hash);
    await writeFile(path.join(dir,'b.circom'),'changed');assert.notEqual(await stagedSourceHash(dir),hash);
  }finally{await rm(dir,{recursive:true,force:true});}
});
