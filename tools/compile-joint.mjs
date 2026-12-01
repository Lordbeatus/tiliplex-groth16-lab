import {mkdir,writeFile,readFile,rm} from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {makeConfiguration,fixtureWitness} from '../src/joint/model.mjs';import {normalizeWitness} from '../src/joint/layout.mjs';
import {buildNativeCircuit} from '../src/joint/circuit.mjs';import {writeR1CS,writeWitness} from '../src/joint/r1cs.mjs';
import {checkSerialized} from '../src/joint/serialized-check.mjs';import {jointSourceHash} from './joint-source.mjs';import {fileHash} from './setup-files.mjs';
export const stringifyWitness=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?{$bigint:v.toString()}:v,2)+'\n';
export const parseWitness=text=>JSON.parse(text,(_,v)=>v&&typeof v==='object'&&Object.keys(v).length===1&&typeof v.$bigint==='string'?BigInt(v.$bigint):v);
export async function compileJoint({root,authors=4,independent=true,progress=console.log}={}){
  const sourceSha256=await jointSourceHash(),configuration=makeConfiguration({authors,programId:sourceSha256}),directory=path.join(root,'.build','native-v1',sourceSha256.slice(0,16)+'-authors-'+authors);
  await mkdir(directory,{recursive:true});const reportFile=path.join(directory,'compiled.json');
  try{
    const prior=JSON.parse(await readFile(reportFile,'utf8'));
    if(prior.sourceSha256===sourceSha256&&prior.configurationDigest===configuration.digest&&prior.authenticationConstrained===true&&prior.failed.length===0&&await fileHash(path.join(directory,'circuit.r1cs'))===prior.r1csSha256&&await fileHash(path.join(directory,'joint-0.wtns'))===prior.witnessSha256){progress('Reusing hash-matched real native R1CS/witness checkpoint.');return {...prior,directory,configuration};}
  }catch(e){if(e.code!=='ENOENT')progress('Rechecking native compile checkpoint: '+e.message);}
  const raw=normalizeWitness(configuration,fixtureWitness(configuration,1),'JOINT'),constraints=path.join(directory,'constraints.partial'),r1cs=path.join(directory,'circuit.r1cs'),witness=path.join(directory,'joint-0.wtns');
  progress('Building the actual native arithmetic relation, including all Ed25519 checks.');
  const result=buildNativeCircuit(raw,{constraintFile:constraints,authentication:true,progress:x=>progress(JSON.stringify(x))});
  if(result.summary.failed.length)throw Error('Genuine native witness failed: '+JSON.stringify(result.summary.failed));
  writeR1CS(r1cs,constraints,result.summary);writeWitness(witness,result.builder.values);await rm(constraints);
  let serialized=null;if(independent){progress('Independently evaluating the serialized R1CS and WTNS.');serialized=checkSerialized(r1cs,witness,{progress:x=>progress(JSON.stringify(x))});if(serialized.failed.length)throw Error('Serialized native constraints failed: '+serialized.failed.join(','));}
  const report={...result.summary,schema:'tiliplex.native-r1cs-build.v1',sourceSha256,configurationDigest:configuration.digest,authors,programId:sourceSha256,r1csSha256:await fileHash(r1cs),witnessSha256:await fileHash(witness),requiredPower:Math.ceil(Math.log2(result.summary.constraints+3)),headerHex:result.header.toString('hex'),serialized,recordedAt:new Date().toISOString(),scope:'Actual generated arithmetic relation and witness; Groth16 setup/proof generation are separate gates'};
  await writeFile(path.join(directory,'witness-0.json'),stringifyWitness(raw));await writeFile(path.join(directory,'configuration.json'),JSON.stringify(configuration.core,null,2)+'\n');await writeFile(reportFile,JSON.stringify(report,null,2)+'\n');
  progress(JSON.stringify({constraints:report.constraints,wires:report.wires,requiredPower:report.requiredPower,authors,failed:report.failed}));
  return {...report,directory,configuration};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=fileURLToPath(new URL('../',import.meta.url));const argument=process.argv.find(x=>/^--authors=/.test(x)),authors=argument?Number(argument.split('=')[1]):4;
  compileJoint({root,authors}).catch(e=>{console.error('NATIVE CIRCUIT COMPILE FAILED: '+e.message);process.exitCode=1;});
}
