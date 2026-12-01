import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {encodeBinaryFixtureSet,decodeBinaryFixtureSet,binaryPacketToJson} from '../src/binary.mjs';
import {decodePacket} from '../src/encoding.mjs';
import assert from 'node:assert/strict';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function buildBinaryFixtures(manifest){
  const reports=[];
  for(const entry of [...manifest.sets,...(manifest.digest?[manifest.digest]:[])]){
    const original=await readFile('fixtures/'+entry.file);
    if(hash(original)!==entry.sha256||original.length!==entry.bytes)throw Error('Original fixture integrity failure');
    const set=JSON.parse(original),bytes=encodeBinaryFixtureSet(set),decoded=decodeBinaryFixtureSet(bytes,set.count);
    assert.deepEqual(decoded.vk,set.vk);
    for(let i=0;i<16;i++)assert.deepEqual(decodePacket(binaryPacketToJson(decoded.packets[i],set.count),set.count),decodePacket(set.packets[i],set.count));
    const sha256=hash(bytes),file='binary-v1-'+sha256.slice(0,16)+'.bin';
    await writeFile('fixtures/'+file,bytes);
    entry.binary={schema:'tiliplex.lab.binary-fixtures.v1',file,bytes:bytes.length,sha256};
    reports.push({count:set.count,circuitId:entry.circuitId??'tiliplex.lab.squares.v1',jsonBytes:original.length,binaryBytes:bytes.length,scope:'Fixture file size including key metadata; not production bandwidth'});
  }
  return reports;
}
