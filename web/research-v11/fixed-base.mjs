import {FR} from './encoding.mjs';

// Fixed verification-key bases only. Scalars must be public, canonical values.
// Positional base-16 tables avoid per-call doublings and worker dispatch. No
// changing scalar, accumulator, proof point, or result is retained between calls.
export function prepareFixedBaseMsm(G1,points,{scalarBits=255,maxTableBytes=24*1024*1024}={}) {
  if(!G1||!['add','neg','isZero','toJacobian'].every(k=>typeof G1[k]==='function'))throw Error('Unsupported fixed-base G1 API');
  if(!Array.isArray(points)||points.length<1||points.length>128||![128,255].includes(scalarBits))throw Error('Unsupported fixed-base table shape');
  const pointBytes=G1.F?.n8*3,windows=Math.ceil(scalarBits/4);
  const tableBytes=points.length*windows*15*pointBytes;
  if(!Number.isSafeInteger(pointBytes)||pointBytes<=0||!Number.isSafeInteger(maxTableBytes)||maxTableBytes<0||!Number.isSafeInteger(tableBytes)||tableBytes>maxTableBytes)throw Error('Fixed-base table exceeds memory budget');
  const own=p=>{
    const encoded=p instanceof Uint8Array&&p.byteLength===pointBytes?p:G1.toJacobian(p);
    if(!(encoded instanceof Uint8Array)||encoded.byteLength!==pointBytes)throw Error('Unexpected fixed-base Jacobian encoding');
    return new Uint8Array(encoded);
  };
  const bases=points.map(own);
  if(bases.some(p=>G1.isZero(p)))throw Error('Identity fixed base rejected');
  const zero=own(G1.add(bases[0],G1.neg(bases[0])));
  if(!G1.isZero(zero))throw Error('Fixed-base additive identity check failed');
  const tables=bases.map(base=>{
    const rows=[];let scaled=base;
    for(let j=0;j<windows;j++) {
      const row=[null,own(scaled)];
      for(let digit=2;digit<16;digit++)row.push(own(G1.add(row[digit-1],scaled)));
      rows.push(row);
      if(j+1<windows)for(let bit=0;bit<4;bit++)scaled=own(G1.add(scaled,scaled));
    }
    return rows;
  });
  const limit=1n<<BigInt(scalarBits);
  return {
    evaluate(scalars) {
      if(!Array.isArray(scalars)||scalars.length!==bases.length)throw Error('Fixed-base scalar count mismatch');
      for(const scalar of scalars)if(typeof scalar!=='bigint'||scalar<0n||scalar>=FR||scalar>=limit)throw Error('Fixed-base scalar out of canonical range');
      let result=new Uint8Array(zero);
      for(let i=0;i<scalars.length;i++) {
        let remaining=scalars[i];
        for(let j=0;j<windows;j++) {
          const digit=Number(remaining&15n);remaining>>=4n;
          if(digit)result=G1.add(result,tables[i][j][digit]);
        }
      }
      return own(result);
    },
    preparation:{publicInputMethod:'fixed-base-positional-window-v1',fixedBaseWindowBits:4,fixedBaseScalarBits:scalarBits,
      fixedBasePointCount:bases.length,fixedBaseWindows:windows,fixedBaseTableBytes:tableBytes,
      fixedBaseMemoryScope:'Lookup buffers only; base/identity buffers, JS objects, and engine memory excluded',
      publicScalarsOnly:true,msmResultCaching:false,msmSchedule:'synchronous G1 additions; no multiExp worker dispatch'}
  };
}
