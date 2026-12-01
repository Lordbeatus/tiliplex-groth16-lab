import {CANDIDATES} from './variants.mjs';
const complete=(r,n)=>Boolean(r?.status==='completed'&&r.metrics?.completed===n&&r.samplesMs?.length===n&&r.latency?.samplesMs?.length===n&&Number.isFinite(r.metrics.meanMs)&&r.metrics.meanMs>=0&&r.config?.targetRate===40&&r.config?.durationSeconds===n/40&&r.config?.wireFormat==='binary'&&r.config?.publicInputCount===2);
export function selectCandidate(runs){
 const controls=runs.filter(r=>r.variant==='v8-control'&&complete(r,1200));if(controls.length!==2)return null;
 const referenceMeanMs=controls.reduce((s,r)=>s+r.metrics.meanMs,0)/2;
 if(referenceMeanMs<=0||100*Math.abs(controls[0].metrics.meanMs-controls[1].metrics.meanMs)/referenceMeanMs>5)return null;
 const ranked=runs.filter(r=>r.mode==='screen'&&CANDIDATES.includes(r.variant)&&complete(r,1200)).sort((a,b)=>a.metrics.meanMs-b.metrics.meanMs);
 const best=ranked[0];if(!best||!(best.metrics.meanMs<=6||best.metrics.meanMs<referenceMeanMs*.98))return null;
 return {variant:best.variant,screenMeanMs:best.metrics.meanMs,referenceMeanMs};
}
export function assess(runs,{phoneConfirmed=false,phoneDetected=false,selected=null}={}){
 const controls=runs.filter(r=>r.variant==='v8-control'),means=controls.filter(r=>complete(r,1200)).map(r=>r.metrics.meanMs);
 const controlMeanMs=means.length?means.reduce((a,b)=>a+b,0)/means.length:null;
 const controlDriftPercent=means.length>=2&&controlMeanMs>0?100*(Math.max(...means)-Math.min(...means))/controlMeanMs:null;
 const confirmation=runs.find(r=>r.mode==='confirmation');
 const confirmationComplete=complete(confirmation,4800)&&Boolean(selected)&&confirmation.variant===selected.variant;
 const screeningComplete=CANDIDATES.every(v=>complete(runs.find(r=>r.mode==='screen'&&r.variant===v),1200));
 const controlsComplete=['control-before','control-after-screens',...(selected?['control-after-confirmation']:[])].every(mode=>complete(runs.find(r=>r.mode===mode&&r.variant==='v8-control'),1200));
 const meanAtMostSix=confirmation?Number.isFinite(confirmation.metrics.meanMs)&&confirmation.metrics.meanMs<=6:null;
 const allFourThirtySecondMeansAtMostSix=confirmation?confirmation.windows30s?.length===4&&confirmation.windows30s.every((w,i)=>w.startSecond===i*30&&w.completed===1200&&Number.isFinite(w.meanMs)&&w.meanMs<=6):null;
 const everyDeadlineMet=confirmation?confirmation.metrics.deadlineMisses===0:null;
 const stableControls=controlsComplete&&controlDriftPercent!==null&&controlDriftPercent<=5;
 const passed=Boolean(phoneConfirmed&&phoneDetected&&screeningComplete&&confirmationComplete&&controlsComplete&&stableControls&&meanAtMostSix&&allFourThirtySecondMeansAtMostSix&&everyDeadlineMet);
 return {targetMeanMs:6,phoneConfirmed,phoneDetected,screeningComplete,confirmationComplete,meanAtMostSix,allFourThirtySecondMeansAtMostSix,everyDeadlineMet,controlsComplete,controlMeanMs,controlDriftPercent,maximumControlDriftPercent:5,stableControls,passed,
  confirmationStatus:confirmation?(confirmationComplete?'completed':'incomplete'):'not tested',
  scope:'Sustained elapsed verification time at 40 proofs/s on this phone. Full 4,800-proof confirmation, all four 30-second windows ≤6 ms, zero 25 ms deadline misses, and controls within 5%. No CPU-time, power, producer, network or production ORDER/EXEC qualification.'};
}

export async function runSuite({makeWorker,release,progress=()=>{},signal,phoneConfirmed=false,phoneDetected=false,order=CANDIDATES}){
 if(order.length!==CANDIDATES.length||new Set(order).size!==order.length||order.some(x=>!CANDIDATES.includes(x)))throw Error('Invalid screen order');
 const runs=[],sessions=[];let selected=null,endpoint=null,pending=null,failed=null;
 const fail=error=>{if(!failed)failed=error;pending?.reject(failed);pending=null;endpoint?.terminate();};
 const abort=()=>fail(Error('Stopped because the page was hidden or the test was cancelled.'));
 if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 const request=(message,type)=>new Promise((resolve,reject)=>{if(failed)return reject(failed);if(pending)return reject(Error('Overlapping requests'));pending={resolve,reject,type};endpoint.postMessage(message);});
 const report=()=>({schema:'tiliplex.pairing.v9',diagnosticVersion:9,release,screenOrder:[...order],sessions,runs,selected,goal:assess(runs,{phoneConfirmed,phoneDetected,selected}),protocol:'Exact v8 combined-wasm control 30s; four cumulative v9 candidates 30s each; v8 control 30s. With controls within 5%, confirm the fastest candidate if >2% faster or at most 6ms in a fresh worker for 120s, then v8 control 30s. Same 40 proofs/s, binary transport and full validation throughout.'});
 async function run(variant,mode,durationSeconds=30){
  if(failed)throw failed;endpoint=makeWorker();
  endpoint.onerror=e=>fail(Error(e.message??String(e)));
  endpoint.onmessage=({data:d})=>{if(failed)return;if(d.type==='error')return fail(Error(d.message));if(['status','progress'].includes(d.type)){progress({...d,variant,mode});return;}if(d.type!==pending?.type)return fail(Error('Unexpected worker response'));const p=pending;pending=null;p.resolve(d);};
  try{
   progress({variant,mode,message:'Preparing '+variant+'…'});
   const {metadata}=await request({type:'initialize',variant,release},'initialized');
   if(metadata.variant!==variant||metadata.fixtureSha256!==release.fixtureSha256||metadata.controlSha256!==release.controlSha256||metadata.buildId!==release.buildId)throw Error('Build/control/fixture changed between runs');sessions.push(metadata);
   progress({variant,mode,message:'Running '+variant+' for '+durationSeconds+' seconds…'});
   const {run}=await request({type:'run',mode,durationSeconds},'finished');
   if(run.variant!==variant||run.mode!==mode)throw Error('Worker returned the wrong run');
   runs.push(run);progress({runs,variant,mode,message:'Run completed'});
   if(run.status!=='completed')throw Error('Incomplete '+variant+': '+run.reason);
  }finally{endpoint.terminate();endpoint=null;}
 }
 try{
  await run('v8-control','control-before');for(const variant of order)await run(variant,'screen');await run('v8-control','control-after-screens');selected=selectCandidate(runs);
  if(selected){await run(selected.variant,'confirmation',120);await run('v8-control','control-after-confirmation');}
  return report();
 }catch(error){const partial=report();partial.error=String(error.message??error);partial.goal.passed=false;error.partialReport=partial;throw error;}
 finally{signal?.removeEventListener('abort',abort);endpoint?.terminate();}
}
