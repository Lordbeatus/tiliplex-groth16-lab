import {decodePacket,g1Coordinates,g2Coordinates,checkScheme,COUNTS,FR,FQ} from './encoding.mjs';
import {decodeBinaryPacket} from './binary.mjs';
import {checkDecodedHeaderBinding} from './header-digest.mjs';

// Private, single-threaded instance. Fixed-key tables and G2 coefficients stay
// in WASM memory; proof points and changing accumulators are recomputed.
export async function prepareFusedVerifier(wasmBytes,meta,suppliedKey,count,{fused=true}={}) {
  meta=Object.freeze({...meta});
  if(meta.version!==1||meta.curve!=='bls12-381'||meta.memoryPages!==25||meta.prePSize!==288||meta.preQSize!==20448)throw Error('Unsupported kernel');
  const key=structuredClone(suppliedKey);checkScheme(key);
  if(![...COUNTS,2].includes(count)||key.nPublic!==count||key.IC?.length!==count+1)throw Error('Wrong verification-key shape');
  const memory=new WebAssembly.Memory({initial:25,maximum:512});
  const {instance}=await WebAssembly.instantiate(wasmBytes,{env:{memory}}),e=instance.exports;
  if(!Number.isSafeInteger(meta.heapStart)||meta.heapStart!==new DataView(memory.buffer).getUint32(0,true))throw Error('Kernel allocation metadata mismatch');
  let heap=meta.heapStart,bytes=new Uint8Array(memory.buffer),view=new DataView(memory.buffer);
  const alloc=n=>{const p=heap;heap+=Math.ceil(n/8)*8;if(heap>memory.buffer.byteLength){memory.grow(Math.ceil((heap-memory.buffer.byteLength)/65536));bytes=new Uint8Array(memory.buffer);view=new DataView(memory.buffer);}return p;};
  const put=(p,x)=>{if(typeof x!=='bigint'||x<0n||x>=FQ)throw Error('Noncanonical coordinate');for(let j=0;j<6;j++){view.setBigUint64(p+8*j,x&0xffffffffffffffffn,true);x>>=64n;}};
  function g1(p,d){put(p,d.x);put(p+48,d.y);e.g1m_toMontgomeryAffine(p,p);e.f1m_one(p+96);}
  function g2(p,d){put(p,d.x.c0);put(p+48,d.x.c1);put(p+96,d.y.c0);put(p+144,d.y.c1);e.g2m_toMontgomeryAffine(p,p);e.f2m_one(p+192);}
  function load1(a){const p=alloc(144);g1(p,g1Coordinates(a));if(!e.tiliplex_g1m_validateAffine(p))throw Error('Invalid G1 key point');return p;}
  function load2(a){const p=alloc(288);g2(p,g2Coordinates(a));if(!e.tiliplex_g2m_validateAffine(p))throw Error('Invalid G2 key point');return p;}
  const alpha=load1(key.vk_alpha_1),beta=load2(key.vk_beta_2),gamma=load2(key.vk_gamma_2),delta=load2(key.vk_delta_2),ic=key.IC.map(load1);
  const target=alloc(576),preGamma=alloc(meta.preQSize),preDelta=alloc(meta.preQSize);
  e.bls12381_pairing(alpha,beta,target);
  e.g2m_neg(gamma,gamma);e.g2m_neg(delta,delta);
  e.bls12381_prepareG2(gamma,preGamma);e.bls12381_prepareG2(delta,preDelta);
  const bits=count===2?128:255,windows=Math.ceil(bits/4),tableBytes=count*windows*15*144;
  if(tableBytes>24*1024*1024)throw Error('Fixed-base table memory limit');
  const tables=alloc(tableBytes),scaled=alloc(144),multiple=alloc(144);
  for(let i=0;i<count;i++) {
    e.g1m_copy(ic[i+1],scaled);
    for(let w=0;w<windows;w++) {
      e.g1m_copy(scaled,multiple);
      for(let digit=1;digit<16;digit++) {
        const p=tables+((i*windows+w)*15+digit-1)*144;
        e.g1m_normalize(multiple,p);
        if(digit<15)e.g1m_add(multiple,scaled,multiple);
      }
      if(w+1<windows)for(let k=0;k<4;k++)e.g1m_double(scaled,scaled);
    }
  }
  const a=alloc(144),b=alloc(288),c=alloc(144),x=alloc(144);
  const preA=alloc(meta.prePSize),preX=alloc(meta.prePSize),preC=alloc(meta.prePSize),preB=alloc(meta.preQSize);
  const result=alloc(576),temp=alloc(576),sequential=alloc(576);
  function pairingLoop() {
    if(fused)e.tiliplex_miller3(preA,preB,preX,preGamma,preC,preDelta,result);
    else {
      e.bls12381_millerLoop(preA,preB,result);
      e.bls12381_millerLoop(preX,preGamma,temp);e.ftm_mul(result,temp,result);
      e.bls12381_millerLoop(preC,preDelta,temp);e.ftm_mul(result,temp,result);
    }
  }
  // Startup consistency check against the original three separate loops.
  e.bls12381_prepareG1(alpha,preA);e.bls12381_prepareG2(beta,preB);
  e.bls12381_prepareG1(ic[0],preX);e.bls12381_prepareG1(ic[1],preC);
  e.tiliplex_miller3(preA,preB,preX,preGamma,preC,preDelta,result);
  e.bls12381_millerLoop(preA,preB,sequential);
  e.bls12381_millerLoop(preX,preGamma,temp);e.ftm_mul(sequential,temp,sequential);
  e.bls12381_millerLoop(preC,preDelta,temp);e.ftm_mul(sequential,temp,sequential);
  if(!e.ftm_eq(result,sequential))throw Error('Fused Miller loop disagrees with original arithmetic');
  let busy=false,closed=false;
  async function check(packet,profile=false) {
    if(closed||busy)throw Error(closed?'Verifier closed':'Verifier requires sequential calls');busy=true;
    const stages={};let t=profile?performance.now():0;
    const mark=name=>{if(profile){const now=performance.now();stages[name]=now-t;t=now;}};
    try {
      const d=typeof packet==='string'?decodePacket(packet,count):decodeBinaryPacket(packet,count);mark('decodeMs');
      if(count===2&&!await checkDecodedHeaderBinding(d))throw Error('Header digest mismatch');mark('headerBindingMs');
      g1(a,d.a);g2(b,d.b);g1(c,d.c);mark('wasmEncodingMs');
      if(!e.tiliplex_g1m_validateAffine(a)||!e.tiliplex_g2m_validateAffine(b)||!e.tiliplex_g1m_validateAffine(c))throw Error('Invalid proof point');mark('subgroupChecksMs');
      e.g1m_copy(ic[0],x);
      for(let i=0;i<count;i++) {
        let scalar=d.signals[i];
        if(scalar<0n||scalar>=FR||scalar>=(1n<<BigInt(bits)))throw Error('Scalar outside table range');
        for(let w=0;w<windows;w++) {
          const digit=Number(scalar&15n);scalar>>=4n;
          if(digit)e.g1m_addMixed(x,tables+((i*windows+w)*15+digit-1)*144,x);
        }
      }
      mark('publicInputMsmMs');
      e.bls12381_prepareG1(a,preA);e.bls12381_prepareG1(x,preX);e.bls12381_prepareG1(c,preC);
      e.bls12381_prepareG2(b,preB);mark('pointPreparationMs');
      pairingLoop();mark('millerLoopMs');
      e.bls12381_finalExponentiation(result,result);const accepted=e.ftm_eq(result,target)===1;mark('finalExponentiationMs');
      return {accepted,stages};
    } catch(error) {return {accepted:false,stages,error:String(error?.message??error)};}
    finally {busy=false;}
  }
  return {backend:'wasmcurves-fixed-base-'+(fused?'fused3':'sequential3')+'-wasm-subgroups-'+meta.fieldMultiply+'-v1',publicInputCount:count,
    verify:async packet=>(await check(packet)).accepted,profile:packet=>check(packet,true),close:()=>{closed=true;},
    preparation:{fixedBase:true,fixedBaseWindowBits:4,fixedBaseTableBytes:tableBytes,wasmMemoryBytes:memory.buffer.byteLength,
      fixedG2Prepared:true,fixedTargetPairing:true,proofCaching:false,subgroupValidation:'BLS12-381 endomorphism criteria; on-curve and nonidentity required',
      pairingTerms:3,finalExponentiations:1,fusedMillerLoop:fused,crossProofBatching:false}};
}
