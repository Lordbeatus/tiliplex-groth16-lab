// Strict boundary checks shared by browser and Node. No cryptographic arithmetic here.
export const FR = BigInt('0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001');
export const FQ = BigInt('0x1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaab');
export const COUNTS = Object.freeze([1, 16, 32, 64, 128]);
export function integer(s, modulus) {
  if (typeof s !== 'string' || s.length > 116 || !/^(0|[1-9][0-9]*)$/.test(s)) throw Error('Noncanonical field encoding');
  const n = BigInt(s);
  if (n >= modulus) throw Error('Field element outside canonical range');
  return n;
}
function array(a, n) { if (!Array.isArray(a) || a.length !== n) throw Error('Incorrect array length'); }
export function g1Coordinates(a) {
  array(a, 3);
  if (a[2] !== '1') throw Error('Only finite affine G1 points are allowed');
  return { x: integer(a[0], FQ), y: integer(a[1], FQ) };
}
export function g2Coordinates(a) {
  array(a, 3); for (const pair of a) array(pair, 2);
  if (a[2][0] !== '1' || a[2][1] !== '0') throw Error('Only finite affine G2 points are allowed');
  return { x: { c0: integer(a[0][0], FQ), c1: integer(a[0][1], FQ) }, y: { c0: integer(a[1][0], FQ), c1: integer(a[1][1], FQ) } };
}
export function checkScheme(o) {
  if (!o || o.protocol !== 'groth16' || !['bls12381', 'bls12-381'].includes(o.curve)) throw Error('Wrong proof scheme or curve');
}
export function parsePacket(json, count) {
  if (typeof json !== 'string' || json.length > 100000) throw Error('Oversized or non-text packet');
  const packet = JSON.parse(json);
  if (!packet || !Array.isArray(packet.publicSignals) || packet.publicSignals.length !== count) throw Error('Wrong public-input count');
  for (const s of packet.publicSignals) integer(s, FR);
  checkScheme(packet.proof);
  g1Coordinates(packet.proof.pi_a); g2Coordinates(packet.proof.pi_b); g1Coordinates(packet.proof.pi_c);
  return packet;
}

// Same accepted boundary as parsePacket; retain decoded integers for the
// prepared adapter instead of discarding them and reparsing for each library.
export function decodePacket(json,count) {
  if(typeof json!=='string'||json.length>100000)throw Error('Oversized or non-text packet');
  const packet=JSON.parse(json);
  if(!packet||!Array.isArray(packet.publicSignals)||packet.publicSignals.length!==count)throw Error('Wrong public-input count');
  const signals=packet.publicSignals.map(s=>integer(s,FR));
  checkScheme(packet.proof);
  return {signals,a:g1Coordinates(packet.proof.pi_a),b:g2Coordinates(packet.proof.pi_b),c:g1Coordinates(packet.proof.pi_c),header:packet.header};
}
export function scalarBytesLE(n) {
  if(typeof n!=='bigint'||n<0n||n>=FR)throw Error('Noncanonical scalar');
  const out=new Uint8Array(32);
  for(let i=0;i<32;i++){out[i]=Number(n&255n);n>>=8n;}
  return out;
}
