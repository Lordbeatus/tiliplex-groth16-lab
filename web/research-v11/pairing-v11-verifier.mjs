import {buildEngine} from '../../vendor/research-v8/ffjavascript.js';
import {bls12_381} from '../../vendor/research-v8/noble-curves/bls12-381.js';
import {decodePacket,g1Coordinates,g2Coordinates,checkScheme} from './encoding.mjs';
import {decodeBinaryPacket} from './binary.mjs';
import {checkDecodedHeaderBinding} from './header-digest.mjs';
import {prepareFixedBaseMsm} from './fixed-base.mjs';
import {prepareResidentPairing} from './pairing-v11.mjs';

export async function createResearchCurve(bytes,metadata){
  if(metadata.version!==11||metadata.fieldArithmetic!=='wasmcurves-0.2.2-original'||!metadata.compressed||!Number.isSafeInteger(metadata.checkedPreparation?.fallbackCounter))throw Error('Unsupported research kernel');
  const wasm={...metadata.wasm,code:new Uint8Array(bytes)},q=BigInt(wasm.q),r=BigInt(wasm.r);
  return buildEngine({name:'bls12381',wasm,q,r,n8q:48,n8r:32,singleThread:true,
    cofactorG1:0x396c8c005555e1568c00aaab0000aaabn,
    cofactorG2:0x5d543a95414e7f1091d50792876a202cd91de4547085abaa68a205b2e5a7ddfa628f1cb4d9e82ef21537e293a6691ae1616ec6e786f0c70cf1c38e31c7238e5n});
}

// All variants keep canonical decoding, header binding, curve/nonidentity/subgroup
// validation, fixed-base MSM, and the complete pairing equation. G2 membership
// moves into guarded line preparation; it is never omitted.
export async function prepareResearchVerifier(bytes,metadata,suppliedKey,count,{shared=true,pointChecks='wasm',forceNormalizationFallbackForTesting=false}={}){
  if(!['noble','wasm'].includes(pointChecks))throw Error('Unsupported validation engine');
  const key=structuredClone(suppliedKey);checkScheme(key);
  if(![1,2,16].includes(count)||key.nPublic!==count||!Array.isArray(key.IC)||key.IC.length!==count+1)throw Error('Unsupported key shape');
  const valid1=d=>{const p=bls12_381.G1.ProjectivePoint.fromAffine(d);p.assertValidity();if(p.equals(bls12_381.G1.ProjectivePoint.ZERO))throw Error('G1 identity rejected');};
  const valid2=d=>{const p=bls12_381.G2.ProjectivePoint.fromAffine(d);p.assertValidity();if(p.equals(bls12_381.G2.ProjectivePoint.ZERO))throw Error('G2 identity rejected');};
  valid1(g1Coordinates(key.vk_alpha_1));for(const p of key.IC)valid1(g1Coordinates(p));
  for(const p of [key.vk_beta_2,key.vk_gamma_2,key.vk_delta_2])valid2(g2Coordinates(p));
  const curve=await createResearchCurve(bytes,metadata),{G1,G2}=curve;
  const {normalizedFixedLines,checkedG2Preparation}=metadata.features;
  const nested=a=>a.map(x=>Array.isArray(x)?nested(x):BigInt(x));
  const pairing=prepareResidentPairing(curve,{alpha:G1.fromObject(nested(key.vk_alpha_1)),beta:G2.fromObject(nested(key.vk_beta_2)),gamma:G2.fromObject(nested(key.vk_gamma_2)),delta:G2.fromObject(nested(key.vk_delta_2))},{shared,forceNormalizationFallbackForTesting,normalizedFixedLines,checkedG2Preparation});
  const checkPoint=curve.tm.alloc(288),e=curve.tm.instance.exports;
  if(checkPoint+288>curve.tm.memory.buffer.byteLength)throw Error('Subgroup workspace overflow');
  const validWasm=(group,p)=>{curve.tm.setBuff(checkPoint,curve[group].toJacobian(p));if(!e['tiliplex_'+(group==='G1'?'g1m':'g2m')+'_validateAffine'](checkPoint))throw Error('WASM subgroup validation rejected');};
  const ic=key.IC.map(p=>G1.fromObject(nested(p))),tables=prepareFixedBaseMsm(G1,ic.slice(1),{scalarBits:count===2?128:255});
  let busy=false,closed=false;
  async function check(packet,profile=false){
    if(busy)throw Error('Sequential verifier calls required');busy=true;
    const stages={};let t=profile?performance.now():0;
    const mark=n=>{if(profile){const next=performance.now();stages[n]=next-t;t=next;}};
    try{
      if(closed)throw Error('Verifier closed');
      const d=typeof packet==='string'?decodePacket(packet,count):decodeBinaryPacket(packet,count);mark('decodeMs');
      if(count===2&&!await checkDecodedHeaderBinding(d))throw Error('Header mismatch');mark('headerBindingMs');
      if(pointChecks==='noble'){valid1(d.a);valid2(d.b);valid1(d.c);mark('subgroupChecksMs');}
      const a=G1.fromObject([d.a.x,d.a.y,1n]),b=G2.fromObject([[d.b.x.c0,d.b.x.c1],[d.b.y.c0,d.b.y.c1],[1n,0n]]),c=G1.fromObject([d.c.x,d.c.y,1n]);
      if(!G1.isValid(a)||!G2.isValid(b)||!G1.isValid(c))throw Error('WASM point validation rejected');mark('wasmEncodingMs');
      if(pointChecks==='wasm'){validWasm('G1',a);if(!checkedG2Preparation)validWasm('G2',b);validWasm('G1',c);mark('subgroupChecksMs');}
      const x=G1.add(tables.evaluate(d.signals),ic[0]);mark('publicInputMsmMs');
      const result=pairing.check(a,b,x,c,profile);if(profile)Object.assign(stages,result.stages);
      return {accepted:result.accepted,stages};
    }catch(error){return {accepted:false,stages,error:String(error.message??error)};}finally{busy=false;}
  }
  return {verify:async p=>(await check(p)).accepted,profile:p=>check(p,true),close(){closed=true;},
    backend:'pairing-v11-'+metadata.variant+'-'+metadata.fieldArithmetic+'-resident-'+(shared?'shared':'separate')+'-miller-'+(metadata.compressed?'compressed':'original')+'-finalexp-'+pointChecks+'-checks',
    preparation:{...tables.preparation,...pairing.preparation,fieldArithmetic:metadata.fieldArithmetic,features:metadata.features,sharedMiller:shared,compressedFinalExponentiation:metadata.compressed,subgroupChecks:pointChecks==='noble'?'noble-curves 1.9.7 (unchanged)':(checkedG2Preparation?'G1 original WASM predicate; G2 guarded checked preparation':'original WASM G1/G2 predicates'),proofCaching:false,singleThread:true},
    diagnosticState:()=>({preparationFallbacks:curve.tm.u32[metadata.checkedPreparation.fallbackCounter/4],heapPointer:curve.tm.u32[0],memoryBytes:curve.tm.memory.buffer.byteLength,fallbacks:metadata.fallbackCounter===null?0:curve.tm.u32[metadata.fallbackCounter/4]})};
}
