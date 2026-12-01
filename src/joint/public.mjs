// Browser-side canonical public statement for the actual native circuit.
export const NATIVE_CIRCUIT_ID='tiliplex.native.order-exec.v1';
export const NATIVE_HEADER_BYTES=633;
const fields=[['configuration',32],['program',32],['kind',1],['orderBefore',32],['orderAfter',32],['orderSequenceBefore',32],['orderSequenceAfter',32],['mBefore',8],['mAfter',8],['creditPosition',8],['creditStateRoot',32],['creditReceiptRoot',32],['executionBefore',32],['executionAfter',32],['executionSequenceBefore',32],['executionSequenceAfter',32],['pBefore',8],['pAfter',8],['receiptsBefore',32],['receiptsAfter',32],['finalizedSequence',32],['finalizedThrough',8],['inputs',32],['custody',32],['orderOutput',32]];
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const zeros='00'.repeat(32);
export function nativeHeaderBytes(input){
  if(typeof input==='string'){
    if(!new RegExp(`^[0-9a-f]{${2*NATIVE_HEADER_BYTES}}$`).test(input))throw Error('Noncanonical native header');
    return Uint8Array.from({length:NATIVE_HEADER_BYTES},(_,i)=>parseInt(input.slice(i*2,i*2+2),16));
  }
  if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length!==NATIVE_HEADER_BYTES)throw Error('Wrong native header size/type');return input;
}
export function decodeNativeHeader(input){
  const bytes=nativeHeaderBytes(input);if(hex(bytes.subarray(0,8))!=='544c504a30303031')throw Error('Wrong native statement version');
  let at=8;const h={};
  for(const [name,n] of fields){const data=bytes.subarray(at,at+n);at+=n;h[name]=n===32?hex(data):n===1?data[0]:new DataView(data.buffer,data.byteOffset,8).getBigUint64(0);}
  if(at!==bytes.length||h.kind>2||h.finalizedThrough>4n)throw Error('Invalid native statement kind/resource bounds');
  const execRoots=['executionBefore','executionAfter','executionSequenceBefore','executionSequenceAfter','receiptsBefore','receiptsAfter'];
  const orderRoots=['orderBefore','orderAfter','orderSequenceBefore','orderSequenceAfter','creditStateRoot','creditReceiptRoot','orderOutput'];
  if(h.kind===0){if(execRoots.some(k=>h[k]!==zeros)||h.pBefore!==0n||h.pAfter!==0n)throw Error('Noncanonical null EXEC');}
  else if(h.pAfter!==h.pBefore+1n||h.pAfter>h.finalizedThrough)throw Error('EXEC is not an older finalized contiguous window');
  if(h.kind===1){if(orderRoots.some(k=>h[k]!==zeros)||h.mBefore!==0n||h.mAfter!==0n||h.creditPosition!==0n)throw Error('Noncanonical null ORDER');}
  else if(h.mAfter<h.mBefore||h.mAfter>h.mBefore+1n||h.mAfter>4n||h.creditPosition>h.mBefore||h.finalizedThrough>h.mBefore)throw Error('Invalid ORDER positions');
  return h;
}
export async function nativePublicSignals(input){
  const bytes=nativeHeaderBytes(input);decodeNativeHeader(bytes);
  const domain=new TextEncoder().encode('TILIPLEX-PUBLIC-v18'),message=new Uint8Array(domain.length+4+bytes.length);message.set(domain);new DataView(message.buffer).setUint32(domain.length,bytes.length);message.set(bytes,domain.length+4);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',message));
  const limb=offset=>{let n=0n;for(let i=offset;i<offset+16;i++)n=(n<<8n)|BigInt(digest[i]);return n;};return [limb(0),limb(16)];
}
export function nativeStatementBinding(profile){
  if(!profile||!/^([0-9a-f]{64})$/.test(profile.configurationDigest)||!/^([0-9a-f]{64})$/.test(profile.programId)||![1,4].includes(profile.authors)||profile.batchLimit!==1||profile.historyCapacity!==4)throw Error('Unknown native circuit profile');
  const expected={...profile};
  return async d=>{try{const h=decodeNativeHeader(d.header);if(h.configuration!==expected.configurationDigest||h.program!==expected.programId)return false;const limbs=await nativePublicSignals(d.header);return d.signals?.length===2&&d.signals[0]===limbs[0]&&d.signals[1]===limbs[1];}catch{return false;}};
}
