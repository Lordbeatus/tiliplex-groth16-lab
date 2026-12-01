import {decodePacket,g1Coordinates,g2Coordinates,checkScheme,COUNTS} from './encoding.mjs';
import {decodeBinaryPacket} from './binary.mjs';
import {checkDecodedHeaderBinding} from './header-digest.mjs';
export async function prepareMclVerifier(m,vk,count,{directCoordinates=false,singleValidation=false}={}){
 if(singleValidation&&!directCoordinates)throw Error('Single validation requires direct coordinate loading');
 checkScheme(vk);if(![...COUNTS,2].includes(count)||vk.nPublic!==count||vk.IC.length!==count+1)throw Error('Wrong key shape');
 const g1=d=>{const p=new m.G1();p.setStr(`1 ${d.x} ${d.y}`,10);if(!p.isValid()||!p.isValidOrder()||p.isZero())throw Error('Invalid G1');return p;};
 const g2=d=>{const p=new m.G2();p.setStr(`1 ${d.x.c0} ${d.x.c1} ${d.y.c0} ${d.y.c1}`,10);if(!p.isValid()||!p.isValidOrder()||p.isZero())throw Error('Invalid G2');return p;};
 const ic=vk.IC.map(p=>g1(g1Coordinates(p))),alpha=g1(g1Coordinates(vk.vk_alpha_1)),beta=g2(g2Coordinates(vk.vk_beta_2));
 const gamma=m.neg(g2(g2Coordinates(vk.vk_gamma_2))),delta=m.neg(g2(g2Coordinates(vk.vk_delta_2)));
 const target=m.pairing(alpha,beta),gp=new m.PrecomputedG2(gamma),dp=new m.PrecomputedG2(delta);
 const inputBytes=new Uint8Array(48),inputView=new DataView(inputBytes.buffer),field=new m.Fp(),field2=new m.Fp2(),one=new m.Fp(),one2=new m.Fp2();one.setInt(1);one2.setInt(1,0);
 const proofA=new m.G1(),proofB=new m.G2(),proofC=new m.G1(),scalarScratch=Array.from({length:count},()=>new m.Fr());
 const little=(n,width)=>{for(let i=0;i<width;i+=8){inputView.setBigUint64(i,n&0xffffffffffffffffn,true);n>>=64n;}return inputBytes.subarray(0,width);};
 const fp=n=>{field.setLittleEndian(little(n,48));return field;};
 const fp2=d=>{field2.set_a(fp(d.c0));field2.set_b(fp(d.c1));return field2;};
 // isValid includes the subgroup check when verifyOrder is enabled.
 // Reset both flags after the asynchronous header check, before this synchronous
 // validation/arithmetic section; do not rely on module-global defaults.
 const enableOrderChecks=()=>{m.verifyOrderG1(true);m.verifyOrderG2(true);};
 const directG1=(p,d)=>{p.setX(fp(d.x));p.setY(fp(d.y));p.setZ(one);if(!p.isValid()||(!singleValidation&&!p.isValidOrder())||p.isZero())throw Error('Invalid G1');return p;};
 const directG2=(p,d)=>{p.setX(fp2(d.x));p.setY(fp2(d.y));p.setZ(one2);if(!p.isValid()||(!singleValidation&&!p.isValidOrder())||p.isZero())throw Error('Invalid G2');return p;};
 let closed=false,busy=false;
 return {backend:'mcl-wasm-2.5.0-mixed-two-plus-one'+(directCoordinates?'-direct-coordinates':'')+(singleValidation?'-single-validation':''),async verify(packet,stages=null){
 let checkpoint=stages?performance.now():0;const mark=name=>{if(stages){const now=performance.now();stages[name]=now-checkpoint;checkpoint=now;}};
 if(closed||busy)return false;busy=true;
 try{const d=typeof packet==='string'?decodePacket(packet,count):decodeBinaryPacket(packet,count);mark("decodeMs");
 if(count===2&&!await checkDecodedHeaderBinding(d))return false;mark("headerBindingMs");
 if(singleValidation)enableOrderChecks();
 const a=directCoordinates?directG1(proofA,d.a):g1(d.a);mark("proofAValidationMs");const b=directCoordinates?directG2(proofB,d.b):g2(d.b);mark("proofBValidationMs");const c=directCoordinates?directG1(proofC,d.c):g1(d.c);mark("proofCValidationMs");
 const scalars=directCoordinates?scalarScratch:d.signals.map(s=>{const f=new m.Fr();f.setStr(String(s),10);return f;});
 if(directCoordinates)d.signals.forEach((s,i)=>scalarScratch[i].setLittleEndian(little(s,32)));
 mark("scalarEncodingMs");
 const x=m.add(ic[0],m.mulVec(ic.slice(1),scalars));mark("publicInputMsmMs");
 const left=x.isZero()?m.millerLoop(a,b):m.precomputedMillerLoop2mixed(a,b,x,gp);
 mark("mixedMillerMs");const right=m.precomputedMillerLoop(c,dp);mark("thirdMillerMs");const product=m.mul(left,right);mark("targetMultiplyMs");const final=m.finalExp(product);mark("finalExponentiationMs");const accepted=final.isEqual(target);mark("targetComparisonMs");return accepted;
 }catch{return false;}finally{busy=false;}},async profile(packet){const stages={};const accepted=await this.verify(packet,stages);return {accepted,stages};},close(){if(!closed){gp.destroy();dp.destroy();closed=true;}}};
}
