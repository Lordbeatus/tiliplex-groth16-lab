// Test-only affine BLS12-381 G1 arithmetic. Deliberately independent of both
// noble and ffjavascript; this is NOT used by the production verifier.
import {FQ} from '../src/encoding.mjs';
export const BASE={
  x:BigInt('0x17f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb'),
  y:BigInt('0x08b3f481e3aaa0f1a09e30ed741d8ae4fcf5e095d5d00af600db18cb2c04b3edd03cc744a2888ae40caa232946c5e7e1')};
const mod=n=>(n%FQ+FQ)%FQ;
function inverse(n) {
  let a=mod(n),b=FQ,x=1n,y=0n;
  if(a===0n)throw Error('Zero inverse');
  while(b){const q=a/b;[a,b]=[b,a-q*b];[x,y]=[y,x-q*y];}
  if(a!==1n)throw Error('Noninvertible value');
  return mod(x);
}
export function add(p,q) {
  if(!p)return q;if(!q)return p;
  if(p.x===q.x&&mod(p.y+q.y)===0n)return null;
  const slope=p.x===q.x?mod(3n*p.x*p.x*inverse(2n*p.y)):mod((q.y-p.y)*inverse(q.x-p.x));
  const x=mod(slope*slope-p.x-q.x);return {x,y:mod(slope*(p.x-x)-p.y)};
}
export function multiply(point,n) {
  let result=null,scaled=point;
  while(n){if(n&1n)result=add(result,scaled);scaled=add(scaled,scaled);n>>=1n;}
  return result;
}
function write(value,bytes,offset) {
  for(let i=0;i<48;i++){bytes[offset+i]=Number(value&255n);value>>=8n;}
}
function read(bytes,offset) {
  let n=0n;for(let i=47;i>=0;i--)n=(n<<8n)|BigInt(bytes[offset+i]);return n;
}
export function encode(p) {
  const out=new Uint8Array(144);
  write(p?.x??0n,out,0);write(p?.y??1n,out,48);write(p?1n:0n,out,96);return out;
}
export function decode(bytes) {
  const z=read(bytes,96);if(!z)return null;
  const inv=inverse(z),inv2=mod(inv*inv);
  return {x:mod(read(bytes,0)*inv2),y:mod(read(bytes,48)*inv2*inv)};
}
export function referenceG1() {
  let calls=0;
  return {F:{n8:48},toJacobian:p=>{
      if(p.byteLength!==96)return new Uint8Array(p);
      const out=new Uint8Array(144);out.set(p);out[96]=1;return out;
    },isZero:p=>read(p,96)===0n,
    neg:p=>{const q=decode(p);return encode(q?{x:q.x,y:mod(-q.y)}:null)},
    add:(p,q)=>{calls++;return encode(add(decode(p),decode(q)))},
    calls:()=>calls};
}
export function onCurve(p){return p===null||mod(p.y*p.y-p.x*p.x*p.x-4n)===0n;}
