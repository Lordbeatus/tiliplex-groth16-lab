import {createHash} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

// Independent native hash: this must not call the browser digest helper under test.
export function nativeDigestFields(bytes) {
  const hex=createHash('sha256').update(bytes).digest('hex');
  return [BigInt('0x'+hex.slice(0,32)).toString(),BigInt('0x'+hex.slice(32)).toString()];
}
export function assertDigestOutputs(witness,expected,label) {
  const actual=witness.slice(1,3).map(String); // constant 1, then main's two outputs
  if(String(witness[0])!=='1'||actual.length!==2||actual.some((x,i)=>x!==expected[i])) {
    throw Error(`Witness digest mismatch (${label}). Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}. No parameter or key generation was started by this preflight.`);
  }
  return actual;
}
export async function digestPreflight({snarkjs,wasm,r1cs,directory,log=console.log}) {
  await mkdir(directory,{recursive:true});
  const vectors=[['zero',Buffer.alloc(64)],['ascending',Buffer.from(Array.from({length:64},(_,i)=>i))],['ff',Buffer.alloc(64,255)]];
  const report=[];
  for(const [label,header] of vectors) {
    log(`[digest] Witness-only preflight ${label}: calculating and checking constraints (no proof or key required)`);
    const file=path.join(directory,`preflight-${label}.wtns`);
    await snarkjs.wtns.calculate({header:[...header]},wasm,file);
    const witness=await snarkjs.wtns.exportJson(file);
    const outputs=assertDigestOutputs(witness,nativeDigestFields(header),label);
    if(await snarkjs.wtns.check(r1cs,file)!==true)throw Error(`Witness constraints failed (${label})`);
    report.push({label,outputs,constraintsPassed:true});
    log(`[digest] Witness-only preflight ${label}: digest and constraints PASS`);
  }
  return report;
}
