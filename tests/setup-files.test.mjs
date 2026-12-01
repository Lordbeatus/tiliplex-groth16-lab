import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {FQ,FR} from '../src/encoding.mjs';
import {circuitCapacity,inspectPreparedPtau} from '../tools/setup-files.mjs';
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b};
const little=(n,n8)=>{const b=Buffer.alloc(n8);for(let i=0;i<n8;i++){b[i]=Number(n&255n);n>>=8n}return b};
const bin=(magic,sections)=>Buffer.concat([Buffer.from(magic),u32(1),u32(sections.length),...sections.flatMap(([type,bytes])=>[u32(type),u64(bytes.length),bytes])]);
test('R1CS capacity includes constraints and public wires; prepared file must match curve and capacity',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'tiliplex-setup-'));
  try {
    const r1cs=path.join(dir,'test.r1cs'),ptau=path.join(dir,'test.ptau');
    const header=Buffer.concat([u32(32),little(FR,32),u32(62483),u32(2),u32(0),u32(64),u64(409107),u32(63106)]);
    await writeFile(r1cs,bin('r1cs',[[1,header],[2,Buffer.alloc(0)],[3,Buffer.alloc(0)]]));
    assert.deepEqual(await circuitCapacity(r1cs),{constraints:63106,publicInputs:0,publicOutputs:2,power:16});
    const params=prime=>bin('ptau',[[1,Buffer.concat([u32(48),little(prime,48),u32(17),u32(17)])],...[2,3,4,5,6,7,12,13,14,15].map(x=>[x,Buffer.alloc(0)])]);
    await writeFile(ptau,params(FQ));
    const result=await inspectPreparedPtau(ptau,16);assert.equal(result.power,17);assert.equal(result.cryptographicallyVerified,false);
    await assert.rejects(inspectPreparedPtau(ptau,18),/insufficient/);
    await writeFile(ptau,params(FQ-1n));await assert.rejects(inspectPreparedPtau(ptau,16),/wrong curve/);
    await writeFile(ptau,params(FQ).subarray(0,-1));await assert.rejects(inspectPreparedPtau(ptau,16),/Truncated/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
