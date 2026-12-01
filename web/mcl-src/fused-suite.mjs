export function assessSixMs(runs,{phoneConfirmed=false}={}) {
 const candidate=runs.find(r=>r.mode==='fused-fixed-candidate');
 const complete=runs.length===3&&runs.every(r=>r.status==='completed'&&r.metrics.completed===(r.mode==='fused-fixed-candidate'?4800:1200));
 const allWindows=candidate?.windows30s?.length===4&&candidate.windows30s.every(w=>w.completed===1200&&w.meanMs<=6);
 return {targetMeanMs:6,phoneConfirmed,complete,allFourThirtySecondMeansAtMostSix:Boolean(allWindows),
   meanAtMostSix:Boolean(candidate&&candidate.metrics.meanMs<=6),everyDeadlineMet:Boolean(candidate&&candidate.metrics.deadlineMisses===0),
   passed:Boolean(phoneConfirmed&&complete&&allWindows&&candidate.metrics.meanMs<=6&&candidate.metrics.deadlineMisses===0),
   scope:'This 120-second, 40-check/s phone run only. Verification elapsed time, not CPU time or transaction-throughput qualification.'};
}
export async function runFusedSuite({worker,progress=()=>{},signal,phoneConfirmed=false}){
 let pending=null,failed=null;const runs=[];
 const expect=type=>new Promise((resolve,reject)=>{if(failed)return reject(failed);if(pending)throw Error('Overlapping worker requests');pending={type,resolve,reject};});
 const fail=error=>{failed=error;pending?.reject(error);pending=null;worker.terminate();};
 const abort=()=>fail(Error('Stopped: page hidden or test cancelled. This run does not qualify.'));
 if(signal?.aborted){abort();throw failed;}signal?.addEventListener('abort',abort,{once:true});
 worker.onerror=e=>fail(Error(e.message??String(e)));
 worker.onmessage=({data:d})=>{if(d.type==='error')return fail(Error(d.message));if(d.type==='status'||d.type==='progress'){progress(d);return;}if(d.type!==pending?.type)return fail(Error('Unexpected worker result'));const w=pending;pending=null;w.resolve(d);};
 try {
  const ready=expect('initialized');worker.postMessage({type:'initialize'});const {metadata}=await ready;
  for(let index=0;index<3;index++){
   progress({message:['Old fixed-base control: 30 seconds','New fixed-base candidate: 120 seconds','Old fixed-base control: 30 seconds'][index]});
   const next=expect('finished');worker.postMessage({type:'run',index});const {run}=await next;runs.push(run);progress({message:'Run completed',runs});
  }
  return {schema:'tiliplex.fused-fixed.v6',diagnosticVersion:6,...metadata,runs,goal:assessSixMs(runs,{phoneConfirmed}),
   scope:'Both engines use binary packets and fixed verification-key tables. Three loops are fused within each proof. Every proof includes decoding, SHA-256 header binding, canonical-point/on-curve/subgroup checks, MSM and pairing. No dummy work, busy-spin, cross-proof batching or omitted slow samples. Repeated real lab fixtures do not establish production ORDER/EXEC throughput.'};
 }finally{signal?.removeEventListener('abort',abort);worker.terminate();}
}
