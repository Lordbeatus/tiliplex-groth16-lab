import {makeConfiguration,fixtureWitness} from '../src/joint/model.mjs';
import {normalizeWitness} from '../src/joint/layout.mjs';
import {buildNativeCircuit} from '../src/joint/circuit.mjs';
const authors=Number(process.env.JOINT_AUTHORS??1),mode=process.env.JOINT_MODE??'JOINT',authentication=!process.argv.includes('--semantic-only');
const c=makeConfiguration({authors}),w=normalizeWitness(c,fixtureWitness(c,1),mode),start=performance.now();
const result=buildNativeCircuit(w,{authentication,progress:x=>console.log(JSON.stringify(x))});
console.log(JSON.stringify({...result.summary,elapsedMs:performance.now()-start,headerBytes:result.header.length},null,2));
if(result.summary.failed.length)process.exitCode=1;
