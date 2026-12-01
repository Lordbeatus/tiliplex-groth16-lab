import {encodeBinaryPacket,decodeBinaryPacket,binaryPacketToJson} from '../src/binary.mjs';
import {decodePacket} from '../src/encoding.mjs';
import {correctnessCases} from '../src/correctness.mjs';
import assert from 'node:assert/strict';
export async function checkBinaryTransport(reference,candidate,packets,count){
  let checked=0,encoderRejections=0;
  for(const {name,json,expected} of correctnessCases(packets)){
    let bytes;
    try{bytes=encodeBinaryPacket(json,count);}catch(e){if(expected)throw e;encoderRejections++;continue;}
    const a=await reference.verify(json),b=await candidate.verify(bytes);checked++;
    if(a!==expected||b!==expected)throw Error(`Binary differential failure ${name}: reference=${a}, candidate=${b}, expected=${expected}`);
    if(expected)assert.deepEqual(decodePacket(binaryPacketToJson(bytes,count),count),decodePacket(json,count));
  }
  const good=encodeBinaryPacket(packets[0],count),bad=[];
  for(const offset of [0,4,5,6,7,8,10,12]){const b=new Uint8Array(good);b[offset]^=1;bad.push(b);}
  bad.push(good.subarray(1),good.subarray(0,-1),new Uint8Array(good.length+1));
  const noncanonical=new Uint8Array(good);noncanonical.fill(255,16,64);bad.push(noncanonical);
  const identity=new Uint8Array(good);identity.fill(0,16,112);bad.push(identity);
  const changedSignal=new Uint8Array(good);changedSignal[400]^=1;bad.push(changedSignal);
  if(count===2){const header=new Uint8Array(good);header[header.length-1]^=1;bad.push(header);}
  for(const bytes of bad){if(await candidate.verify(bytes))throw Error('Malformed binary packet accepted');checked++;}
  decodeBinaryPacket(good,count);
  return {checked,passed:checked,encoderRejections,packetBytes:good.length,scope:'Actual crypto agreement across JSON/binary and malformed binary rejection; not throughput qualification'};
}
