import {FQ,integer,decodePacket} from './encoding.mjs';import {encodeBinaryPacket,decodeBinaryPacket} from './binary.mjs';
export const HINT_BYTES=289,VERSION=3,SCHEME=2;
export const baseLength=count=>400+count*(count===2?16:32)+(count===2?64:0);
const valid=n=>{if(![1,2,16].includes(n))throw Error('Unsupported input count');};
const inputBytes=x=>{if(x instanceof ArrayBuffer)return new Uint8Array(x);if(x instanceof Uint8Array&&x.buffer instanceof ArrayBuffer)return x;throw Error('Expected exclusive byte buffer');};
function hint(h){if(!h||![0,1].includes(h.chart)||!Array.isArray(h.t)||h.t.length!==6)throw Error('Malformed quotient hint');const t=h.t.map(x=>integer(x,FQ));if(h.chart&&t.some(x=>x!==0n))throw Error('Noncanonical infinity chart');return {chart:h.chart,t};}
function encodeHint(h){const out=new Uint8Array(HINT_BYTES);out[0]=h.chart;for(let i=0;i<6;i++){let x=h.t[i];for(let j=47;j>=0;j--,x>>=8n)out[1+i*48+j]=Number(x&255n);}return out;}
export function attachHint(json,h){const p=JSON.parse(json);delete p.residueHint;p.quotientHint={chart:h.chart,t:h.t.map(String)};hint(p.quotientHint);return JSON.stringify(p);}
export function encodePacket(json,count){valid(count);const p=JSON.parse(json),h=encodeHint(hint(p.quotientHint)),base=encodeBinaryPacket(json,count),out=new Uint8Array(base.length+HINT_BYTES);out.set(base);out.set(h,base.length);out[4]=VERSION;out[5]=SCHEME;new DataView(out.buffer).setUint32(12,out.length);return out;}
export function decodeForWasm(input,count){
 valid(count);if(typeof input==='string'){if(input.length>110000)throw Error('Oversized JSON');const p=JSON.parse(input),h=hint(p.quotientHint);return {...decodePacket(input,count),hintBytes:encodeHint(h)};}
 const caller=inputBytes(input),n=baseLength(count),size=n+HINT_BYTES;if(caller.length!==size)throw Error('Wrong quotient packet length');const raw=caller.slice(),v=new DataView(raw.buffer),prefix=[84,76,80,66,VERSION,SCHEME,count===2?1:0,count===2?16:32];if(prefix.some((x,i)=>raw[i]!==x)||v.getUint16(8)!==count||v.getUint16(10)!==(count===2?64:0)||v.getUint32(12)!==size)throw Error('Wrong quotient framing');
 const base=raw.slice(0,n);base[4]=1;base[5]=0;new DataView(base.buffer).setUint32(12,n);return {...decodeBinaryPacket(base,count),hintBytes:raw.subarray(n)};
}
export function decodePlainOwned(input,count){if(typeof input==='string')return decodePacket(input,count);return decodeBinaryPacket(inputBytes(input).slice(),count);}
