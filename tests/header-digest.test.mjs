import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {headerBytes,digestFields,checkHeaderBinding,HEADER_BYTES} from '../src/header-digest.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('the complete 64-byte header is SHA-256 hashed and split into two 128-bit fields',async()=>{
  const hex=Array.from({length:HEADER_BYTES},(_,i)=>i.toString(16).padStart(2,'0')).join('');
  const hash=createHash('sha256').update(Buffer.from(hex,'hex')).digest('hex');
  const signals=await digestFields(hex);
  assert.deepEqual(signals,[BigInt('0x'+hash.slice(0,32)).toString(),BigInt('0x'+hash.slice(32)).toString()]);
  assert.deepEqual([...headerBytes(hex)],Array.from({length:HEADER_BYTES},(_,i)=>i));
  assert.equal(await checkHeaderBinding({header:hex,publicSignals:signals}),true);
  assert.equal(await checkHeaderBinding({header:'ff'+hex.slice(2),publicSignals:signals}),false);
  assert.equal(await checkHeaderBinding({header:hex,publicSignals:[signals[0],'0']}),false);
  assert.equal(await checkHeaderBinding({header:hex.toUpperCase(),publicSignals:signals}),false);
  assert.equal(await checkHeaderBinding({header:hex+'00',publicSignals:signals}),false);
});
