import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {writeFile,rm} from 'node:fs/promises';
test('static server serves browser modules and withholds private build files',async()=>{
  const binaryName=`binary-test-${process.pid}.bin`,binaryFile=new URL('../fixtures/'+binaryName,import.meta.url);
  await writeFile(binaryFile,Uint8Array.of(1,2,3));
  const child=spawn(process.execPath,[fileURLToPath(new URL('../tools/serve.mjs',import.meta.url))],{env:{...process.env,LAB_PORT:'0',LAB_HOST:'127.0.0.1',LAB_TLS_CERT:'',LAB_TLS_KEY:''},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Server startup timeout')),5000);
      child.once('error',e=>{clearTimeout(timer);reject(e);});
      child.stdout.on('data',d=>{const match=String(d).match(/Lab: (http:\/\/\S+)\/web\//);if(match){clearTimeout(timer);resolve(match[1]);}});
    });
    const main=await fetch(url+'/web/');assert.equal(main.status,200);assert.match(await main.text(),/Groth16 verification lab/);
    assert.equal(main.headers.get('cross-origin-opener-policy'),'same-origin');
    const module=await fetch(url+'/web/worker.mjs');assert.equal(module.status,200);assert.match(module.headers.get('content-type'),/javascript/);
    const binary=await fetch(url+'/fixtures/'+binaryName);assert.equal(binary.status,200);assert.equal(binary.headers.get('content-type'),'application/octet-stream');assert.deepEqual([...new Uint8Array(await binary.arrayBuffer())],[1,2,3]);
    for(const route of ['/package.json','/.build/initial.zkey','/producer/sparse-order.mjs','/vendor/../../package.json','/fixtures/never-prepared.json']){
      assert.equal((await fetch(url+route)).status,404,route);
    }
  }finally{child.kill();await rm(binaryFile,{force:true});}
});
