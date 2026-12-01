// Actual Node/SHA-256 component benchmark. No SNARK, signature, network or TPS claims.
import {createHash} from 'node:crypto';import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';import os from 'node:os';import {fileURLToPath} from 'node:url';
import {emptyState,stateRoot,proveTransition,verifyTransition,auditState} from './sparse-order.mjs';
const context='ab'.repeat(32),digest=s=>createHash('sha256').update(s).digest('hex');
const item=n=>({id:digest('id:'+n),timestamp:BigInt(n),payload:digest('body:'+n)});
const rows=[];
for(const pending of [1000,10000,100000]){
  const additions=Array.from({length:pending},(_,i)=>item(i+1));
  const start=performance.now(),base=proveTransition(emptyState(context),{context,additions,cutoff:0n,limit:0});
  const initialBuildMs=performance.now()-start,state=base.state,beforeRoot=stateRoot(state),audit=auditState(state);
  for(const selectedCount of [1,64,Math.min(1024,pending)]){
    const req={context,additions:[],cutoff:BigInt(pending+1),limit:selectedCount};
    // Warm the exact operation once. Each timed run starts from the same immutable full state.
    const warm=proveTransition(state,req);verifyTransition(beforeRoot,req,warm.proof);
    for(let repeat=0;repeat<3;repeat++){
      const cpu=process.cpuUsage(),a=performance.now(),result=proveTransition(state,req),b=performance.now();
      const serialized=JSON.stringify(result.proof),c=performance.now();
      const checked=verifyTransition(beforeRoot,req,JSON.parse(serialized)),d=performance.now();
      const cpuUsage=process.cpuUsage(cpu);
      if(checked.selected.length!==selectedCount||checked.afterRoot!==stateRoot(result.state))throw Error('Benchmark correctness failure');
      rows.push({pending,selectedCount,repeat,initialBuildMs,idHeight:audit.idHeight,orderHeight:audit.orderHeight,
        producerWitnessMs:b-a,serializeMs:c-b,parseAndVerifyMs:d-c,combinedCpuMicroseconds:cpuUsage,
        witnessBytes:Buffer.byteLength(serialized),witnessNodes:checked.witnessNodes,
        fullIndexNodeCount:2*pending});
    }
    console.log(JSON.stringify(rows.at(-1)));
  }
}
const result={schema:'tiliplex.pending-index.benchmark.v1',recordedAt:new Date().toISOString(),
  scope:'Persistent SHA-256 AVL pending-index component only, no consensus/cryptographic proof production/transaction execution/phone measurement.',
  measurement:'Warm, sequential, same process, three repetitions per state/selection size; host-dependent. Seeding and audit excluded from transition timing; parse+replay included in verifier timing. No transaction signatures or network.',
  host:{node:process.version,os:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length},rows};
const out=fileURLToPath(new URL('../results/',import.meta.url));await mkdir(out,{recursive:true});
await writeFile(out+'producer-index.json',JSON.stringify(result,null,2)+'\n');
