import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {flattenCircom} from '../tools/flatten-circom.mjs';

test('stages nested ../ Circom includes into one compiler working directory',async()=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'tiliplex-circom-'));
  try{
    const lib=path.join(tmp,'circomlib','circuits'),sha=path.join(lib,'sha256'),out=path.join(tmp,'build');
    await mkdir(sha,{recursive:true});
    await writeFile(path.join(sha,'sha256.circom'),'include "sha256compression.circom";\n');
    await writeFile(path.join(sha,'sha256compression.circom'),'include "../binsum.circom";\n');
    await writeFile(path.join(lib,'binsum.circom'),'include "bitify.circom";\n');
    await writeFile(path.join(lib,'bitify.circom'),'template Bitify() {}\n');
    const main=path.join(tmp,'main.circom');
    await writeFile(main,'pragma circom 2.1.6;\ninclude "sha256.circom";\ncomponent main = Example();\n');
    const staged=await flattenCircom({libraryRoot:lib,mainSource:main,outputDirectory:out});
    assert.equal(staged.dependencyFiles,4);
    const files=await readdir(out);
    assert.equal(files.length,5);
    for(const file of files){
      const content=await readFile(path.join(out,file),'utf8');
      for(const match of content.matchAll(/^[\t ]*include[\t ]+"([^"]+)"[\t ]*;/gm)){
        assert.equal(path.basename(match[1]),match[1]);
        assert.ok(files.includes(match[1]),`${file} includes missing ${match[1]}`);
      }
      assert.doesNotMatch(content,/include[\t ]+"\.\.\//);
    }
  }finally{await rm(tmp,{recursive:true,force:true});}
});

test('rejects a Circom include escaping the installed library',async()=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'tiliplex-circom-'));
  try{
    const lib=path.join(tmp,'circuits'),sha=path.join(lib,'sha256');await mkdir(sha,{recursive:true});
    await writeFile(path.join(sha,'sha256.circom'),'include "../../outside.circom";\n');
    const main=path.join(tmp,'main.circom');await writeFile(main,'include "sha256.circom";\n');
    await assert.rejects(flattenCircom({libraryRoot:lib,mainSource:main,outputDirectory:path.join(tmp,'out')}),/escaped installed library/);
  }finally{await rm(tmp,{recursive:true,force:true});}
});
