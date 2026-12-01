import assert from 'node:assert/strict';
import {bls12_381 as bls} from '@noble/curves/bls12-381';
import {createVerifier} from '../src/crypto.mjs';
import {FQ,FR,g2Coordinates} from '../src/encoding.mjs';
import {WRONG_SUBGROUP_G2} from '../src/correctness.mjs';

const neg=n=>String((FQ-BigInt(n))%FQ);
export function checkG2SubgroupFixture() {
  const {x,y}=g2Coordinates(WRONG_SUBGROUP_G2);
  const mul=(a,b)=>({c0:(a.c0*b.c0-a.c1*b.c1+FQ*FQ)%FQ,c1:(a.c0*b.c1+a.c1*b.c0)%FQ});
  const x3=mul(mul(x,x),x);
  assert.deepEqual(mul(y,y),{c0:(x3.c0+4n)%FQ,c1:(x3.c1+4n)%FQ});
  const p=bls.G2.ProjectivePoint.fromAffine({x,y});
  // Unrestricted double/add: multiplying by FR with a subgroup-only scalar API
  // could reduce it to zero and would not test subgroup membership.
  let n=FR,q=p,r=bls.G2.ProjectivePoint.ZERO;
  while(n){if(n&1n)r=r.add(q);q=q.double();n>>=1n;}
  assert.equal(r.equals(bls.G2.ProjectivePoint.ZERO),false);
  assert.throws(()=>p.assertValidity());
}

export async function checkKeyIsolation(fixture,modes) {
  const checks=[];
  const invalid=[
    ['count',k=>k.nPublic++], ['IC-length',k=>k.IC.pop()],
    ['identity',k=>k.vk_alpha_1=['0','1','0']],
    ['subgroup-G1',k=>k.vk_alpha_1=['0','2','1']],
    ['subgroup-G2',k=>k.vk_gamma_2=structuredClone(WRONG_SUBGROUP_G2)],
    ['curve',k=>k.curve='bn128'], ['noncanonical',k=>k.IC[0][0]='00'],
  ];
  const wrong=[
    ['alpha',k=>k.vk_alpha_1[1]=neg(k.vk_alpha_1[1])],
    ...['vk_beta_2','vk_gamma_2','vk_delta_2'].map(field=>[field,k=>k[field][1]=k[field][1].map(neg)]),
    ['IC0',k=>k.IC[0][1]=neg(k.IC[0][1])],
  ];
  for(const mode of modes) {
    for(const [name,mutate] of invalid) {
      const key=structuredClone(fixture.vk);mutate(key);
      let verifier,rejected=false;
      try{verifier=await createVerifier(key,fixture.count,mode);}catch{rejected=true;}
      finally{await verifier?.close?.();}
      assert.equal(rejected,true,mode+' accepted malformed key '+name);
      checks.push({mode,name:'malformed-key-'+name,passed:true});
    }
    for(const [name,mutate] of wrong) {
      const key=structuredClone(fixture.vk);mutate(key);
      const verifier=await createVerifier(key,fixture.count,mode);
      try{assert.equal(await verifier.verify(fixture.packets[0]),false,mode+' accepted wrong key '+name);}
      finally{await verifier.close?.();}
      checks.push({mode,name:'wrong-valid-key-'+name,passed:true});
    }
    const key=structuredClone(fixture.vk),verifier=await createVerifier(key,fixture.count,mode);
    key.vk_alpha_1=['0','2','1'];key.IC.length=0;
    try{assert.equal(await verifier.verify(fixture.packets[0]),true,mode+' retained a mutable caller key');}
    finally{await verifier.close?.();}
    checks.push({mode,name:'caller-key-mutation-does-not-change-preparation',passed:true});
  }
  return {checks,scope:'Key-shape rejection, different valid key points, and cloned-key isolation on the smallest real fixture set'};
}

export async function checkPairingEdges(modes) {
  const mod=n=>(n%FR+FR)%FR;
  const g1=n=>{const p=bls.G1.ProjectivePoint.BASE.multiply(mod(n)).toAffine();return [String(p.x),String(p.y),'1'];};
  const g2=n=>{const p=bls.G2.ProjectivePoint.BASE.multiply(mod(n)).toAffine();return [[String(p.x.c0),String(p.x.c1)],[String(p.y.c0),String(p.y.c1)],['1','0']];};
  const key={protocol:'groth16',curve:'bls12381',nPublic:1,vk_alpha_1:g1(2n),vk_beta_2:g2(3n),vk_gamma_2:g2(7n),vk_delta_2:g2(5n),IC:[g1(1n),g1(-1n)]};
  const checks=[];
  for(const mode of modes){
    const verifier=await createVerifier(key,1,mode);
    try {
      for(const s of [0n,1n,2n,FR-1n]) {
        // A = alpha*beta + gamma*(1-s) + delta*C, B=1, C=4.
        const proof={protocol:'groth16',curve:'bls12381',pi_a:g1(26n+7n*(1n-s)),pi_b:g2(1n),pi_c:g1(4n)};
        const json=JSON.stringify({proof,publicSignals:[String(s)]});
        const accepted=await verifier.verify(json);
        if(!accepted){
          const diagnostic=await verifier.profile(json);
          throw Error(mode+' rejected algebraic equation; input='+s+'; '+(diagnostic.error??'pairing equality returned false')+'; preparation='+JSON.stringify(verifier.preparation??null));
        }
        proof.pi_c=g1(5n);
        assert.equal(await verifier.verify(JSON.stringify({proof,publicSignals:[String(s)]})),false,mode+' accepted changed algebraic C');
        checks.push({mode,publicSignal:String(s),zeroAccumulator:s===1n,validAccepted:true,changedCRejected:true});
      }
    }finally{await verifier.close?.();}
  }
  return {checks,scope:'Real BLS arithmetic on constructed pairing equations, including X=0; not circuit-generated proofs or a soundness test'};
}
