import { FR, FQ } from './encoding.mjs';
// x=(2,0), y^2=x^3+(4,4) on the BLS12-381 twist, but [FR]P != O.
// The host crypto suite independently checks both properties before using it.
export const WRONG_SUBGROUP_G2 = Object.freeze([
  Object.freeze(['2','0']),
  Object.freeze(['3813414062821088896965879244443358096636228247329175415943186029072982909461945441384695595240360445618611812101176','3568027680765585585945490907042741669558639753778547462314760963815399658271727325750766584361357481230047117262172']),
  Object.freeze(['1','0']),
]);

export function correctnessCases(packets) {
  if(packets.length<2)throw Error('At least two distinct fixtures required');
  const checks=[];
  const check=(name,json,expected)=>checks.push({name,json,expected});
  for (let i=0;i<packets.length;i++) check('valid-'+i,packets[i],true);
  const base=JSON.parse(packets[0]);
  const mutate=(fn)=>{const p=structuredClone(base);fn(p);return JSON.stringify(p);};
  check('changed-public-input',mutate(p=>p.publicSignals[0]=String((BigInt(p.publicSignals[0])+1n)%FR)),false);
  check('missing-public-input',mutate(p=>p.publicSignals.pop()),false);
  check('extra-public-input',mutate(p=>p.publicSignals.push('0')),false);
  check('noncanonical-public-input',mutate(p=>p.publicSignals[0]='00'),false);
  check('out-of-field-public-input',mutate(p=>p.publicSignals[0]=String(FR)),false);
  check('negative-public-input',mutate(p=>p.publicSignals[0]='-1'),false);
  check('wrong-curve',mutate(p=>p.proof.curve='bn128'),false);
  check('wrong-protocol',mutate(p=>p.proof.protocol='plonk'),false);
  check('out-of-field-point',mutate(p=>p.proof.pi_a[0]=String(FQ)),false);
  check('off-curve-point',mutate(p=>p.proof.pi_a=['1','1','1']),false);
  check('identity-encoding',mutate(p=>p.proof.pi_a=['0','1','0']),false);
  // (0,2) lies on y^2=x^3+4, but has order3, outside the prime-order G1 subgroup.
  check('on-curve-wrong-subgroup-G1',mutate(p=>p.proof.pi_a=['0','2','1']),false);
  check('C-identity',mutate(p=>p.proof.pi_c=['0','1','0']),false);
  check('C-wrong-subgroup',mutate(p=>p.proof.pi_c=['0','2','1']),false);
  check('G2-identity',mutate(p=>p.proof.pi_b=[['0','0'],['1','0'],['0','0']]),false);
  check('G2-off-curve',mutate(p=>p.proof.pi_b=[['1','1'],['1','1'],['1','0']]),false);
  check('G2-wrong-subgroup',mutate(p=>p.proof.pi_b=WRONG_SUBGROUP_G2),false);
  check('G2-out-of-field',mutate(p=>p.proof.pi_b[0][1]=String(FQ)),false);
  check('G2-noncanonical',mutate(p=>p.proof.pi_b[0][0]='00'),false);
  check('G2-shape',mutate(p=>p.proof.pi_b[0].pop()),false);
  check('point-shape',mutate(p=>p.proof.pi_c.pop()),false);
  check('number-public-input',mutate(p=>p.publicSignals[0]=1),false);
  check('invalid-json','{',false);
  check('null-packet','null',false);
  check('oversized-packet',' '.repeat(100001),false);
  const other=JSON.parse(packets[1]);
  check('proof-statement-mismatch',JSON.stringify({proof:other.proof,publicSignals:base.publicSignals}),false);
  if(Object.hasOwn(base,'header')) {
    check('changed-complete-header',mutate(p=>p.header=(p.header[0]==='0'?'1':'0')+p.header.slice(1)),false);
    check('missing-complete-header',mutate(p=>delete p.header),false);
    check('noncanonical-complete-header',mutate(p=>p.header+='0'),false);
  }
  return checks;
}

export async function runCorrectness(verifier, packets) {
  const checks=[];
  for(const {name,json,expected} of correctnessCases(packets)) {
    const accepted=await verifier.verify(json);
    checks.push({name,accepted,expected,passed:accepted===expected});
    if(accepted!==expected)throw Error('Correctness check failed: '+name);
  }
  return checks;
}
