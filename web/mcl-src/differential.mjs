import {FR} from './encoding.mjs';
import {correctnessCases} from './correctness.mjs';
export async function runDifferential(reference,candidate,packets) {
  let checked=0;const base=JSON.parse(packets[0]),other=JSON.parse(packets[1]);
  const compare=async(name,json,expected)=>{
    // Sequential calls: never share an ffjavascript engine concurrently.
    const a=await reference.verify(json),b=await candidate.verify(json);checked++;
    if(a!==expected||b!==expected)throw Error(`Differential failure ${name}: reference=${a}, candidate=${b}, expected=${expected}`);
  };
  for(const {name,json,expected} of correctnessCases(packets))await compare(name,json,expected);
  for(let i=0;i<base.publicSignals.length;i++){
    const p=structuredClone(base);p.publicSignals[i]=String((BigInt(p.publicSignals[i])+1n)%FR);
    await compare('public-position-'+i,JSON.stringify(p),false);
  }
  for(const component of ['pi_a','pi_b','pi_c']){
    const p=structuredClone(base);p.proof[component]=other.proof[component];
    await compare('mixed-proof-'+component,JSON.stringify(p),false);
  }
  return {checked,passed:checked,scope:'Finite reference agreement plus expected rejection; not a soundness proof'};
}

export async function profileFixtures(verifier,packets) {
  const samples=[];
  for(const p of packets){const r=await verifier.profile(p);if(!r.accepted)throw Error('Profile fixture rejected: '+r.error);samples.push(r.stages);}
  const means={};
  for(const name of Object.keys(samples[0]))means[name]=samples.reduce((sum,s)=>sum+s[name],0)/samples.length;
  return {scope:'Separate instrumented diagnostic pass before load; stage clock overhead included; not sustained timing',samples,means};
}
