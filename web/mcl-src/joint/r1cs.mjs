// Deterministic R1CS construction over the BLS12-381 scalar field. Every hint
// below is followed by algebraic/range constraints. No external truth flags.
import {createHash} from 'node:crypto';
import {openSync,writeSync,closeSync} from 'node:fs';
export const PRIME=BigInt('0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001');
export const mod=(n,p=PRIME)=>(n%p+p)%p;
export function pow(a,n,p=PRIME){let r=1n;for(a=mod(a,p);n;n>>=1n,a=a*a%p)if(n&1n)r=r*a%p;return r;}
export const inverse=(a,p=PRIME)=>a===0n?0n:pow(a,p-2n,p);
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;};
export function le(n,width=32){const b=Buffer.alloc(width);for(let i=0;i<width;i++){b[i]=Number(n&255n);n>>=8n;}if(n)throw Error('Integer encoding overflow');return b;}
const expr=(terms,value)=>({terms,value:mod(value)});
const constant=n=>expr(n===0n?[]:[[0,mod(n)]],n);
const one=constant(1n),zero=constant(0n);
export class R1CS {
  constructor({publicValues=[0n,0n],constraintFile=null,check=true,maxFailures=8}={}){
    this.values=[1n];this.constraints=0;this.failures=[];this.maxFailures=maxFailures;this.check=check;
    this.names=new Map();this.privateCount=0;this.hash=createHash('sha256');this.buffers=[];this.bufferBytes=0;this.fd=constraintFile?openSync(constraintFile,'w'):null;
    this.public=publicValues.map((v,i)=>this.wire(BigInt(v),'public.'+i));this.publicCount=publicValues.length;
  }
  c(n){return typeof n==='object'&&n?.terms?n:constant(BigInt(n));}
  wire(value,name){const id=this.values.length;this.values.push(mod(value));if(name)this.names.set(name,id);return expr([[id,1n]],value);}
  input(value,name){this.privateCount++;return this.wire(BigInt(value),name);}
  add(...args){const map=new Map();let value=0n;for(const raw of args){const a=this.c(raw);value+=a.value;for(const [id,k] of a.terms)map.set(id,mod((map.get(id)??0n)+k));}return expr([...map].filter(([,k])=>k!==0n).sort((a,b)=>a[0]-b[0]),value);}
  scale(raw,n){const a=this.c(raw),k=mod(BigInt(n));return expr(a.terms.map(([i,c])=>[i,c*k%PRIME]).filter(([,c])=>c!==0n),a.value*k);}
  sub(a,b){return this.add(a,this.scale(b,-1n));}
  mul(x,y){const a=this.c(x),b=this.c(y);if(a.terms.every(([i])=>i===0))return this.scale(b,a.value);if(b.terms.every(([i])=>i===0))return this.scale(a,b.value);const out=this.wire(a.value*b.value);this.constrain(a,b,out);return out;}
  constrain(x,y,z,label=''){
    const a=this.c(x),b=this.c(y),c=this.c(z);
    if(this.check&&mod(a.value*b.value-c.value)!==0n&&this.failures.length<this.maxFailures)this.failures.push({constraint:this.constraints,label});
    const parts=[];for(const e of [a,b,c]){parts.push(u32(e.terms.length));for(const [id,k] of e.terms)parts.push(u32(id),le(k));}
    const bytes=Buffer.concat(parts);this.hash.update(bytes);this.constraints++;
    if(this.fd!==null){this.buffers.push(bytes);this.bufferBytes+=bytes.length;if(this.bufferBytes>=1048576)this.flush();}
  }
  flush(){if(this.fd!==null&&this.bufferBytes){writeSync(this.fd,Buffer.concat(this.buffers,this.bufferBytes));this.buffers=[];this.bufferBytes=0;}}
  eq(a,b,label='equality'){this.constrain(this.sub(a,b),one,zero,label);}
  bit(a){a=this.c(a);this.constrain(a,this.sub(a,one),zero,'boolean');return a;}
  bits(a,n){a=this.c(a);if(a.bitCache?.has(n))return a.bitCache.get(n);if(a.terms.every(([i])=>i===0)){if(a.value>=(1n<<BigInt(n)))throw Error('Constant outside bit range');return Array.from({length:n},(_,i)=>this.c((a.value>>BigInt(i))&1n));}
    const bits=Array.from({length:n},(_,i)=>this.bit(this.wire((a.value>>BigInt(i))&1n)));
    this.eq(this.pack(bits),a,'bit decomposition');(a.bitCache??=new Map()).set(n,bits);return bits;
  }
  pack(bits){return this.add(...bits.map((v,i)=>this.scale(v,1n<<BigInt(i))));}
  uint(value,n,name){const a=this.input(value,name);this.bits(a,n);return a;}
  not(a){return this.sub(one,a);}
  and(a,b){return this.mul(a,b);}
  or(a,b){return this.sub(this.add(a,b),this.mul(a,b));}
  xor(a,b){return this.sub(this.add(a,b),this.scale(this.mul(a,b),2n));}
  select(bit,yes,no){return this.add(no,this.mul(bit,this.sub(yes,no)));}
  isZero(a){a=this.c(a);const z=this.bit(this.wire(a.value===0n?1n:0n)),inv=this.wire(inverse(a.value));this.constrain(a,z,zero,'zero test');this.constrain(a,inv,this.not(z),'zero inverse');return z;}
  equal(a,b){return this.isZero(this.sub(a,b));}
  lt(a,b,n){const bits=this.bits(this.add(this.sub(a,b),1n<<BigInt(n)),n+1);return this.not(bits[n]);}
  lessConstant(bits,limit){
    let same=one,less=zero;
    for(let i=bits.length-1;i>=0;i--){if((limit>>BigInt(i))&1n){less=this.add(less,this.mul(same,this.not(bits[i])));same=this.mul(same,bits[i]);}else same=this.mul(same,this.not(bits[i]));}
    return less;
  }
  bytes(a,count){const bits=this.bits(a,count*8);return Array.from({length:count},(_,i)=>bits.slice((count-1-i)*8,(count-i)*8));}
  inputBytes(bytes,name){return [...bytes].map((v,i)=>this.bits(this.input(BigInt(v),name+'.'+i),8));}
  byteConstants(bytes){return [...bytes].map(v=>Array.from({length:8},(_,i)=>this.c((v>>i)&1)));}
  finish(){this.flush();if(this.fd!==null){closeSync(this.fd);this.fd=null;}return {wires:this.values.length,publicSignals:this.publicCount,privateInputs:this.privateCount,constraints:this.constraints,constraintSha256:this.hash.digest('hex'),failed:this.failures};}
}
export function writeR1CS(file,constraintFile,summary){
  const {readFileSync}=process.getBuiltinModule('node:fs');
  const fd=openSync(file,'w');
  try{
    writeSync(fd,Buffer.concat([Buffer.from('r1cs'),u32(1),u32(3),u32(1),u64(64),u32(32),le(PRIME),u32(summary.wires),u32(summary.publicSignals),u32(0),u32(0),u64(summary.wires),u32(summary.constraints)]));
    const fs=process.getBuiltinModule('node:fs'),size=fs.statSync(constraintFile).size;
    writeSync(fd,Buffer.concat([u32(2),u64(size)]));
    const input=openSync(constraintFile,'r');try{const block=Buffer.alloc(1048576);let n;while((n=fs.readSync(input,block,0,block.length,null)))writeSync(fd,block.subarray(0,n));}finally{closeSync(input);}
    writeSync(fd,Buffer.concat([u32(3),u64(summary.wires*8)]));
    for(let start=0;start<summary.wires;start+=8192){const count=Math.min(8192,summary.wires-start),b=Buffer.alloc(count*8);for(let i=0;i<count;i++)b.writeBigUInt64LE(BigInt(start+i),8*i);writeSync(fd,b);}
  }finally{closeSync(fd);}
}
export function writeWitness(file,values){
  const fd=openSync(file,'w');try{
    writeSync(fd,Buffer.concat([Buffer.from('wtns'),u32(2),u32(2),u32(1),u64(40),u32(32),le(PRIME),u32(values.length),u32(2),u64(values.length*32)]));
    for(let at=0;at<values.length;at+=4096)writeSync(fd,Buffer.concat(values.slice(at,at+4096).map(v=>le(v))));
  }finally{closeSync(fd);}
}
