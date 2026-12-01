import {buildEngine} from '../../vendor/research-v8/ffjavascript.js';
export async function createResearchCurve(bytes,metadata){
  if(metadata.version!==15||metadata.fieldArithmetic!=='wasmcurves-0.2.2-original'||!metadata.compressed||!Number.isSafeInteger(metadata.checkedPreparation?.fallbackCounter))throw Error('Unsupported research kernel');
  const wasm={...metadata.wasm,code:new Uint8Array(bytes)},q=BigInt(wasm.q),r=BigInt(wasm.r);
  return buildEngine({name:'bls12381',wasm,q,r,n8q:48,n8r:32,singleThread:true,
    cofactorG1:0x396c8c005555e1568c00aaab0000aaabn,
    cofactorG2:0x5d543a95414e7f1091d50792876a202cd91de4547085abaa68a205b2e5a7ddfa628f1cb4d9e82ef21537e293a6691ae1616ec6e786f0c70cf1c38e31c7238e5n});
}

