// Trusted verifier setup and full proof-point preparation. No result cache.
import {bls12_381 as bls} from '../../vendor/research-v8/noble-curves/bls12-381.js';
import {createResearchCurve} from './curve-engine.mjs';
import {checkScheme,g1Coordinates,g2Coordinates} from './encoding.mjs';
import {prepareFixedBaseMsm} from './fixed-base.mjs';

export async function prepareCore(bytes,metadata,suppliedKey,count,{skipMsm=false,extraBytes=131072}={}){
 const key=structuredClone(suppliedKey);checkScheme(key);
 if(![1,2,16].includes(count)||key.nPublic!==count||!Array.isArray(key.IC)||key.IC.length!==count+1)throw Error('Unsupported key shape');
 if(metadata.residue?.hintBytes!==864||!['standalone','embedded'].includes(metadata.residue.mode)||metadata.features?.normalizedFixedLines!==false||metadata.features?.checkedG2Preparation!==true)throw Error('Unsupported residue kernel');
 const valid1=d=>{const p=bls.G1.ProjectivePoint.fromAffine(d);p.assertValidity();if(p.is0())throw Error('G1 identity rejected');};
 const valid2=d=>{const p=bls.G2.ProjectivePoint.fromAffine(d);p.assertValidity();if(p.is0())throw Error('G2 identity rejected');};
 valid1(g1Coordinates(key.vk_alpha_1));key.IC.forEach(p=>valid1(g1Coordinates(p)));[key.vk_beta_2,key.vk_gamma_2,key.vk_delta_2].forEach(p=>valid2(g2Coordinates(p)));
 const curve=await createResearchCurve(bytes,metadata),{tm,G1,G2,Gt}=curve,e=tm.instance.exports;
 if(tm.oldPFree!==0||curve.prePSize!==288||curve.preQSize!==20448||Gt.n8!==576)throw Error('Unsupported curve layout');
 const alloc=n=>{if(tm.u32[0]+n+65536>tm.memory.buffer.byteLength)throw Error('Insufficient residue workspace');return tm.alloc(n);};
 const point=alloc(288),pa=alloc(288),px=alloc(288),pc=alloc(288),qb=alloc(20448),qg=alloc(20448),qd=alloc(20448),raw=alloc(576),targetInv=alloc(576),expected=alloc(576),d=alloc(576),s=alloc(288),hintRaw=alloc(864),extra=alloc(extraBytes);
 const nested=a=>a.map(x=>Array.isArray(x)?nested(x):BigInt(x)),norm1=p=>G1.toJacobian(G1.toAffine(p)),norm2=p=>G2.toJacobian(G2.toAffine(p));
 const alpha=G1.fromObject(nested(key.vk_alpha_1)),beta=G2.fromObject(nested(key.vk_beta_2)),ic=key.IC.map(p=>G1.fromObject(nested(p)));
 for(const [keyPoint,dest]of [[key.vk_gamma_2,qg],[key.vk_delta_2,qd]]){tm.setBuff(point,norm2(G2.neg(G2.fromObject(nested(keyPoint)))));e.bls12381_prepareG2(point,dest);}
 tm.setBuff(point,norm1(alpha));e.bls12381_prepareG1(point,pa);tm.setBuff(point,norm2(beta));e.bls12381_prepareG2(point,qb);
 e.bls12381_millerLoop(pa,qb,raw);if(e.ftm_isZero(raw))throw Error('Zero key Miller target');e.ftm_inverse(raw,targetInv);
 // Pin the same target convention as the unchanged full final-exponent path.
 tm.setBuff(expected,curve.pairing(alpha,beta));e.bls12381_finalExponentiation(raw,raw);if(!e.ftm_eq(raw,expected))throw Error('Fixed target self-check failed');
 const tables=prepareFixedBaseMsm(G1,ic.slice(1),{scalarBits:count===2?128:255}),end=tm.u32[0];
 function preparePoints(decoded,mark=()=>{}){
  if(tm.oldPFree!==0||tm.u32[0]!==end)throw Error('Workspace ownership violated');
  const a=G1.fromObject([decoded.a.x,decoded.a.y,1n]),b=G2.fromObject([[decoded.b.x.c0,decoded.b.x.c1],[decoded.b.y.c0,decoded.b.y.c1],[1n,0n]]),c=G1.fromObject([decoded.c.x,decoded.c.y,1n]);
  if(!G1.isValid(a)||!G2.isValid(b)||!G1.isValid(c))throw Error('WASM curve validation rejected');mark('wasmEncodingMs');
  for(const p of [a,c]){tm.setBuff(point,G1.toJacobian(p));if(!e.tiliplex_g1m_validateAffine(point))throw Error('G1 subgroup validation rejected');}mark('subgroupChecksMs');
  const x=skipMsm?G1.zero:G1.add(tables.evaluate(decoded.signals),ic[0]);mark('publicInputMsmMs');
  for(const [p,dest]of [[a,pa],[x,px],[c,pc]]){tm.setBuff(point,norm1(p));e.bls12381_prepareG1(point,dest);}
  tm.setBuff(point,norm2(b));if(!e.research_prepareG2Checked(point,qb))throw Error('G2 subgroup validation rejected');mark('pointPreparationMs');return {a,b,c,x};
 }
 function rawResidue(){e.tiliplex_miller3(pa,qb,px,qg,pc,qd,raw);e.ftm_mul(raw,targetInv,raw);return tm.getBuff(raw,576);}
 const state=()=>({heapPointer:tm.u32[0],memoryBytes:tm.memory.buffer.byteLength,fallbacks:tm.u32[metadata.fallbackCounter/4],preparationFallbacks:tm.u32[metadata.checkedPreparation.fallbackCounter/4]});
 return {curve,tm,e,p:{point,pa,px,pc,qb,qg,qd,raw,targetInv,expected,d,s,hintRaw,extra},preparePoints,rawResidue,state,end,key,ic,norm1,norm2,preparation:{...tables.preparation,residueMode:metadata.residue.mode,hintBytes:864,wireFormat:'tiliplex-residue-v2',hintTrust:'untrusted; canonicality, nonzero and relation checked every proof',fixedTarget:'inverse raw Miller alpha/beta preimage',normalizedFixedLines:false,checkedG2Preparation:true,proofCaching:false,msmResultCaching:false,singleThread:true,producerQualified:false}};
}
