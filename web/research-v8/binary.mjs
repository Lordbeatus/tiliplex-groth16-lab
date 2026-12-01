// Canonical, uncompressed BLS12-381 affine coordinates. This is a transport
// codec, not a point/subgroup validator or a compressed-proof implementation.
import {COUNTS,FQ,FR,decodePacket} from './encoding.mjs';
import {headerBytes} from './header-digest.mjs';
import {NATIVE_CIRCUIT_ID,NATIVE_HEADER_BYTES,nativeHeaderBytes} from './joint/public.mjs';
export const BINARY_VERSION=1;
export const BINARY_PREFIX_BYTES=16;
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
export function encodeBinaryPacket(json,count,{headerKind='lab'}={}){
  if(!allowed(count))throw Error('Unsupported public-input count');
  if(!['lab','native'].includes(headerKind)||headerKind==='native'&&count!==2)throw Error('Unknown binary statement kind');
  const d=decodePacket(json,count),width=count===2?16:32;
  const header=count===2?(headerKind==='native'?nativeHeaderBytes(d.header):headerBytes(d.header)):new Uint8Array();
  const bytes=new Uint8Array(16+384+count*width+header.length),v=new DataView(bytes.buffer);
  bytes.set([84,76,80,66,1,0,count===2?(headerKind==='native'?2:1):0,width]);
  v.setUint16(8,count);v.setUint16(10,header.length);v.setUint32(12,bytes.length);
  const coords=[d.a.x,d.a.y,d.b.x.c0,d.b.x.c1,d.b.y.c0,d.b.y.c1,d.c.x,d.c.y];
  let at=16;for(const n of coords){put(bytes,at,48,n);at+=48;}
  for(const n of d.signals){put(bytes,at,width,n);at+=width;}
  bytes.set(header,at);return bytes;
}
export function decodeBinaryPacket(input,count,{headerKind='lab'}={}){
  if(!allowed(count))throw Error('Unsupported public-input count');
  if(!['lab','native'].includes(headerKind)||headerKind==='native'&&count!==2)throw Error('Unknown binary statement kind');
  const bytes=view(input),width=count===2?16:32,headerLength=count===2?(headerKind==='native'?NATIVE_HEADER_BYTES:64):0;
  const expected=16+384+count*width+headerLength;
  if(bytes.length!==expected)throw Error('Incorrect binary packet length');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const prefix=[84,76,80,66,1,0,count===2?(headerKind==='native'?2:1):0,width];
  if(prefix.some((x,i)=>bytes[i]!==x)||v.getUint16(8)!==count||v.getUint16(10)!==headerLength||v.getUint32(12)!==expected)throw Error('Wrong binary version, kind, flags, count or length');
  let at=16;const next=(length,limit)=>{const n=read(v,at,length,limit);at+=length;return n;};
  const a={x:next(48,FQ),y:next(48,FQ)};
  const b={x:{c0:next(48,FQ),c1:next(48,FQ)},y:{c0:next(48,FQ),c1:next(48,FQ)}};
  const c={x:next(48,FQ),y:next(48,FQ)},signals=[];
  for(let i=0;i<count;i++)signals.push(next(width,FR));
  return {a,b,c,signals,header:headerLength?bytes.subarray(at):undefined};
}
export function packetBytes(packet){return typeof packet==='string'?new TextEncoder().encode(packet).byteLength:view(packet).byteLength;}

// Conversion is for setup/preflight interoperability only, never the binary
// candidate's timed verification path.
export function binaryPacketToJson(input,count,options){
  const d=decodeBinaryPacket(input,count,options),g1=p=>[String(p.x),String(p.y),'1'];
  const packet={proof:{protocol:'groth16',curve:'bls12381',pi_a:g1(d.a),pi_b:[[String(d.b.x.c0),String(d.b.x.c1)],[String(d.b.y.c0),String(d.b.y.c1)],['1','0']],pi_c:g1(d.c)},publicSignals:d.signals.map(String)};
  if(count===2)packet.header=Array.from(d.header,x=>x.toString(16).padStart(2,'0')).join('');
  return JSON.stringify(packet);
}

export function encodeBinaryFixtureSet(set){
  const native=set?.circuitId===NATIVE_CIRCUIT_ID,packetCount=set?.packets?.length;
  if(!set||!allowed(set.count)||!(native?[1,4,16].includes(packetCount):packetCount===16)||!set.vk)throw Error('Invalid fixture set');
  const packets=set.packets.map(p=>encodeBinaryPacket(p,set.count,{headerKind:native?'native':'lab'}));
  const metadata={count:set.count,vk:set.vk};
  for(const name of ['schema','circuitId','headerBytes','nativeProfile','standalonePairs','fallbackPackets'])if(set[name]!==undefined)metadata[name]=set[name];
  const meta=new TextEncoder().encode(JSON.stringify(metadata));
  if(meta.length>262144)throw Error('Fixture metadata too large');
  const bytes=new Uint8Array(16+meta.length+packetCount*packets[0].length),v=new DataView(bytes.buffer);
  bytes.set([84,76,70,49]);v.setUint16(4,set.count);v.setUint16(6,packetCount);v.setUint32(8,meta.length);v.setUint32(12,packets[0].length);
  bytes.set(meta,16);let at=16+meta.length;
  for(const p of packets){if(p.length!==packets[0].length)throw Error('Inconsistent fixture packet lengths');bytes.set(p,at);at+=p.length;}
  return bytes;
}
export function decodeBinaryFixtureSet(input,count,options){
  const bytes=view(input);
  if(bytes.length<16||bytes.length>2097152)throw Error('Invalid binary fixture length');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),metaLength=v.getUint32(8),packetLength=v.getUint32(12),packetCount=v.getUint16(6);
  if([84,76,70,49].some((x,i)=>bytes[i]!==x)||v.getUint16(4)!==count||!(options?.headerKind==='native'?[1,4,16].includes(packetCount):packetCount===16)||metaLength>262144||16+metaLength+packetCount*packetLength!==bytes.length)throw Error('Invalid binary fixture framing');
  const metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(16,16+metaLength)));
  if(metadata.count!==count||metadata.vk?.nPublic!==count)throw Error('Invalid binary fixture metadata');
  const packets=[];for(let i=0;i<packetCount;i++){
    const p=bytes.subarray(16+metaLength+i*packetLength,16+metaLength+(i+1)*packetLength);
    decodeBinaryPacket(p,count,options);packets.push(p);
  }
  return {...metadata,packets};
}
