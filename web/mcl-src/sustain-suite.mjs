import {SUSTAIN_MODES,createMessageLoad} from './message-load.mjs?v=5';
export async function runSustainSuite({worker,progress=()=>{},signal}){
 if(signal?.aborted){worker.terminate();throw Error('Stopped: test cancelled');}
 let current=null,waiters=new Map(),failed=null;const runs=[];
 const expect=type=>new Promise((resolve,reject)=>{if(failed)return reject(failed);if(waiters.has(type))throw Error('Duplicate waiter');waiters.set(type,{resolve,reject});});
 const fail=e=>{failed=e;for(const w of waiters.values())w.reject(e);waiters.clear();worker.terminate();};
 const abort=()=>fail(Error('Stopped: page hidden or test cancelled'));signal?.addEventListener('abort',abort,{once:true});
 worker.onerror=e=>fail(Error(e.message??String(e)));
 worker.onmessage=({data:d})=>{
  try{
   if(d.type==='error')return fail(Error(d.message));
   if(d.type==='verified'){if(!current)throw Error('Unexpected proof result');current.receive(d);return;}
   if(d.type==='status'){progress({message:d.message});return;}
   if(d.type==='progress'){progress({message:'Timer control at 40/s',metrics:d.metrics});return;}
   const w=waiters.get(d.type);if(!w)throw Error('Unexpected message '+d.type);waiters.delete(d.type);w.resolve(d);
  }catch(e){fail(e);}
 };
 try{
  const ready=expect('initialized');worker.postMessage({type:'initialize'});const initialized=await ready;
  for(const mode of SUSTAIN_MODES){
   progress({message:`Run ${runs.length+1}/${SUSTAIN_MODES.length}: ${mode.id}`,runIndex:runs.length,mode});
   const finished=expect('finished');finished.catch(()=>{});let accepting;
   if(mode.kind==='message')accepting=expect('accepting');
   worker.postMessage({type:'begin',mode});
   if(accepting){
    await accepting;
    current=createMessageLoad({packets:initialized.packets[mode.wireFormat],batchSize:mode.batchSize,durationSeconds:30,
     post:(message,transfer)=>{if(failed)throw failed;worker.postMessage(message,transfer);},progress:metrics=>progress({message:mode.id+' at 40/s',metrics})});
    await current.offer();if(failed)throw failed;worker.postMessage({type:'finish'});
   }
   const result=await finished;
   const run=mode.kind==='timer'?result.workerResult:current.result();current=null;
   runs.push({mode:mode.id,...run,diagnostics:result.diagnostics,workerQueue:result.queue??null,unpacedBefore:result.unpacedBefore,unpacedAfter:result.unpacedAfter});
   progress({message:'Run complete',runs});
  }
  return {schema:'tiliplex.mcl-sustain.v5',diagnosticVersion:5,...initialized.metadata,runs,scope:'Existing fixed-base controls bracket the unchanged v4 MCL verifier across delivery modes. Ten counterbalanced runs at 40 checks/s. Paired mode offers two independent lab proofs together every 50ms; no joint proof or implemented ORDER/EXEC transition. Main-thread arrival and result timing included in message-mode latency. No busy-spin, keepalive computations or dummy proofs during paced measurement. Elapsed time is not CPU/battery measurement.'};
 }finally{signal?.removeEventListener('abort',abort);worker.terminate();}
}
