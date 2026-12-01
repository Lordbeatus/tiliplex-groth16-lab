// Independent reader/evaluator for the binary R1CS/WTNS files. It does not use
// the constructor's expression objects or their cached evaluation values.
import {openSync,readSync,closeSync,statSync} from 'node:fs';
class Reader{
  constructor(file){this.fd=openSync(file,'r');this.size=statSync(file).size;this.block=Buffer.alloc(4*1024*1024);this.at=0;this.end=0;this.position=0;}
  take(n){if(n>this.block.length)throw Error('Reader request exceeds buffer');if(this.end-this.at<n){const left=this.end-this.at;this.block.copy(this.block,0,this.at,this.end);const got=readSync(this.fd,this.block,left,this.block.length-left,null);this.at=0;this.end=left+got;if(this.end<n)throw Error('Truncated binary proof-system artifact');}const b=this.block.subarray(this.at,this.at+n);this.at+=n;this.position+=n;return b;}
  u32(){return this.take(4).readUInt32LE(0);}
  u64(){const n=this.take(8).readBigUInt64LE(0);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Oversized binary section');return Number(n);}
  field(width){const b=this.take(width);let n=0n;for(let i=width-8;i>=0;i-=8)n=(n<<64n)|b.readBigUInt64LE(i);return n;}
  close(){closeSync(this.fd);}
}
export function checkSerialized(r1csFile,witnessFile,{maxFailures=8,progress=()=>{}}={}){
  const w=new Reader(witnessFile);let values,prime,width;
  try{
    if(w.take(4).toString()!=='wtns'||w.u32()!==2||w.u32()!==2||w.u32()!==1)throw Error('Unsupported WTNS framing');
    const size=w.u64();width=w.u32();if(width!==32||size!==width+8)throw Error('Unsupported WTNS field width');prime=w.field(width);const count=w.u32();
    if(w.u32()!==2||w.u64()!==count*width)throw Error('Incorrect witness section length');values=Array(count);
    for(let i=0;i<count;i++){values[i]=w.field(width);if(values[i]>=prime)throw Error('Noncanonical witness field');}if(values[0]!==1n||w.position!==w.size)throw Error('Incorrect one wire or trailing witness data');
  }finally{w.close();}
  const r=new Reader(r1csFile),failures=[],cache=new Map();let checked=0,summary;
  const coefficient=()=>{const bytes=r.take(width),key=bytes.toString('hex');if(cache.has(key))return cache.get(key);let n=0n;for(let i=width-8;i>=0;i-=8)n=(n<<64n)|bytes.readBigUInt64LE(i);if(n>=prime)throw Error('Noncanonical R1CS coefficient');cache.set(key,n);return n;};
  const lc=()=>{const n=r.u32();if(n>values.length)throw Error('Unbounded linear combination');let out=0n;for(let j=0;j<n;j++){const id=r.u32();if(id>=values.length)throw Error('Wire index outside witness');const k=coefficient();out+=k===1n?values[id]:k===prime-1n?-values[id]:k*values[id];}out%=prime;return out<0n?out+prime:out;};
  try{
    if(r.take(4).toString()!=='r1cs'||r.u32()!==1||r.u32()!==3||r.u32()!==1||r.u64()!==64||r.u32()!==width||r.field(width)!==prime)throw Error('Unsupported R1CS field/header');
    const wires=r.u32(),publicOutputs=r.u32(),publicInputs=r.u32(),privateInputs=r.u32(),labels=r.u64(),constraints=r.u32();
    if(wires!==values.length||labels!==wires)throw Error('Witness/label count mismatch');
    if(r.u32()!==2)throw Error('Missing constraint section');const size=r.u64(),end=r.position+size;
    for(let i=0;i<constraints;i++){
      const a=lc(),b=lc(),c=lc();if((a*b-c)%prime!==0n&&failures.length<maxFailures)failures.push(i);checked++;
      if(checked%1000000===0)progress({checked,constraints,failures:[...failures]});
    }
    if(r.position!==end||r.u32()!==3||r.u64()!==wires*8)throw Error('Incorrect R1CS section length');
    for(let i=0;i<wires;i++)if(r.u64()!==i)throw Error('Unexpected wire-to-label map');
    if(r.position!==r.size)throw Error('Trailing R1CS data');summary={wires,publicOutputs,publicInputs,privateInputs,constraints,checked,failed:failures,publicValues:values.slice(1,1+publicOutputs+publicInputs).map(String),scope:'Independent evaluation of serialized arithmetic constraints; not a Groth16 pairing/proof check'};
  }finally{r.close();}
  return summary;
}
