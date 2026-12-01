// v10 pairing workspace: normalized fixed-key lines and checked dynamic G2 preparation.
import {normalizeFixedQ} from './normalized-fixed-lines.mjs';
// Own a fixed workspace on an exclusively owned curve. No proof/result cache.
// Caller validates the key and G1 proof points. This adapter validates B's G2
// subgroup while preparing its lines, before the Miller loop can run.
export function prepareResidentPairing(curve,{alpha,beta,gamma,delta},{shared=true,forceNormalizationFallbackForTesting=false,normalizedFixedLines=true,checkedG2Preparation=true}={}) {
  const {tm,G1,G2,Gt}=curve,e=tm.instance.exports;
  if(tm.oldPFree!==0||curve.prePSize!==288||curve.preQSize!==20448||Gt.n8!==576)throw Error('Unsupported private curve layout');
  if(shared&&typeof e.tiliplex_miller3!=='function')throw Error('Shared Miller kernel missing');
  const norm1=p=>G1.toJacobian(G1.toAffine(p)),norm2=p=>G2.toJacobian(G2.toAffine(p));
  const target=curve.pairing(alpha,beta),ng=norm2(G2.neg(gamma)),nd=norm2(G2.neg(delta));
  const start=tm.u32[0],point=tm.alloc(288),pa=tm.alloc(288),px=tm.alloc(288),pc=tm.alloc(288),qb=tm.alloc(20448),qg=tm.alloc(20448),qd=tm.alloc(20448),r=tm.alloc(576),temp=tm.alloc(576),expected=tm.allocBuff(target),end=tm.u32[0];
  // ffjavascript's allocator does not grow or bounds-check this memory.
  if(end+65536>tm.memory.buffer.byteLength)throw Error('Insufficient pairing workspace');
  tm.setBuff(point,ng);e.bls12381_prepareG2(point,qg);tm.setBuff(point,nd);e.bls12381_prepareG2(point,qd);
  const qgn=normalizedFixedLines?normalizeFixedQ(curve,qg,{forceZeroForTesting:forceNormalizationFallbackForTesting}):null,qdn=normalizedFixedLines?normalizeFixedQ(curve,qd):null;const normalized=qgn!==null&&qdn!==null;
  let active=false;
  function check(a,b,x,c,profile=false) {
    if(active||tm.oldPFree!==0||tm.u32[0]<end)throw Error('Pairing workspace ownership violated');
    active=true;const stages={};let t=profile?performance.now():0;
    const mark=name=>{if(profile){const next=performance.now();stages[name]=next-t;t=next;}};
    try {
      // toAffine is required for X: the fixed-base MSM can return non-unit Z.
      for(const [p,dest]of [[a,pa],[x,px],[c,pc]]){tm.setBuff(point,norm1(p));e.bls12381_prepareG1(point,dest);}
      tm.setBuff(point,norm2(b));if(checkedG2Preparation){if(!e.research_prepareG2Checked(point,qb))return {accepted:false,stages};}else e.bls12381_prepareG2(point,qb);mark('pointPreparationMs');
      if(shared){if(normalized)e.research_miller3_normalized(pa,qb,px,qgn,pc,qdn,r);else e.tiliplex_miller3(pa,qb,px,qg,pc,qd,r);}
      else {
        e.bls12381_millerLoop(pa,qb,r);
        // X can legitimately be the identity, including on accepted statements.
        if(!e.g1m_isZero(px)){e.bls12381_millerLoop(px,qg,temp);e.ftm_mul(r,temp,r);}
        e.bls12381_millerLoop(pc,qd,temp);e.ftm_mul(r,temp,r);
      }
      mark('millerLoopMs');e.bls12381_finalExponentiation(r,r);mark('finalExponentiationMs');
      const accepted=Boolean(e.ftm_eq(r,expected));mark('targetComparisonMs');return {accepted,stages};
    }finally{active=false;}
  }
  // Check the raw workspace path with the same validated key before use.
  tm.setBuff(point,norm1(alpha));e.bls12381_prepareG1(point,pa);
  tm.setBuff(point,norm2(beta));e.bls12381_prepareG2(point,qb);
  e.bls12381_millerLoop(pa,qb,r);e.bls12381_finalExponentiation(r,r);
  if(!e.ftm_eq(r,expected))throw Error('Resident pairing self-check failed');
  return {check,preparation:{normalizedFixedLines:normalized,checkedG2Preparation,workspaceBytes:tm.u32[0]-start,fixedPreparedBytes:2*20448+576,preparedBufferCopiesPerProof:0,pairingWorkspace:'private curve lifetime; proof buffers overwritten on every call'}};
}
