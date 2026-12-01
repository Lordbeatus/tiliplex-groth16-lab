// This deliberately describes a fixed 64-byte lab header, not a production
// Tiliplex header or an ORDER/EXEC transition.
export const HEADER_BYTES = 64;
export const DIGEST_CIRCUIT_ID = 'tiliplex.lab.header-sha256-64.v2';
export function headerBytes(hex) {
  if(typeof hex!=='string'||!new RegExp(`^[0-9a-f]{${HEADER_BYTES*2}}$`).test(hex))throw Error('Noncanonical complete lab header');
  return Uint8Array.from({length:HEADER_BYTES},(_,i)=>parseInt(hex.slice(2*i,2*i+2),16));
}
export async function digestFields(hex) {
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',headerBytes(hex)));
  const field=i=>BigInt('0x'+Array.from(digest.slice(i,i+16),x=>x.toString(16).padStart(2,'0')).join('')).toString();
  return [field(0),field(16)];
}
export async function checkHeaderBinding(packet) {
  if(!packet||!Array.isArray(packet.publicSignals)||packet.publicSignals.length!==2)return false;
  try {
    const expected=await digestFields(packet.header);
    return packet.publicSignals[0]===expected[0]&&packet.publicSignals[1]===expected[1];
  }catch{return false;}
}

// Both wire formats reach this check with already-decoded scalar integers.
// WebCrypto snapshots the supplied buffer; the canonical binary decoder uses
// a view of the complete header rather than building its hex representation.
export async function checkDecodedHeaderBinding(packet){
  if(!packet||!Array.isArray(packet.signals)||packet.signals.length!==2)return false;
  try{
    const bytes=typeof packet.header==='string'?headerBytes(packet.header):packet.header;
    if(!(bytes instanceof Uint8Array)||bytes.length!==HEADER_BYTES)return false;
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    let a=0n,b=0n;for(let i=0;i<16;i++){a=(a<<8n)|BigInt(digest[i]);b=(b<<8n)|BigInt(digest[i+16]);}
    return packet.signals[0]===a&&packet.signals[1]===b;
  }catch{return false;}
}
