import {prepareCore} from './core.mjs';
import {decodeResiduePacketForWasm} from './packet.mjs';
import {checkDecodedHeaderBinding} from './header-digest.mjs';

export async function prepareResearchVerifier(bytes,metadata,suppliedKey,count){
 const core=await prepareCore(bytes,metadata,suppliedKey,count),{tm,e,p}=core;let busy=false,closed=false;
 async function check(packet,profile=false){
  if(busy)throw Error('Sequential verifier calls required');busy=true;
  const stages={};let t=profile?performance.now():0;
  const mark=name=>{if(profile){const next=performance.now();stages[name]=next-t;t=next;}};
  try{
   if(closed)throw Error('Verifier closed');if(tm.oldPFree!==0||tm.u32[0]!==core.end)throw Error('Workspace ownership violated');
   // Both packet and hint are fully owned/decoded before the first await.
   const decoded=decodeResiduePacketForWasm(packet,count);tm.setBuff(p.hintRaw,decoded.hintBytes);if(!e.v15_decodeHint(p.hintRaw,p.d,p.s))throw Error('Invalid canonical or zero residue hint');mark('decodeMs');
   if(count===2&&!await checkDecodedHeaderBinding(decoded))throw Error('Header mismatch');mark('headerBindingMs');
   core.preparePoints(decoded,mark);let accepted;
   if(metadata.residue.mode==='standalone'){
    e.tiliplex_miller3(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.raw);mark('millerLoopMs');
    accepted=!!e.v15_residueStandalone(p.raw,p.d,p.s,p.targetInv);mark('residueCheckMs');
   }else{
    e.v15_millerEmbedded(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.d,p.raw);mark('millerLoopMs');
    accepted=!!e.v15_residueFinish(p.raw,p.d,p.s,p.targetInv);mark('residueCheckMs');
   }
   return {accepted,stages};
  }catch(error){return {accepted:false,stages,error:String(error.message??error)};}finally{busy=false;}
 }
 return {verify:async packet=>(await check(packet)).accepted,profile:packet=>check(packet,true),close(){closed=true;},backend:'v15-residue-'+metadata.variant,preparation:core.preparation,diagnosticState:core.state};
}
