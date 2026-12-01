// Strict canonical, prime-order-key Ed25519 reference used by the witness
// builder. Circuit verification is implemented separately in ed25519-r1cs.
import {createHash,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {mod,pow,inverse} from './r1cs.mjs';
export const ED_P=(1n<<255n)-19n;
export const ED_L=(1n<<252n)+27742317777372353535851937790883648493n;
export const ED_D=mod(-121665n*inverse(121666n,ED_P),ED_P);
export const ED_I={x:0n,y:1n,z:1n,t:0n};
export const ED_G={x:15112221349535400772501151409588531511454012693041857206046113283949847762202n,y:46316835694926478169428394003475163141307993866256225615783033603165251855960n,z:1n,t:0n};
ED_G.t=ED_G.x*ED_G.y%ED_P;
export function edAdd(p,q){
  const m=x=>mod(x,ED_P),a=m((p.y-p.x)*(q.y-q.x)),b=m((p.y+p.x)*(q.y+q.x)),c=m(2n*ED_D*p.t*q.t),d=m(2n*p.z*q.z);
  const e=m(b-a),f=m(d-c),g=m(d+c),h=m(b+a);
  return {x:m(e*f),y:m(g*h),z:m(f*g),t:m(e*h)};
}
export function edMul(p,n){let q=ED_I;for(;n;n>>=1n,p=edAdd(p,p))if(n&1n)q=edAdd(q,p);return q;}
export const edEqual=(p,q)=>mod(p.x*q.z-q.x*p.z,ED_P)===0n&&mod(p.y*q.z-q.y*p.z,ED_P)===0n&&p.z!==0n&&q.z!==0n;
export const little=bytes=>[...bytes].reduceRight((n,v)=>(n<<8n)|BigInt(v),0n);
export function edDecode(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length!==32)throw Error('Wrong Ed25519 point size');
  const n=little(bytes),signBit=n>>255n,y=n&((1n<<255n)-1n);
  if(y>=ED_P)throw Error('Noncanonical Ed25519 point');
  const x2=mod((y*y-1n)*inverse(ED_D*y*y+1n,ED_P),ED_P);
  let x=pow(x2,(ED_P+3n)/8n,ED_P);
  if(x*x%ED_P!==x2)x=x*pow(2n,(ED_P-1n)/4n,ED_P)%ED_P;
  if(x*x%ED_P!==x2||x===0n&&signBit!==0n)throw Error('Invalid Ed25519 point');
  if((x&1n)!==signBit)x=ED_P-x;
  return {x,y,z:1n,t:x*y%ED_P};
}
export function validateEdKey(bytes){const p=edDecode(bytes);if(edEqual(p,ED_I)||!edEqual(edMul(p,ED_L),ED_I))throw Error('Ed25519 key is not nonidentity prime order');return p;}
export function verifyEdSignature(publicKey,message,signature){
  try{
    if(!(signature instanceof Uint8Array)||signature.length!==64)return false;
    const a=validateEdKey(publicKey),r=edDecode(signature.subarray(0,32)),s=little(signature.subarray(32));
    if(s>=ED_L)return false;
    const h=little(createHash('sha512').update(signature.subarray(0,32)).update(publicKey).update(message).digest())%ED_L;
    return edEqual(edMul(ED_G,s),edAdd(r,edMul(a,h)));
  }catch{return false;}
}
export function fixtureKey(label){
  const seed=createHash('sha256').update('TILIPLEX-TEST-KEY-v1\0'+label).digest();
  const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),format:'der',type:'pkcs8'});
  const publicKey=createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32);
  validateEdKey(publicKey);return {publicKey:Buffer.from(publicKey),sign:message=>sign(null,message,key)};
}
