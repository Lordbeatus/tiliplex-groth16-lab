import {prepareFixedBaseGt} from './fixed-base-gt.mjs';
const q=4002409555221667393417789825735904156556882819939007885332058136124031650490837864442687629129015664037894272559787n,r=52435875175126190479447740508185965837690552500527637822603658699938581184513n;
function inv(a,m){let b=m,u=1n,v=0n;while(b){const t=a/b;[a,b]=[b,a-t*b];[u,v]=[v,u-t*v];}if(a!==1n)throw Error('Noninvertible target exponent');return (u%m+m)%m;}
const inverseExponent=inv(3n*((q**12n-1n)/r)%r,r),nested=x=>x.map(a=>Array.isArray(a)?nested(a):BigInt(a));
export function prepareGt(core,count,{windowBits=8,full=false}={}){
 const {curve,key,ic,tm,e,p}=core,{G1,G2,Gt}=curve,gamma=G2.fromObject(nested(key.vk_gamma_2)),sign=full?gamma:G2.neg(gamma),values=ic.map(x=>curve.pairing(x,sign));
 const base=full?values:values.map(x=>Gt.exp(x,inverseExponent)),constant=Gt.mul(full?tm.getBuff(p.expected,576):tm.getBuff(p.targetInv,576),base[0]),table=prepareFixedBaseGt(Gt,base.slice(1),{windowBits:count===16?4:windowBits,scalarBits:count===2?128:255});
 return {evaluate:signals=>Gt.mul(constant,table.evaluate(signals).value),preparation:{...table.preparation,publicInputMethod:full?'fixed-GT-final-target':'fixed-GT-raw-preimage',rawPreimageExponent:full?null:inverseExponent.toString(),msmResultCaching:false,proofCaching:false,scope:'Trusted key pairings only; table traffic is part of each verification.'}};
}
