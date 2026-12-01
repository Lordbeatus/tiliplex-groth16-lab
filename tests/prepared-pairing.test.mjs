import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareThreeTermPairing} from '../src/prepared-pairing.mjs';

// An independent bilinear exponent model, NOT real BLS arithmetic. A nontrivial
// final exponent catches comparing a Miller output with a reduced GT target.
function model() {
  const mod=n=>(n%101n+101n)%101n,gt=n=>({v:mod(n),byteLength:96});
  const calls={fixedPairings:0,g2:[],final:0,miller:0};
  const curve={
    G1:{isZero:p=>mod(p)===0n,toAffine:p=>p,toJacobian:p=>p},G2:{neg:p=>mod(-p),toAffine:p=>p,toJacobian:p=>p},
    Gt:{one:gt(0n),mul:(a,b)=>gt(a.v+b.v),eq:(a,b)=>a.v===b.v},
    pairing:(p,q)=>{calls.fixedPairings++;return gt(7n*p*q);},
    prepareG1:p=>({p}),prepareG2:q=>{calls.g2.push(q);return {q,byteLength:64};},
    millerLoop:(p,q)=>{calls.miller++;return gt(p.p*q.q);},
    finalExponentiation:x=>{calls.final++;return gt(7n*x.v);},
  };
  return {curve,calls,mod};
}
const key={alpha:2n,beta:3n,gamma:7n,delta:5n};
test('three-term predicate equals independent four-term algebra including X=0',()=>{
  const {curve,mod}=model(),p=prepareThreeTermPairing(curve,key);
  for(let a=1n;a<20n;a++)for(let b=1n;b<8n;b++)for(let x=0n;x<7n;x++)for(let c=1n;c<6n;c++) {
    assert.equal(p.check(a,b,x,c),mod(-a*b+x*key.gamma+c*key.delta+key.alpha*key.beta)===0n);
  }
  assert.equal(p.check(26n,1n,0n,4n),true);
  assert.equal(p.check(40n,1n,2n,4n),true);
});
test('fixed pairing and negative G2 preparations persist, with no proof-result cache',()=>{
  const {curve,calls}=model(),p=prepareThreeTermPairing(curve,key);
  assert.equal(calls.fixedPairings,1);assert.deepEqual(calls.g2,[94n,96n,3n]);
  const initializedMiller=calls.miller,initializedFinal=calls.final;
  assert.equal(p.check(40n,1n,2n,4n),true);
  assert.equal(p.check(40n,1n,2n,5n),false);
  assert.equal(p.check(40n,1n,2n,4n),true);
  assert.equal(calls.miller-initializedMiller,9);assert.equal(calls.final-initializedFinal,3);assert.equal(calls.fixedPairings,1);
  assert.deepEqual(calls.g2,[94n,96n,3n,1n,1n,1n]);
});
test('key changes produce separate pairing predicates',()=>{
  const {curve}=model(),a=prepareThreeTermPairing(curve,key),b=prepareThreeTermPairing(curve,{...key,alpha:3n});
  assert.equal(a.check(40n,1n,2n,4n),true);assert.equal(b.check(40n,1n,2n,4n),false);
});
test('missing prepared-pairing API fails at initialization',()=>{
  const {curve}=model();delete curve.millerLoop;
  assert.throws(()=>prepareThreeTermPairing(curve,key),/millerLoop/);
});
test('raw preparation receives explicit Jacobian buffers for key and proof points',()=>{
  const {curve}=model(),g1=curve.prepareG1,g2=curve.prepareG2;
  curve.G1.toJacobian=p=>({kind:'G1-Jacobian',scalar:p});
  curve.G2.toJacobian=p=>({kind:'G2-Jacobian',scalar:p});
  curve.prepareG1=p=>{assert.equal(p.kind,'G1-Jacobian');return g1(p.scalar);};
  curve.prepareG2=p=>{assert.equal(p.kind,'G2-Jacobian');return g2(p.scalar);};
  const p=prepareThreeTermPairing(curve,key);
  assert.equal(p.check(40n,1n,2n,4n),true);
  assert.equal(p.check(26n,1n,0n,4n),true);
  assert.equal(p.preparation.pointPreparationFormat,'jacobian');
});
test('raw/high-level pairing disagreement blocks construction',()=>{
  const {curve}=model();curve.pairing=()=>({v:0n,byteLength:96});
  assert.throws(()=>prepareThreeTermPairing(curve,key),/Prepared pairing API mismatch/);
});
