import {prepareCore} from './core.mjs';import {prepareGt} from './gt.mjs';import {decodeForWasm,decodePlainOwned} from './packet.mjs';import {checkDecodedHeaderBinding} from './header-digest.mjs';
export async function prepareResearchVerifier(bytes,metadata,key,count){
 const config=metadata.v16;if(!config||config.batch)throw Error('Wrong single-proof kernel');
 const core=await prepareCore(bytes,metadata,key,count,{skipMsm:!!config.gt}),{e,tm,p}=core,gt=config.gt?prepareGt(core,count,{windowBits:config.gt,full:!!config.full}):null;
 let cursor=p.extra;const take=n=>{const p0=cursor;cursor+=n;return p0;},target=take(576),diagnosticScratch=take(576),rp=[take(168),take(168),take(168)],rq=[take(23184),take(23184),take(23184)],rd=take(672),rt=take(672),rr=take(672);if(cursor>p.extra+131072)throw Error('Resident workspace exceeded');
 tm.setBuff(target,tm.getBuff(p.targetInv,576));
 if(config.bits){e.v16_toResident(p.qg,rq[1],414);e.v16_toResident(p.qd,rq[2],414);if(!gt)e.v16_toResident(target,rt,12);}
 let busy=false,closed=false;
 async function check(input,profile=false,mode="configured"){
  if(busy)throw Error('Sequential verifier calls required');busy=true;const stages={};let clock=profile?performance.now():0;const mark=n=>{if(profile){const t=performance.now();stages[n]=t-clock;clock=t;}};
  try{
   if(closed)throw Error('Verifier closed');if(tm.oldPFree!==0||tm.u32[0]!==core.end)throw Error('Workspace ownership violated');
   const decoded=config.full?decodePlainOwned(input,count):decodeForWasm(input,count);
   if(!config.full){tm.setBuff(p.hintRaw,decoded.hintBytes);if(!e.v16_decodeQuotient(p.hintRaw,p.d))throw Error('Invalid quotient hint');}mark('decodeMs');
   if(count===2&&!await checkDecodedHeaderBinding(decoded))throw Error('Header mismatch');mark('headerBindingMs');core.preparePoints(decoded,mark);
   if(gt){tm.setBuff(target,gt.evaluate(decoded.signals));mark('gtTableMs');}
   const mask=5|(e.g1m_isZero(p.px)?0:2);let accepted;
   if(mode!=="configured"){
    if(config.bits||config.gt||config.full||!["standalone","embedded-original","embedded-compact"].includes(mode))throw Error("Unsupported diagnostic mode");
    if(mode==="standalone"){e.tiliplex_miller3(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.raw);e.v15_powX(p.d,diagnosticScratch);e.ftm_mul(p.raw,diagnosticScratch,p.raw);}
    else if(mode==="embedded-original")e.v15_millerEmbedded(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.d,p.raw);
    else e.v16_miller(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.d,mask,p.raw);
    mark("diagnosticMillerAndPowerMs");accepted=!!e.v16_finish(p.raw,p.d,target);mark("residueCheckMs");return {accepted,stages};
   }
   if(config.full){e.tiliplex_miller3(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.raw);mark('millerLoopMs');e.bls12381_finalExponentiation(p.raw,p.raw);accepted=!!e.ftm_eq(p.raw,target);mark('finalExponentiationMs');}
   else if(config.bits){
    for(const [src,dst]of [[p.pa,rp[0]],[p.px,rp[1]],[p.pc,rp[2]]])e.v16_toResident(src,dst,3);
    e.v16_toResident(p.qb,rq[0],414);e.v16_toResident(p.d,rd,12);if(gt)e.v16_toResident(target,rt,12);mark('residentBoundaryMs');
    e.v16_miller(rp[0],rq[0],rp[1],rq[1],rp[2],rq[2],rd,mask,rr);mark('millerLoopMs');accepted=!!e.v16_residentFinish(rr,rd,rt);mark('residueCheckMs');
   }else{e.v16_miller(p.pa,p.qb,p.px,p.qg,p.pc,p.qd,p.d,mask,p.raw);mark('millerLoopMs');accepted=!!e.v16_finish(p.raw,p.d,target);mark('residueCheckMs');}
   return {accepted,stages};
  }catch(error){return {accepted:false,stages,error:String(error.message??error)};}finally{busy=false;}
 }
 return {verify:async x=>(await check(x)).accepted,profile:x=>check(x,true),verifyAs:(x,mode)=>check(x,false,mode).then(r=>r.accepted),profileAs:(x,mode)=>check(x,true,mode),close(){closed=true;},diagnosticState:core.state,backend:'v16-'+metadata.variant,preparation:{...core.preparation,...gt?.preparation,quotientHintBytes:config.full?0:289,extraWitnessBytes:config.full?0:289,resident:metadata.additional.tower??null,schedule:metadata.additional.schedule,pointValidationArithmetic:'unchanged original 48-byte field',proofCaching:false,msmResultCaching:false}};
}
