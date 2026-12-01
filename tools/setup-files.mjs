import {open} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {FQ,FR} from '../src/encoding.mjs';

export async function fileHash(file) {
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
async function binaryHeader(file,magic,requiredSections) {
  const fd=await open(file,'r');
  try {
    const {size}=await fd.stat();
    async function read(length,position) {
      const bytes=Buffer.alloc(length);
      if((await fd.read(bytes,0,length,position)).bytesRead!==length)throw Error(`Truncated ${magic} file`);
      return bytes;
    }
    const start=await read(12,0);
    if(start.toString('ascii',0,4)!==magic||start.readUInt32LE(4)!==1)throw Error(`Unsupported ${magic} format`);
    const count=start.readUInt32LE(8);
    if(count>1000)throw Error(`Invalid ${magic} section count`);
    let position=12,header;const sections=new Set();
    for(let i=0;i<count;i++) {
      const s=await read(12,position),type=s.readUInt32LE(0),length=s.readBigUInt64LE(4);
      position+=12;
      if(length>BigInt(size-position))throw Error(`Truncated ${magic} section ${type}`);
      if(sections.has(type))throw Error(`Duplicate ${magic} section ${type}`);
      sections.add(type);
      if(type===1){if(length>1024n)throw Error(`Invalid ${magic} header length`);header=await read(Number(length),position);}
      position+=Number(length);
    }
    if(position!==size||!header||requiredSections.some(x=>!sections.has(x)))throw Error(`Incomplete ${magic} file`);
    return header;
  } finally {await fd.close();}
}
function field(header) {
  const n8=header.readUInt32LE(0);
  if(![32,48].includes(n8)||header.length<4+n8)throw Error('Invalid binary field header');
  const prime=BigInt('0x'+Buffer.from(header.subarray(4,4+n8)).reverse().toString('hex'));
  return {n8,prime};
}
export async function circuitCapacity(file) {
  const h=await binaryHeader(file,'r1cs',[1,2,3]),{n8,prime}=field(h);
  if(prime!==FR||h.length<32+n8)throw Error('R1CS is not a supported BLS12-381 scalar-field circuit');
  const publicOutputs=h.readUInt32LE(8+n8),publicInputs=h.readUInt32LE(12+n8),constraints=h.readUInt32LE(28+n8);
  const power=Math.ceil(Math.log2(constraints+publicInputs+publicOutputs+1));
  if(publicOutputs!==2||publicInputs!==0||power<1||power>28)throw Error('Unexpected digest circuit shape/capacity');
  return {constraints,publicInputs,publicOutputs,power};
}
export async function inspectPreparedPtau(file,requiredPower) {
  const h=await binaryHeader(file,'ptau',[1,2,3,4,5,6,7,12,13,14,15]),{n8,prime}=field(h);
  if(n8!==48||prime!==FQ||h.length<12+n8)throw Error('Prepared parameters use the wrong curve');
  const power=h.readUInt32LE(4+n8);
  if(power<requiredPower||power>28)throw Error('Prepared parameters have insufficient/unsupported capacity');
  return {power,sha256:await fileHash(file),cryptographicallyVerified:false};
}
