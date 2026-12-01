// Canonical, uncompressed BLS12-381 affine coordinates. This is a transport
// codec, not a point/subgroup validator or a compressed-proof implementation.
//
// Two packet kinds share the framing and are never interchangeable:
//   kind 1 (lab)    — 64-byte header, 496 bytes for two public inputs
//   kind 2 (native) — complete 633-byte statement, 1,065 bytes
// The kind byte, the declared header length and the exact packet length must
// all agree with the selected headerKind before any field is decoded.
import {COUNTS,FQ,FR,decodePacket} from './encoding.mjs';
import {headerBytes} from './header-digest.mjs';
import {NATIVE_CIRCUIT_ID,NATIVE_HEADER_BYTES,decodeNativeHeader,nativeHeaderBytes} from './joint/public.mjs';
export const BINARY_VERSION=1;
export const BINARY_PREFIX_BYTES=16;
export const NATIVE_PACKET_KIND=2;
const LAB_PACKET_KIND=1;
const isNative=options=>options?.headerKind==='native';
const allowed=n=>n===2||COUNTS.includes(n);
function view(input){
  if(input instanceof ArrayBuffer)return new Uint8Array(input);
  if(input instanceof Uint8Array&&input.buffer instanceof ArrayBuffer)return input;
  throw Error('Expected an exclusively owned ArrayBuffer or Uint8Array');
}
function read(v,offset,length,limit){
  let n=0n;for(let i=offset;i<offset+length;i+=8)n=(n<<64n)|v.getBigUint64(i);
  if(n>=limit)throw Error('Noncanonical binary field');return n;
}
function put(bytes,offset,length,n){
  if(typeof n!=='bigint'||n<0n||n>=(1n<<BigInt(length*8)))throw Error('Binary integer overflow');
  for(let i=offset+length-1;i>=offset;i--){bytes[i]=Number(n&255n);n>>=8n;}
}
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
function kindOf(count,native){
  if(native)return NATIVE_PACKET_KIND;
  return count===2?LAB_PACKET_KIND:0;
}
function headerLengthOf(count,native){
  if(native)return NATIVE_HEADER_BYTES;
  return count===2?64:0;
}
function requireSupported(count,native){
  if(!allowed(count))throw Error('Unsupported public-input count');
  if(native&&count!==2)throw Error('Native packets require exactly two public inputs');
}
export function encodeBinaryPacket(json,count,options){
  const native=isNative(options);requireSupported(count,native);
  const d=decodePacket(json,count),width=count===2?16:32;
  let header;
  if(native){header=nativeHeaderBytes(d.header);decodeNativeHeader(header);}
  else header=count===2?headerBytes(d.header):new Uint8Array();
  const bytes=new Uint8Array(16+384+count*width+header.length),v=new DataView(bytes.buffer);
  bytes.set([84,76,80,66,1,0,kindOf(count,native),width]);
  v.setUint16(8,count);v.setUint16(10,header.length);v.setUint32(12,bytes.length);
  const coords=[d.a.x,d.a.y,d.b.x.c0,d.b.x.c1,d.b.y.c0,d.b.y.c1,d.c.x,d.c.y];
  let at=16;for(const n of coords){put(bytes,at,48,n);at+=48;}
  for(const n of d.signals){put(bytes,at,width,n);at+=width;}
  bytes.set(header,at);return bytes;
}
export function decodeBinaryPacket(input,count,options){
  const native=isNative(options);requireSupported(count,native);
  const bytes=view(input),width=count===2?16:32,headerLength=headerLengthOf(count,native);
  const expected=16+384+count*width+headerLength;
  if(bytes.length!==expected)throw Error('Incorrect binary packet length');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const prefix=[84,76,80,66,1,0,kindOf(count,native),width];
  if(prefix.some((x,i)=>bytes[i]!==x)||v.getUint16(8)!==count||v.getUint16(10)!==headerLength||v.getUint32(12)!==expected)throw Error('Wrong binary version, kind, flags, count or length');
  let at=16;const next=(length,limit)=>{const n=read(v,at,length,limit);at+=length;return n;};
  const a={x:next(48,FQ),y:next(48,FQ)};
  const b={x:{c0:next(48,FQ),c1:next(48,FQ)},y:{c0:next(48,FQ),c1:next(48,FQ)}};
  const c={x:next(48,FQ),y:next(48,FQ)},signals=[];
  for(let i=0;i<count;i++)signals.push(next(width,FR));
  const header=headerLength?bytes.subarray(at):undefined;
  // The native statement carries its own kind and resource bounds; validating
  // them here keeps a decoded packet from reaching a verifier malformed.
  if(native)decodeNativeHeader(header);
  return {a,b,c,signals,header};
}
export function packetBytes(packet){return typeof packet==='string'?new TextEncoder().encode(packet).byteLength:view(packet).byteLength;}

// Conversion is for setup/preflight interoperability only, never the binary
// candidate's timed verification path. Key order is fixed so a decoded packet
// reproduces the canonical JSON text it was encoded from.
export function binaryPacketToJson(input,count,options){
  const d=decodeBinaryPacket(input,count,options),g1=p=>[String(p.x),String(p.y),'1'];
  const packet={};
  if(d.header)packet.header=hex(d.header);
  packet.publicSignals=d.signals.map(String);
  packet.proof={protocol:'groth16',curve:'bls12381',pi_a:g1(d.a),pi_b:[[String(d.b.x.c0),String(d.b.x.c1)],[String(d.b.y.c0),String(d.b.y.c1)],['1','0']],pi_c:g1(d.c)};
  return JSON.stringify(packet);
}

function nativeFixture(set,options){
  return isNative(options)||set?.nativeProfile!==undefined||set?.standalonePairs!==undefined||set?.circuitId===NATIVE_CIRCUIT_ID;
}
function encodeNativeBinaryFixtureSet(set){
  if(!set||set.count!==2||!Array.isArray(set.packets)||set.packets.length<1||set.packets.length>16)throw Error('Invalid native fixture set');
  if(!set.vk||set.vk.nPublic!==2)throw Error('Invalid native fixture verification key');
  const opt={headerKind:'native'};
  const main=set.packets.map(p=>encodeBinaryPacket(p,2,opt));
  const pairs=(set.standalonePairs??[]).map(group=>{
    if(!Array.isArray(group)||group.length<1||group.length>8)throw Error('Invalid native standalone pair');
    return group.map(p=>encodeBinaryPacket(p,2,opt));
  });
  const fallback=(set.fallbackPackets??[]).map(p=>encodeBinaryPacket(p,2,opt));
  const all=[...main,...pairs.flat(),...fallback];
  const packetLength=all[0].length;
  if(all.some(p=>p.length!==packetLength))throw Error('Inconsistent native fixture packet lengths');
  const metadata={count:2,vk:set.vk,circuitId:set.circuitId??NATIVE_CIRCUIT_ID,nativeProfile:set.nativeProfile,
    layout:{packets:main.length,standalonePairs:pairs.map(g=>g.length),fallback:fallback.length}};
  const meta=new TextEncoder().encode(JSON.stringify(metadata));
  if(meta.length>262144)throw Error('Fixture metadata too large');
  const bytes=new Uint8Array(16+meta.length+all.length*packetLength),v=new DataView(bytes.buffer);
  bytes.set([84,76,70,50]);v.setUint16(4,2);v.setUint16(6,all.length);v.setUint32(8,meta.length);v.setUint32(12,packetLength);
  bytes.set(meta,16);let at=16+meta.length;
  for(const p of all){bytes.set(p,at);at+=p.length;}
  return bytes;
}
function decodeNativeBinaryFixtureSet(bytes){
  if(bytes.length<16||bytes.length>2097152)throw Error('Invalid binary fixture length');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const packetCount=v.getUint16(6),metaLength=v.getUint32(8),packetLength=v.getUint32(12);
  if([84,76,70,50].some((x,i)=>bytes[i]!==x)||v.getUint16(4)!==2||metaLength>262144||packetCount<1||16+metaLength+packetCount*packetLength!==bytes.length)throw Error('Invalid native binary fixture framing');
  const metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(16,16+metaLength)));
  if(metadata.count!==2||metadata.vk?.nPublic!==2)throw Error('Invalid native fixture metadata');
  const layout=metadata.layout;
  if(!layout||!Number.isInteger(layout.packets)||layout.packets<1||!Array.isArray(layout.standalonePairs)||!Number.isInteger(layout.fallback)||layout.fallback<0)throw Error('Invalid native fixture layout');
  const expected=layout.packets+layout.standalonePairs.reduce((a,n)=>a+n,0)+layout.fallback;
  if(expected!==packetCount)throw Error('Native fixture layout does not match packet count');
  const opt={headerKind:'native'},base=16+metaLength;
  let index=0;
  const at=()=>bytes.subarray(base+index*packetLength,base+(index+1)*packetLength);
  const next=()=>{const p=at();index++;decodeBinaryPacket(p,2,opt);return p;};
  const packets=[];for(let i=0;i<layout.packets;i++)packets.push(next());
  const standalonePairs=layout.standalonePairs.map(n=>Array.from({length:n},()=>binaryPacketToJson(next(),2,opt)));
  const fallbackPackets=Array.from({length:layout.fallback},()=>binaryPacketToJson(next(),2,opt));
  return {...metadata,packets,standalonePairs,fallbackPackets};
}

export function encodeBinaryFixtureSet(set,options){
  if(nativeFixture(set,options))return encodeNativeBinaryFixtureSet(set);
  if(!set||!allowed(set.count)||set.packets?.length!==16||!set.vk)throw Error('Invalid fixture set');
  const packets=set.packets.map(p=>encodeBinaryPacket(p,set.count));
  const metadata={count:set.count,vk:set.vk};
  for(const name of ['schema','circuitId','headerBytes'])if(set[name]!==undefined)metadata[name]=set[name];
  const meta=new TextEncoder().encode(JSON.stringify(metadata));
  if(meta.length>262144)throw Error('Fixture metadata too large');
  const bytes=new Uint8Array(16+meta.length+16*packets[0].length),v=new DataView(bytes.buffer);
  bytes.set([84,76,70,49]);v.setUint16(4,set.count);v.setUint16(6,16);v.setUint32(8,meta.length);v.setUint32(12,packets[0].length);
  bytes.set(meta,16);let at=16+meta.length;
  for(const p of packets){if(p.length!==packets[0].length)throw Error('Inconsistent fixture packet lengths');bytes.set(p,at);at+=p.length;}
  return bytes;
}
export function decodeBinaryFixtureSet(input,count,options){
  const bytes=view(input);
  if(bytes.length<16||bytes.length>2097152)throw Error('Invalid binary fixture length');
  // The fixture magic selects the packet kind; a lab set cannot be read as a
  // native set or the reverse, whatever the caller passes.
  if([84,76,70,50].every((x,i)=>bytes[i]===x)){
    if(count!==2)throw Error('Native fixture sets require two public inputs');
    return decodeNativeBinaryFixtureSet(bytes);
  }
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),metaLength=v.getUint32(8),packetLength=v.getUint32(12);
  if([84,76,70,49].some((x,i)=>bytes[i]!==x)||v.getUint16(4)!==count||v.getUint16(6)!==16||metaLength>262144||16+metaLength+16*packetLength!==bytes.length)throw Error('Invalid binary fixture framing');
  const metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(16,16+metaLength)));
  if(metadata.count!==count||metadata.vk?.nPublic!==count)throw Error('Invalid binary fixture metadata');
  const packets=[];for(let i=0;i<16;i++){
    const p=bytes.subarray(16+metaLength+i*packetLength,16+metaLength+(i+1)*packetLength);
    decodeBinaryPacket(p,count);packets.push(p);
  }
  return {...metadata,packets};
}
