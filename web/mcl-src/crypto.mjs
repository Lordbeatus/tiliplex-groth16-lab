import { groth16, curves } from 'snarkjs';
import { bls12_381 } from '@noble/curves/bls12-381';
import { parsePacket, g1Coordinates, g2Coordinates, checkScheme, COUNTS, decodePacket, scalarBytesLE } from './encoding.mjs';
import { prepareThreeTermPairing } from './prepared-pairing.mjs';
import { checkHeaderBinding,checkDecodedHeaderBinding } from './header-digest.mjs';
import { decodeBinaryPacket } from './binary.mjs';
import {nativeStatementBinding} from './joint/public.mjs';
import { prepareFixedBaseMsm } from './fixed-base.mjs';
export const VERIFIER_BUILD_VERSION = 9;

function validateG1(a) {
  const p = bls12_381.G1.ProjectivePoint.fromAffine(g1Coordinates(a));
  p.assertValidity(); // Includes prime-order subgroup validation in noble-curves.
  if (p.equals(bls12_381.G1.ProjectivePoint.ZERO)) throw Error('G1 identity rejected');
}
function validateG2(a) {
  const p = bls12_381.G2.ProjectivePoint.fromAffine(g2Coordinates(a));
  p.assertValidity();
  if (p.equals(bls12_381.G2.ProjectivePoint.ZERO)) throw Error('G2 identity rejected');
}

function validateKey(vk, count) {
  checkScheme(vk);
  if (![...COUNTS,2].includes(count) || vk.nPublic !== count || !Array.isArray(vk.IC) || vk.IC.length !== count + 1) throw Error('Wrong verification-key shape');
  validateG1(vk.vk_alpha_1); validateG2(vk.vk_beta_2);
  validateG2(vk.vk_gamma_2); validateG2(vk.vk_delta_2);
  for (const p of vk.IC) validateG1(p);
}

// A strict, intentionally conservative interoperability baseline. Repeated proof
// point checks are charged. It does not claim the optimized fastcrypto timing.
export function prepareVerifier(vk, count, {nativeProfile=null}={}) {
  validateKey(vk, count);
  const key = structuredClone(vk);
  if(nativeProfile&&count!==2)throw Error('Native circuit has exactly two public fields');
  const nativeBinding=nativeProfile?nativeStatementBinding(nativeProfile):null;
  const binding=packet=>nativeBinding?nativeBinding({signals:packet.publicSignals.map(BigInt),header:packet.header}):checkHeaderBinding(packet);
  return {
    backend: 'snarkjs-0.7.6-with-noble-1.9.7-strict-point-checks',
    publicInputCount: count,
    async profile(json) {
      const stages={};let t=performance.now();
      const mark=n=>{const next=performance.now();stages[n]=next-t;t=next;};
      try{
        const {proof,publicSignals}=parsePacket(json,count);mark('decodeMs');
        if(count===2&&!await binding(JSON.parse(json)))throw Error('Header digest does not match the public statement');
        if(count===2)mark('headerBindingMs');
        validateG1(proof.pi_a);validateG2(proof.pi_b);validateG1(proof.pi_c);mark('subgroupChecksMs');
        const accepted=(await groth16.verify(key,publicSignals,proof))===true;mark('snarkjsTotalMs');
        return {accepted,stages};
      }catch(error){return {accepted:false,stages,error:String(error?.message??error)};}
    },
    async verify(json) {
      try {
        const { proof, publicSignals } = parsePacket(json, count);
        if(count===2&&!await binding(JSON.parse(json)))return false;
        validateG1(proof.pi_a); validateG2(proof.pi_b); validateG1(proof.pi_c);
        return (await groth16.verify(key, publicSignals, proof)) === true;
      } catch { return false; }
    }
  };
}

// Prepared adapter. The four-term control is retained; the three-term candidate
// uses the same curve arithmetic with fixed-target and fixed-G2 preparation.
// Fixed-base mode additionally prepares key-only multiplication tables. No
// changing scalar-dependent accumulator or verification outcome is cached.
export async function prepareOptimizedVerifier(suppliedKey, count, {singleThread=false,pairingTerms=4,fixedBase=false,nativeProfile=null}={}) {
  if(![3,4].includes(pairingTerms))throw Error('Unsupported pairing equation');
  const key=structuredClone(suppliedKey);
  validateKey(key,count);
  if(nativeProfile&&count!==2)throw Error('Native circuit has exactly two public fields');
  const headerKind=nativeProfile?'native':'lab',binding=nativeProfile?nativeStatementBinding(nativeProfile):checkDecodedHeaderBinding;
  const curve=await curves.getCurveFromName('bls12381',{singleThread});
  const {G1,G2,Fr}=curve;
  if(Fr.n8!==32||G1.F.n8!==48||typeof curve.pairingEq!=='function') throw Error('Unsupported pinned curve API');
  const bigintArray=a=>a.map(x=>Array.isArray(x)?bigintArray(x):BigInt(x));
  const IC0=G1.fromObject(bigintArray(key.IC[0]));
  const packedIC=new Uint8Array(count*G1.F.n8*2);
  const fixedPoints=[];
  for(let i=0;i<count;i++) {
    const point=G1.fromObject(bigintArray(key.IC[i+1]));
    if(point.length!==G1.F.n8*2) throw Error('Expected affine fixed-key point encoding');
    packedIC.set(point,i*G1.F.n8*2);
    fixedPoints.push(point);
  }
  const alpha=G1.fromObject(bigintArray(key.vk_alpha_1));
  const beta=G2.fromObject(bigintArray(key.vk_beta_2));
  const gamma=G2.fromObject(bigintArray(key.vk_gamma_2));
  const delta=G2.fromObject(bigintArray(key.vk_delta_2));
  let threeTerm,fixedMsm;
  try {
    if(pairingTerms===3)threeTerm=prepareThreeTermPairing(curve,{alpha,beta,gamma,delta});
    // Two-field statements are independently bound to 128-bit digest limbs.
    // Other workloads retain the full 255-bit canonical scalar range.
    if(fixedBase)fixedMsm=prepareFixedBaseMsm(G1,fixedPoints,{scalarBits:count===2?128:255});
  }catch(error){if(singleThread)await curve.terminate();throw error;}
  let busy=false;
  async function check(json,profile=false) {
    if(busy)throw Error('Prepared verifier requires sequential calls');
    busy=true;
    const stages={};let checkpoint=profile?performance.now():0;
    const mark=name=>{if(profile){const t=performance.now();stages[name]=t-checkpoint;checkpoint=t;}};
    try {
      const d=typeof json==='string'?decodePacket(json,count):decodeBinaryPacket(json,count,{headerKind});mark('decodeMs');
      if(count===2&&!await binding(d))throw Error('Header digest does not match the public statement');
      if(count===2)mark('headerBindingMs');
      const pa=bls12_381.G1.ProjectivePoint.fromAffine(d.a);
      const pb=bls12_381.G2.ProjectivePoint.fromAffine(d.b);
      const pc=bls12_381.G1.ProjectivePoint.fromAffine(d.c);
      for(const [p,zero] of [[pa,bls12_381.G1.ProjectivePoint.ZERO],[pb,bls12_381.G2.ProjectivePoint.ZERO],[pc,bls12_381.G1.ProjectivePoint.ZERO]]) {
        p.assertValidity();if(p.equals(zero))throw Error('Identity rejected');
      }
      mark('subgroupChecksMs');
      const a=G1.fromObject([d.a.x,d.a.y,1n]);
      const b=G2.fromObject([[d.b.x.c0,d.b.x.c1],[d.b.y.c0,d.b.y.c1],[1n,0n]]);
      const c=G1.fromObject([d.c.x,d.c.y,1n]);
      if(!G1.isValid(a)||!G2.isValid(b)||!G1.isValid(c))throw Error('WASM point validation rejected');
      let w;
      if(!fixedMsm){w=new Uint8Array(count*Fr.n8);d.signals.forEach((s,i)=>w.set(scalarBytesLE(s),i*Fr.n8));}
      mark('wasmEncodingMs');
      const acc=G1.add(fixedMsm?fixedMsm.evaluate(d.signals):await G1.multiExpAffine(packedIC,w),IC0);mark('publicInputMsmMs');
      const accepted=threeTerm
        ? threeTerm.check(a,b,acc,c)===true
        : (await curve.pairingEq(G1.neg(a),b,acc,gamma,c,delta,alpha,beta))===true;
      mark('pairingMs');return {accepted,stages};
    }catch(error){return {accepted:false,stages,error:String(error?.message??error)};}
    finally{busy=false;}
  }
  return {
    backend:'prepared-vk-'+(pairingTerms===3?'three-term-v2':'four-pair-v1')+(fixedBase?'-fixed-base-w4-v1':'')+'-'+(singleThread?'single':'default')+'-snarkjs-0.7.6-noble-1.9.7',
    publicInputCount:count,
    verify:async json=>(await check(json)).accepted,
    profile:async json=>check(json,true),
    preparation:{fixedKeyParsedOnce:true,packedIcBytes:packedIC.byteLength,fourPairEquation:pairingTerms===4,pairingTerms,singleThread,proofCaching:false,...threeTerm?.preparation,...fixedMsm?.preparation},
    // Only the explicitly private single-thread engine is ours to terminate.
    close:async()=>{if(singleThread)await curve.terminate();}
  };
}

export async function createVerifier(vk,count,mode='baseline') {
  if(mode==='baseline')return prepareVerifier(vk,count);
  if(mode==='prepared'||mode==='prepared-single')return prepareOptimizedVerifier(vk,count,{singleThread:mode==='prepared-single'});
  if(mode==='three-term'||mode==='three-term-single')return prepareOptimizedVerifier(vk,count,{singleThread:mode==='three-term-single',pairingTerms:3});
  if(mode==='three-term-fixed')return prepareOptimizedVerifier(vk,count,{pairingTerms:3,fixedBase:true});
  throw Error('Unknown verifier mode');
}
export async function createNativeVerifier(vk,nativeProfile,mode='three-term-fixed'){
  if(mode==='baseline')return prepareVerifier(vk,2,{nativeProfile});
  if(!['prepared','prepared-single','three-term','three-term-single','three-term-fixed'].includes(mode))throw Error('Unknown native verifier mode');
  const verifier=await prepareOptimizedVerifier(vk,2,{nativeProfile,singleThread:mode.endsWith('-single'),pairingTerms:mode.startsWith('three-term')?3:4,fixedBase:mode==='three-term-fixed'});
  verifier.backend+='-native-order-exec-v1';return verifier;
}
