// Actual constraints, separate from the quick model tests. The semantic cases
// explicitly omit authentication to avoid repeating 18 unchanged signature jobs.
// The separate bad-message case DOES evaluate the real Ed25519 relation.
import {spawnSync} from 'node:child_process';import {readFile,writeFile,mkdir} from 'node:fs/promises';import {fileURLToPath} from 'node:url';import path from 'node:path';
import {makeConfiguration,fixtureWitness,requestFor,applyOrder} from '../src/joint/model.mjs';import {normalizeWitness} from '../src/joint/layout.mjs';
import {buildNativeCircuit} from '../src/joint/circuit.mjs';import {jointSourceHash} from './joint-source.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),which=process.argv.find(x=>x.startsWith('--case='))?.slice(7);
const pendingOnly=process.argv.includes('--pending-only');
const names=pendingOnly?['valid-pending','pending-priority-edit']:['valid','standalone-order','standalone-exec','balance-forgery','order-omission','median-hint','cutoff-hint','selection-hint','signature-message'];
if(which){
  const started=performance.now();let summary;
  if(which==='signature-message'){
    const {R1CS}=await import('../src/joint/r1cs.mjs'),{fixtureKey}=await import('../src/joint/ed25519.mjs'),{verifySignatureCircuit}=await import('../src/joint/ed25519-r1cs.mjs');
    const key=fixtureKey('constraint-negative'),signed=Buffer.alloc(32,29),message=Buffer.from(signed);message[0]^=1;
    const b=new R1CS({publicValues:[]});verifySignatureCircuit(b,{publicKeys:[key.publicKey],keyIndex:b.c(0),message:b.inputBytes(message,'message'),signature:b.inputBytes(key.sign(signed),'signature')});summary=b.finish();
  }else{
    const c=makeConfiguration({authors:4,programId:await jointSourceHash()}),mode=which==='standalone-order'?'ORDER':which==='standalone-exec'?'EXEC':'JOINT',w=normalizeWitness(c,fixtureWitness(c,1),mode),witnessHints={};
    if(which==='valid-pending'||which==='pending-priority-edit'){
      for(let i=1;i<4;i++)w.request.chunks[i]={advanced:false,header:null,signature:'00'.repeat(64)};
      w.orderBefore=applyOrder(c,w.orderBefore,w.request).state;
      w.request=requestFor(c,w.orderBefore,null,{timestamp:700n,finalizedThrough:2n});
      for(let i=1;i<4;i++)w.request.chunks[i]={advanced:false,header:null,signature:'00'.repeat(64)};
      const next=applyOrder(c,w.orderBefore,w.request);w.orderAfter=next.state;w.orderOutput=next.output;
      if(w.orderBefore.pending.length!==1||w.orderAfter.pending.length!==1||next.output.length)throw Error('Pending-preservation fixture did not defer the body');
      if(which==='pending-priority-edit')w.orderAfter.pending[0].timestamp+=1n;
    }
    if(which==='balance-forgery'){w.executionAfter.balances[0]+=1n;w.executionAfter.balances[1]-=1n;}
    if(which==='order-omission'){w.orderAfter.history.pop();w.orderOutput=[];}
    if(which==='median-hint')witnessHints.median=0n;
    if(which==='cutoff-hint')witnessHints.cutoff=0n;
    if(which==='selection-hint')witnessHints.selectedIndex=-1;
    summary=buildNativeCircuit(w,{authentication:false,witnessHints}).summary;
  }
  const positive=which==='valid'||which==='valid-pending'||which.startsWith('standalone-');
  const passed=positive?summary.failed.length===0:summary.failed.length>0;
  console.log(JSON.stringify({case:which,passed,expected:positive?'satisfied':'unsatisfied',constraints:summary.constraints,constraintSha256:summary.constraintSha256,failed:summary.failed,elapsedMs:performance.now()-started,authenticationConstrained:which==='signature-message'}));if(!passed)process.exitCode=1;
}else{
  const cases=[];
  for(const name of names){
    console.log('Checking actual constraints: '+name);
    const run=spawnSync(process.execPath,['--max-old-space-size=12288',fileURLToPath(import.meta.url),'--case='+name],{cwd:root,encoding:'utf8',timeout:300000,maxBuffer:4*1024*1024});
    if(run.status!==0)throw Error(name+' failed: '+(run.stderr||run.stdout||run.error));
    const result=JSON.parse(run.stdout.trim().split('\n').at(-1));cases.push(result);console.log(JSON.stringify(result));
  }
  const hashes=new Set(cases.filter(x=>x.case!=='signature-message').map(x=>x.constraintSha256));if(hashes.size!==1)throw Error('Witness/mode changed the semantic relation');
  await mkdir(path.join(root,'results'),{recursive:true});await writeFile(path.join(root,'results',pendingOnly?'native-pending-adversarial.json':'native-adversarial.json'),JSON.stringify({schema:'tiliplex.native-adversarial.v1',sourceSha256:await jointSourceHash(),cases,scope:'Actual arithmetic constraints; semantic cases omit unchanged authentication jobs, bad-message case includes the real Ed25519 relation. No Groth16 proof or soundness audit.'},null,2)+'\n');
}
