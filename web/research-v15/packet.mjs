// Experimental v2 lab transport. The additional witness is always untrusted.
// d is the inverse residue witness in Fp12; s is structurally an Fp6 value.
import {FQ,decodePacket,integer} from './encoding.mjs';
import {decodeBinaryPacket,encodeBinaryPacket} from './binary.mjs';
export const RESIDUE_PACKET_VERSION=2,RESIDUE_HINT_SCHEME=1,HINT_BYTES=864;
export const packetLength=count=>400+count*(count===2?16:32)+(count===2?64:0)+HINT_BYTES;
const validCount=count=>{if(![1,2,16].includes(count))throw Error('Unsupported residue input count');};
function bytesOf(input){if(input instanceof ArrayBuffer)return new Uint8Array(input);if(input instanceof Uint8Array&&input.buffer instanceof ArrayBuffer)return input;throw Error('Expected exclusive binary buffer');}
function checkHint(hint){
 if(!hint||hint.version!==RESIDUE_HINT_SCHEME||!Array.isArray(hint.d)||hint.d.length!==12||!Array.isArray(hint.s)||hint.s.length!==6)throw Error('Missing or malformed residue hint');
 const d=hint.d.map(x=>integer(x,FQ)),s=hint.s.map(x=>integer(x,FQ));if(d.every(x=>x===0n)||s.every(x=>x===0n))throw Error('Zero residue hint');return {d,s};
}
const put=(out,at,x)=>{for(let j=47;j>=0;j--){out[at+j]=Number(x&255n);x>>=8n;}};
function read(v,at){let x=0n;for(let j=0;j<48;j+=8)x=(x<<64n)|v.getBigUint64(at+j);if(x>=FQ)throw Error('Noncanonical residue coordinate');return x;}
export function attachResidueHint(json,{d,s}){
 const p=JSON.parse(json);p.residueHint={version:RESIDUE_HINT_SCHEME,d:d.map(String),s:s.map(String)};checkHint(p.residueHint);return JSON.stringify(p);
}
export function encodeResiduePacket(json,count){
 validCount(count);const p=JSON.parse(json),h=checkHint(p.residueHint),original=encodeBinaryPacket(json,count),out=new Uint8Array(packetLength(count));out.set(original);out[4]=RESIDUE_PACKET_VERSION;out[5]=RESIDUE_HINT_SCHEME;new DataView(out.buffer).setUint32(12,out.length);
 let at=original.length;for(const x of [...h.d,...h.s]){put(out,at,x);at+=48;}return out;
}
export function decodeResiduePacket(input,count){
 validCount(count);
 if(typeof input==='string'){
  if(input.length>110000)throw Error('Oversized residue JSON');const p=JSON.parse(input),hint=checkHint(p.residueHint);return {...decodePacket(input,count),hint};
 }
 const raw=bytesOf(input),expected=packetLength(count);if(raw.length!==expected)throw Error('Wrong residue packet length');
 const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),width=count===2?16:32,header=count===2?64:0,prefix=[84,76,80,66,RESIDUE_PACKET_VERSION,RESIDUE_HINT_SCHEME,count===2?1:0,width];
 if(prefix.some((x,i)=>raw[i]!==x)||v.getUint16(8)!==count||v.getUint16(10)!==header||v.getUint32(12)!==expected)throw Error('Wrong residue framing');
 const baseLength=expected-HINT_BYTES;
 // Copy and decode all caller-owned bytes before the asynchronous header hash.
 // The original codec then retains exactly its previous canonical Fq/Fr rules.
 const base=raw.slice(0,baseLength);base[4]=1;base[5]=0;new DataView(base.buffer).setUint32(12,baseLength);
 const d=[],s=[];let at=baseLength;for(let j=0;j<18;j++,at+=48)(j<12?d:s).push(read(v,at));
 if(d.every(x=>x===0n)||s.every(x=>x===0n))throw Error('Zero residue hint');return {...decodeBinaryPacket(base,count),hint:{d,s}};
}
// Optimized verifier entry: preserve the original proof decoder, but let the
// WASM canonical decoder consume the owned 864-byte hint directly. It is called
// synchronously before header hashing yields. This does not relax framing.
export function decodeResiduePacketForWasm(input,count){
 validCount(count);
 if(typeof input==='string'){
  const decoded=decodeResiduePacket(input,count),hintBytes=new Uint8Array(HINT_BYTES);
  let at=0;for(const x of [...decoded.hint.d,...decoded.hint.s]){put(hintBytes,at,x);at+=48;}
  delete decoded.hint;return {...decoded,hintBytes};
 }
 const caller=bytesOf(input),expected=packetLength(count);if(caller.length!==expected)throw Error('Wrong residue packet length');
 const raw=caller.slice(),v=new DataView(raw.buffer),width=count===2?16:32,header=count===2?64:0,prefix=[84,76,80,66,RESIDUE_PACKET_VERSION,RESIDUE_HINT_SCHEME,count===2?1:0,width];
 if(prefix.some((x,i)=>raw[i]!==x)||v.getUint16(8)!==count||v.getUint16(10)!==header||v.getUint32(12)!==expected)throw Error('Wrong residue framing');
 const baseLength=expected-HINT_BYTES,base=raw.slice(0,baseLength);base[4]=1;base[5]=0;new DataView(base.buffer).setUint32(12,baseLength);
 return {...decodeBinaryPacket(base,count),hintBytes:raw.subarray(baseLength)};
}
export function decodeResidueFixtureSet(input,count){
 validCount(count);const raw=bytesOf(input);if(raw.length<16||raw.length>2097152)throw Error('Wrong residue fixture length');const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),n=v.getUint16(6),ml=v.getUint32(8),pl=v.getUint32(12);
 if([84,76,70,50].some((x,i)=>raw[i]!==x)||v.getUint16(4)!==count||n!==16||ml>262144||pl!==packetLength(count)||16+ml+n*pl!==raw.length)throw Error('Wrong residue fixture framing');
 const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw.subarray(16,16+ml)));if(meta.count!==count||meta.vk?.nPublic!==count||meta.hintScheme!==RESIDUE_HINT_SCHEME)throw Error('Wrong residue fixture metadata');
 const packets=[];for(let j=0;j<n;j++){const packet=raw.slice(16+ml+j*pl,16+ml+(j+1)*pl);decodeResiduePacket(packet,count);packets.push(packet);}return {...meta,packets};
}
export function encodeResidueFixtureSet(set){
 validCount(set.count);if(set.packets?.length!==16||set.vk?.nPublic!==set.count)throw Error('Wrong residue fixture set');const packets=set.packets.map(p=>encodeResiduePacket(p,set.count)),meta=new TextEncoder().encode(JSON.stringify({count:set.count,vk:set.vk,hintScheme:RESIDUE_HINT_SCHEME,scope:'Untrusted d/s witness checked afresh for every verification; lab proof fixtures only.'}));
 if(meta.length>262144)throw Error('Oversized residue fixture metadata');const out=new Uint8Array(16+meta.length+packets.length*packets[0].length),v=new DataView(out.buffer);out.set([84,76,70,50]);v.setUint16(4,set.count);v.setUint16(6,packets.length);v.setUint32(8,meta.length);v.setUint32(12,packets[0].length);out.set(meta,16);let at=16+meta.length;for(const p of packets){out.set(p,at);at+=p.length;}return out;
}
