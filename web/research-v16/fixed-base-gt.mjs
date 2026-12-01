// Research only. Move the public-input pairing contribution into fixed GT
// tables by bilinearity. This preserves the Groth16 equation, but uses more
// key-specific memory than G1 tables and has no phone performance evidence.
import {FR} from './encoding.mjs';
export function prepareFixedBaseGt(Gt,bases,{scalarBits=128,windowBits=8,maxTableBytes=32*1024*1024}={}) {
 if(!Gt||Gt.n8!==576||!Array.isArray(bases)||bases.length<1||bases.length>16||![128,255].includes(scalarBits)||![4,6,8].includes(windowBits))throw Error('Unsupported GT table shape');
 const windows=Math.ceil(scalarBits/windowBits),digits=2**windowBits,tableBytes=bases.length*windows*(digits-1)*Gt.n8;
 if(!Number.isSafeInteger(maxTableBytes)||tableBytes>maxTableBytes)throw Error('GT table memory budget exceeded');
 const own=p=>{if(!(p instanceof Uint8Array)||p.length!==576)throw Error('Invalid GT encoding');return p.slice();};
 const copies=bases.map(own),identity=own(Gt.one);
 if(copies.some(b=>Gt.isZero(b)))throw Error('Zero is not a GT element');
 // The caller supplies pairings of already validated verification-key points.
 // Membership is inherited from that construction, not assumed for wire input.
 const tables=copies.map(base=>{const rows=[];let scale=base;for(let j=0;j<windows;j++){
  const row=[null,own(scale)];for(let d=2;d<digits;d++)row.push(Gt.mul(row[d-1],scale));rows.push(row);
  if(j+1<windows)for(let k=0;k<windowBits;k++)scale=Gt.square(scale);
 }return rows;});
 const mask=BigInt(digits-1),limit=1n<<BigInt(scalarBits);
 return {evaluate(scalars){
  if(!Array.isArray(scalars)||scalars.length!==copies.length||scalars.some(s=>typeof s!=='bigint'||s<0n||s>=FR||s>=limit))throw Error('Noncanonical GT scalar');
  let result=identity.slice(),multiplications=0;
  for(let i=0;i<scalars.length;i++){let s=scalars[i];for(let j=0;j<windows;j++){const d=Number(s&mask);s>>=BigInt(windowBits);if(d){result=Gt.mul(result,tables[i][j][d]);multiplications++;}}}
  return {value:result,multiplications};
 },preparation:{tableBytes,windows,windowBits,scalarBits,bases:bases.length,maximumDenseGtMultiplications:bases.length*windows,proofCaching:false,publicScalarsOnly:true,scope:'Lookup buffer bytes only; JS objects and curve memory excluded'}};
}
