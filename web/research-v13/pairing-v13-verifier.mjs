import {bls12_381 as bls} from '../../vendor/research-v8/noble-curves/bls12-381.js';
import {sha256} from '../../vendor/research-v8/noble-hashes/sha2.js';
import {createResearchCurve} from './curve-engine.mjs';
import {decodePacket,g1Coordinates,g2Coordinates,checkScheme,FR} from './encoding.mjs';
import {decodeBinaryPacket} from './binary.mjs';
import {checkDecodedHeaderBinding,headerBytes} from './header-digest.mjs';
import {prepareFixedBaseMsm} from './fixed-base.mjs';
import {normalizeFixedQ} from './normalized-fixed-lines.mjs';

export async function prepareResearchVerifier(bytes,metadata,suppliedKey,count,{forceNormalizationFallbackForTesting=false,runtimeOverrides={},measureWork=false}={}){
 const o={...(metadata.options?.new??{}),...runtimeOverrides},key=structuredClone(suppliedKey);checkScheme(key);
 if(![1,2,16].includes(count)||key.nPublic!==count||!Array.isArray(key.IC)||key.IC.length!==count+1)throw Error('Unsupported key shape');
 const valid1=d=>{const p=bls.G1.ProjectivePoint.fromAffine(d);p.assertValidity();if(p.is0())throw Error('G1 identity rejected');},valid2=d=>{const p=bls.G2.ProjectivePoint.fromAffine(d);p.assertValidity();if(p.is0())throw Error('G2 identity rejected');};
 valid1(g1Coordinates(key.vk_alpha_1));for(const p of key.IC)valid1(g1Coordinates(p));for(const p of [key.vk_beta_2,key.vk_gamma_2,key.vk_delta_2])valid2(g2Coordinates(p));
 const curve=await createResearchCurve(bytes,metadata),{tm,G1,G2}=curve,e=tm.instance.exports,nested=a=>a.map(x=>Array.isArray(x)?nested(x):BigInt(x));
 const own1=p=>G1.toJacobian(G1.fromObject(nested(p))),own2=p=>G2.toJacobian(G2.fromObject(nested(p))),ic=key.IC.map(own1);
 const alloc=n=>{if(tm.u32[0]+n+65536>tm.memory.buffer.byteLength)throw Error('Insufficient private workspace');return tm.alloc(n);};
 const a=alloc(144),b=alloc(288),c=alloc(144),x=alloc(144),pa=alloc(288),px=alloc(288),pc=alloc(288),qb=alloc(20448),qg=alloc(20448),qd=alloc(20448),result=alloc(576),expected=alloc(576),point=alloc(288),ic0=alloc(144),scalarBytes=count===2?16:32,scalars=alloc(count*scalarBytes),packetBuffer=alloc(16+384+count*scalarBytes+64);
 tm.setBuff(ic0,ic[0]);tm.setBuff(expected,curve.pairing(G1.fromObject(nested(key.vk_alpha_1)),G2.fromObject(nested(key.vk_beta_2))));
 tm.setBuff(point,G2.toJacobian(G2.neg(G2.fromObject(nested(key.vk_gamma_2)))));e.bls12381_prepareG2(point,qg);tm.setBuff(point,G2.toJacobian(G2.neg(G2.fromObject(nested(key.vk_delta_2)))));e.bls12381_prepareG2(point,qd);
 const qgn=metadata.features.normalizedFixedLines?normalizeFixedQ(curve,qg,{forceZeroForTesting:forceNormalizationFallbackForTesting}):null,qdn=metadata.features.normalizedFixedLines?normalizeFixedQ(curve,qd):null,normalized=qgn!==null&&qdn!==null;
 // The1/2-input phone path fits the fixed25-page engine. Larger keys use the
 // original bounded JS tables; this fallback is explicit in preparation data.
 const residentMsm=!!o.residentMsm&&count<=2,windows=(count===2?32:64)+(o.signedTables?1:0),entries=o.signedTables?8:15,pointStride=o.affineTables?96:144,tableCount=count*windows*entries;
 let table=null,jsTables=null;
 if(residentMsm){
  const raw=alloc(tableCount*144);let offset=raw;
  for(const base of ic.slice(1)){let scale=base;for(let j=0;j<windows;j++){let p=scale;for(let k=1;k<=entries;k++){tm.setBuff(offset,p);offset+=144;if(k<entries)p=G1.add(p,scale);}if(j+1<windows)for(let k=0;k<4;k++)scale=G1.add(scale,scale);}}
  if(o.affineTables){table=alloc(tableCount*96);const save=tm.u32[0],prefix=alloc(tableCount*48);e.v13_affinize(raw,table,prefix,tableCount);tm.u8.copyWithin(raw,table,table+tableCount*96);table=raw;tm.u32[0]=raw+tableCount*96;}
  else table=raw;
 }else jsTables=prepareFixedBaseMsm(G1,ic.slice(1),{scalarBits:count===2?128:255});
 const workspaceEnd=tm.u32[0],stagesPrep={fixedBaseTableBytes:residentMsm?tableCount*pointStride:jsTables.preparation.fixedBaseTableBytes,residentMsm,affineTables:residentMsm&&!!o.affineTables,signedTables:residentMsm&&!!o.signedTables,seedIc:residentMsm&&!!o.seedIc,countGreaterThanTwoUsesOriginalMsm:count>2,normalizedFixedLines:normalized,checkedG2Preparation:true,proofCaching:false,msmResultCaching:false,features:o};
 const work={setBuffCalls:0,setBuffBytes:0,getBuffCalls:0,getBuffBytes:0,coordinateIntegerDecodes:0,webcryptoDigests:0,synchronousDigests:0};
 if(measureWork){const put=tm.setBuff.bind(tm),get=tm.getBuff.bind(tm);tm.setBuff=(p,b)=>{work.setBuffCalls++;work.setBuffBytes+=b.byteLength;return put(p,b);};tm.getBuff=(p,n)=>{work.getBuffCalls++;work.getBuffBytes+=n;return get(p,n);};}
 let busy=false,closed=false;
 const putSignals=signals=>{for(let i=0;i<count;i++){let v=signals[i];if(typeof v!=='bigint'||v<0n||v>=FR||(count===2&&v>=1n<<128n))throw Error('Noncanonical scalar');for(let j=0;j<scalarBytes;j++){tm.u8[scalars+i*scalarBytes+j]=Number(v&255n);v>>=8n;}}};
 function decode(packet){
  if(o.binaryCodec&&typeof packet!=='string'){
   const raw=packet instanceof ArrayBuffer?new Uint8Array(packet):packet;if(!(raw instanceof Uint8Array)||!(raw.buffer instanceof ArrayBuffer))throw Error('Expected exclusive binary buffer');
   const headerLength=count===2?64:0,expected=400+count*scalarBytes+headerLength;if(raw.length!==expected)throw Error('Binary length');const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),prefix=[84,76,80,66,1,0,count===2?1:0,scalarBytes];
   for(let j=0;j<8;j++)if(raw[j]!==prefix[j])throw Error('Binary framing');if(v.getUint16(8)!==count||v.getUint16(10)!==headerLength||v.getUint32(12)!==expected)throw Error('Binary framing');
   tm.setBuff(packetBuffer,raw);if(!e.v13_decode(packetBuffer,a,b,c,scalars,count,scalarBytes))throw Error('Noncanonical field');
   // Header and public signals are snapshotted in owned memory before anyawait.
   if(count===2){const header=tm.u8.slice(packetBuffer+expected-64,packetBuffer+expected),signals=o.syncCheck?undefined:[0n,0n];if(!o.syncCheck)for(let i=0;i<2;i++)for(let j=0;j<16;j++)signals[i]=signals[i]<<8n|BigInt(tm.u8[scalars+16*i+15-j]);return {header,signals,scalarWire:tm.u8.subarray(packetBuffer+400,packetBuffer+432)};}
   return null;
  }
  const d=typeof packet==='string'?decodePacket(packet,count):decodeBinaryPacket(packet,count);if(measureWork)work.coordinateIntegerDecodes+=8;
  tm.setBuff(a,G1.toJacobian(G1.fromObject([d.a.x,d.a.y,1n])));tm.setBuff(b,G2.toJacobian(G2.fromObject([[d.b.x.c0,d.b.x.c1],[d.b.y.c0,d.b.y.c1],[1n,0n]])));tm.setBuff(c,G1.toJacobian(G1.fromObject([d.c.x,d.c.y,1n])));putSignals(d.signals);return d;
 }
 function synchronousBinding(d){if(count!==2)return true;const header=typeof d.header==='string'?headerBytes(d.header):d.header;if(!(header instanceof Uint8Array)||header.length!==64)return false;if(measureWork)work.synchronousDigests++;const digest=sha256(header);if(d.scalarWire){for(let i=0;i<32;i++)if(digest[i]!==d.scalarWire[i])return false;return true;}for(let i=0;i<2;i++){let v=0n;for(let j=0;j<16;j++)v=v<<8n|BigInt(digest[i*16+j]);if(d.signals[i]!==v)return false;}return true;}
 function proceed(d,profile,stages,mark){
  if(!o.dedupCurveChecks){if(!G1.isValid(tm.getBuff(a,144))||!G2.isValid(tm.getBuff(b,288))||!G1.isValid(tm.getBuff(c,144)))return false;}mark('wasmEncodingMs');
  if(!e.tiliplex_g1m_validateAffine(a)||!e.tiliplex_g1m_validateAffine(c))return false;mark('subgroupChecksMs');
  if(residentMsm)e.v13_fixedMsm(table,scalars,count,windows,scalarBytes,ic0,x);
  else {let signals=d?.signals;if(!signals){signals=[];for(let i=0;i<count;i++){let v=0n;for(let j=scalarBytes-1;j>=0;j--)v=v<<8n|BigInt(tm.u8[scalars+i*scalarBytes+j]);signals.push(v);}}tm.setBuff(x,G1.toJacobian(G1.add(jsTables.evaluate(signals),ic[0])));}
  mark('publicInputMsmMs');
  if(o.residentPrep){e.bls12381_prepareG1(a,pa);e.bls12381_prepareG1(x,px);e.bls12381_prepareG1(c,pc);if(!e.research_prepareG2Checked(b,qb))return false;}
  else {for(const [p,dest]of [[a,pa],[x,px],[c,pc]]){tm.setBuff(point,G1.toJacobian(G1.toAffine(tm.getBuff(p,144))));e.bls12381_prepareG1(point,dest);}tm.setBuff(point,G2.toJacobian(G2.toAffine(tm.getBuff(b,288))));if(!e.research_prepareG2Checked(point,qb))return false;}
  mark('pointPreparationMs');if(normalized)e.research_miller3_normalized(pa,qb,px,qgn,pc,qdn,result);else e.tiliplex_miller3(pa,qb,px,qg,pc,qd,result);mark('millerLoopMs');e.bls12381_finalExponentiation(result,result);mark('finalExponentiationMs');const accepted=!!e.ftm_eq(result,expected);mark('targetComparisonMs');return accepted;
 }
 function entry(packet,profile){
  if(busy)return Promise.reject(Error('Sequential verifier calls required'));busy=true;
  let stages=profile?{}:null,t=profile?performance.now():0;
  const mark=profile?n=>{const n0=performance.now();stages[n]=n0-t;t=n0;}:()=>{};
  const finish=(accepted,error)=>profile?{accepted,stages,...(error?{error:String(error.message??error)}:{})}:accepted;
  try{
   if(closed)throw Error('Verifier closed');if(tm.oldPFree!==0||tm.u32[0]!==workspaceEnd)throw Error('Workspace ownership violated');const d=decode(packet);mark('decodeMs');
   if(o.syncCheck){if(!synchronousBinding(d))throw Error('Header mismatch');mark('headerBindingMs');const accepted=proceed(d,profile,stages,mark);return Promise.resolve(finish(accepted)).finally(()=>{busy=false;});}
   return (async()=>{try{if(count===2&&!(measureWork?(work.webcryptoDigests++,await checkDecodedHeaderBinding(d)):await checkDecodedHeaderBinding(d)))throw Error('Header mismatch');mark('headerBindingMs');return finish(proceed(d,profile,stages,mark));}catch(error){return finish(false,error);}finally{busy=false;}})();
  }catch(error){return Promise.resolve(finish(false,error)).finally(()=>{busy=false;});}
 }
 return {workMetrics(reset=false){const counters=Object.fromEntries(Object.entries(metadata.counters).map(([n,p])=>[n,tm.u32[p/4]]));const result={...work,counters,heapPointer:tm.u32[0],fixedBaseTableBytes:stagesPrep.fixedBaseTableBytes};if(reset){for(const k of Object.keys(work))work[k]=0;for(const p of Object.values(metadata.counters))tm.u32[p/4]=0;}return result;},verify:packet=>entry(packet,false),profile:packet=>entry(packet,true),close(){closed=true;},backend:'v13-resident-'+metadata.variant,preparation:stagesPrep,diagnosticState:()=>({heapPointer:tm.u32[0],memoryBytes:tm.memory.buffer.byteLength,fallbacks:tm.u32[metadata.fallbackCounter/4],preparationFallbacks:tm.u32[metadata.checkedPreparation.fallbackCounter/4]})};
}
