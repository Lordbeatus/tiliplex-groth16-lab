import {curves} from 'snarkjs';
import {createHash} from 'node:crypto';
import {FR,scalarBytesLE} from '../src/encoding.mjs';
import {prepareFixedBaseMsm} from '../src/fixed-base.mjs';

// Actual installed ffjavascript arithmetic gate, independent of proof fixtures'
// public values. This samples changing coefficients, not cached proof results.
export async function checkFixedBaseArithmetic(vk,count) {
  const curve=await curves.getCurveFromName('bls12381'),{G1}=curve;
  if(typeof G1.eq!=='function')throw Error('Pinned G1 equality API unavailable');
  const bigint=a=>a.map(x=>Array.isArray(x)?bigint(x):BigInt(x));
  const points=vk.IC.slice(1).map(p=>G1.fromObject(bigint(p)));
  const ic0=G1.fromObject(bigint(vk.IC[0]));
  const bits=count===2?128:255,limit=count===2?1n<<128n:FR;
  const fixed=prepareFixedBaseMsm(G1,points,{scalarBits:bits});
  const packed=new Uint8Array(count*96);points.forEach((p,i)=>packed.set(p,i*96));
  const cases=[0n,1n,15n,16n,17n,limit-1n].map(s=>Array(count).fill(s));
  for(let sample=0;sample<8;sample++)cases.push(Array.from({length:count},(_,i)=>BigInt('0x'+createHash('sha256').update(`fixed-base:${count}:${sample}:${i}`).digest('hex'))%limit));
  for(const scalars of cases) {
    const bytes=new Uint8Array(count*32);scalars.forEach((s,i)=>bytes.set(scalarBytesLE(s),32*i));
    const expected=G1.add(await G1.multiExpAffine(packed,bytes),ic0);
    const actual=G1.add(fixed.evaluate(scalars),ic0);
    if(!G1.eq(actual,expected))throw Error('Fixed-base accumulator disagrees with general MSM at count '+count);
    // Repeat evaluations must not depend on old accumulators or returned buffers.
    if(!G1.eq(G1.add(fixed.evaluate(scalars),ic0),expected))throw Error('Repeated fixed-base evaluation changed its result');
  }
  return {checked:cases.length,passed:cases.length,preparation:fixed.preparation,
    scope:'Installed BLS12-381 fixed-base accumulators against general MSM, including repeated full-range coefficients'};
}
