import {CANDIDATES,BUILD_ID} from './variants.mjs';
export function complete(r,seconds){
 const n=40*seconds,a=r?.samplesMs;
 return Boolean(r?.status==='completed'&&r.metrics?.completed===n&&a?.length===n&&r.latency?.samplesMs?.length===n&&a.every(x=>Number.isFinite(x)&&x>=0)&&r.latency.samplesMs.every(x=>Number.isFinite(x)&&x>=0)&&Number.isFinite(r.metrics.meanMs)&&Math.abs(a.reduce((s,x)=>s+x,0)/n-r.metrics.meanMs)<1e-6&&r.config?.targetRate===40&&r.config?.durationSeconds===seconds&&r.config?.wireFormat==='binary'&&r.config?.publicInputCount===2);
}
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
export function drift(means){const m=mean(means);return means.length>=2&&m>0?100*(Math.max(...means)-Math.min(...means))/m:null;}
export function summarizePairs(runs){return CANDIDATES.map(candidate=>{
 const blocks=runs.filter(r=>r.phase==='screen'&&r.candidate===candidate).sort((a,b)=>a.blockIndex-b.blockIndex);
 const c=blocks.filter(r=>r.variant==='v8-control'),v=blocks.filter(r=>r.variant===candidate);
 const order=blocks.map(r=>r.variant==='v8-control'?'A':'B').join('');
 const completed=blocks.length===4&&['ABBA','BAAB'].includes(order)&&blocks.every((r,i)=>r.blockIndex===i&&complete(r,10))&&c.length===2&&v.length===2;
 if(!completed)return {candidate,completed:false,blocksCompleted:blocks.length};
 const controlMeanMs=mean(c.map(r=>r.metrics.meanMs)),candidateMeanMs=mean(v.map(r=>r.metrics.meanMs)),controlDriftPercent=drift(c.map(r=>r.metrics.meanMs));
 return {candidate,completed:true,order,controlMeanMs,candidateMeanMs,ratio:candidateMeanMs/controlMeanMs,improvementPercent:100*(1-candidateMeanMs/controlMeanMs),controlDriftPercent,stable:controlDriftPercent!==null&&controlDriftPercent<=5,candidateMeansMs:v.map(r=>r.metrics.meanMs),controlMeansMs:c.map(r=>r.metrics.meanMs),candidateDeadlineMisses:v.reduce((s,r)=>s+r.metrics.deadlineMisses,0),scope:'Two 10s candidate and two 10s control blocks in the recorded order; same workers reused within this pair. Ratios are descriptive comparisons, not measured CPU-frequency corrections.'};
 });}
export function selectCandidate(runs){
 const pairs=summarizePairs(runs),controls=runs.filter(r=>r.phase==='screen'&&r.variant==='v8-control');
 if(!pairs.every(p=>p.completed)||controls.length!==2*CANDIDATES.length||drift(controls.map(r=>r.metrics.meanMs))>5)return null;
 const eligible=pairs.filter(p=>p.stable&&(p.ratio<.98||p.candidateMeanMs<=6));
 eligible.sort((a,b)=>{const ag=a.candidateMeanMs<=6,bg=b.candidateMeanMs<=6;return ag!==bg?(ag?-1:1):ag?a.candidateMeanMs-b.candidateMeanMs:a.ratio-b.ratio;});
 const p=eligible[0];return p?{variant:p.candidate,screenMeanMs:p.candidateMeanMs,referenceMeanMs:p.controlMeanMs,pairedRatio:p.ratio}:null;
}
export function assess(runs,{phoneConfirmed=false,phoneDetected=false,selected=null}={}){
 const pairs=summarizePairs(runs),screeningComplete=pairs.every(p=>p.completed),controls=runs.filter(r=>r.variant==='v8-control');
 const means=controls.filter(r=>complete(r,r.phase==='screen'?10:30)).map(r=>r.metrics.meanMs),controlMeanMs=means.length?mean(means):null,controlDriftPercent=drift(means);
 const controlsComplete=screeningComplete&&(!selected||['control-before-confirmation','control-after-confirmation'].every(mode=>{const a=runs.filter(r=>r.mode===mode&&r.variant==='v8-control');return a.length===1&&complete(a[0],30);}));
 const confirmations=runs.filter(r=>r.mode==='confirmation'),confirmation=confirmations[0];
 const confirmationComplete=confirmations.length===1&&complete(confirmation,120)&&CANDIDATES.includes(selected?.variant)&&confirmation.variant===selected.variant;
 const meanAtMostSix=confirmation?Number.isFinite(confirmation.metrics?.meanMs)&&confirmation.metrics.meanMs<=6:null;
 const allFourThirtySecondMeansAtMostSix=confirmation?confirmation.windows30s?.length===4&&confirmation.windows30s.every((w,i)=>{const a=confirmation.samplesMs?.slice(i*1200,(i+1)*1200)??[],m=mean(a);return a.length===1200&&w.startSecond===i*30&&w.completed===1200&&Number.isFinite(w.meanMs)&&Math.abs(w.meanMs-m)<1e-6&&m<=6;}):null;
 const everyDeadlineMet=confirmation?confirmation.metrics?.deadlineMisses===0&&Boolean(confirmation.latency?.samplesMs?.every(x=>Number.isFinite(x)&&x>=0&&x<=25)):null,stableControls=controlsComplete&&controlDriftPercent!==null&&controlDriftPercent<=5;
 return {targetMeanMs:6,phoneConfirmed,phoneDetected,screeningComplete,confirmationComplete,controlsComplete,controlMeanMs,controlDriftPercent,maximumControlDriftPercent:5,stableControls,meanAtMostSix,allFourThirtySecondMeansAtMostSix,everyDeadlineMet,confirmationStatus:confirmation?(confirmationComplete?'completed':'incomplete'):'not tested',passed:Boolean(phoneConfirmed&&phoneDetected&&screeningComplete&&confirmationComplete&&controlsComplete&&stableControls&&meanAtMostSix&&allFourThirtySecondMeansAtMostSix&&everyDeadlineMet),scope:'4,800-proof uninterrupted phone confirmation at 40/s, overall and each 30s mean at most 6ms, zero 25ms deadlines missed, v8 control means within 5%. Screens do not qualify. Elapsed verification time only; no CPU, power, producer or full-validator qualification.'};
}
export async function runSuite({makeWorker,release,progress=()=>{},signal,phoneConfirmed=false,phoneDetected=false,order=CANDIDATES,firstControl=true}={}){
 if(release.version!==10||release.buildId!==BUILD_ID)throw Error('Wrong v10 release');
 if(order.length!==CANDIDATES.length||new Set(order).size!==order.length||order.some(v=>!CANDIDATES.includes(v)))throw Error('Invalid candidate order');
 const runs=[],sessions=[],timeline=[],live=new Set(),started=performance.now();let selected=null,failure=null;
 const mark=(type,data={})=>timeline.push({type,elapsedMs:performance.now()-started,...data});
 function close(h){if(!h||h.closed)return;h.closed=true;h.worker.terminate();live.delete(h);}
 function fail(error){if(!failure)failure=error;for(const h of [...live]){h.pending?.reject(failure);h.pending=null;close(h);}}
 const abort=()=>fail(Error('Stopped because the page was hidden or the test was cancelled.'));
 if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 function request(h,message,type){return new Promise((resolve,reject)=>{if(failure)return reject(failure);if(h.closed||h.pending)return reject(Error('Invalid worker request state'));h.pending={resolve,reject,type};h.worker.postMessage(message);});}
 async function open(variant){
  if(failure)throw failure;const h={worker:makeWorker(),pending:null,closed:false,variant,id:sessions.length};live.add(h);
  h.worker.onerror=e=>{if(!h.closed)fail(Error(e.message??String(e)));};
  h.worker.onmessage=({data:d})=>{if(h.closed||failure)return;if(d.type==='error')return fail(Error(d.message));if(['status','progress'].includes(d.type)){progress({...d,variant});return;}if(d.type!==h.pending?.type)return fail(Error('Unexpected worker response'));const p=h.pending;h.pending=null;p.resolve(d);};
  mark('prepare-start',{variant,sessionId:h.id});progress({message:'Preparing '+variant+'…',variant});
  try{const {metadata}=await request(h,{type:'initialize',variant,release},'initialized');
   if(metadata.variant!==variant||metadata.buildId!==release.buildId||metadata.fixtureSha256!==release.fixtureSha256||metadata.controlSha256!==release.controlSha256)throw Error('Build/control/fixture changed between runs');
   sessions.push({sessionId:h.id,...metadata});mark('prepare-end',{variant,sessionId:h.id});return h;
  }catch(e){close(h);throw e;}
 }
 async function block(h,{mode,durationSeconds,phase,candidate=null,pairIndex=null,blockIndex=null}){
  const extra={phase,candidate,pairIndex,blockIndex,sessionId:h.id};mark('run-start',{variant:h.variant,mode,...extra});
  progress({message:'Running '+h.variant+' for '+durationSeconds+' seconds…',variant:h.variant,mode});
  const {run}=await request(h,{type:'run',mode,durationSeconds},'finished');
  if(run.variant!==h.variant||run.mode!==mode)throw Error('Worker returned the wrong run');
  runs.push({...run,...extra});mark('run-end',{variant:h.variant,mode,...extra});progress({runs,variant:h.variant,mode,message:'Block completed'});
  if(!complete(run,durationSeconds))throw Error('Incomplete '+h.variant+': '+(run.reason??'result shape mismatch'));
 }
 const report=()=>({schema:'tiliplex.pairing.v10',diagnosticVersion:10,release,screenOrder:[...order],firstControl,sessions,runs,pairs:summarizePairs(runs),timeline,selected,goal:assess(runs,{phoneConfirmed,phoneDetected,selected}),protocol:'Seven candidate/control pairs, randomized candidate order. Each pair uses two freshly initialized workers and four 10s blocks in ABBA or BAAB order, alternating between pairs. A=v8, B=candidate. Each worker is reused for its two blocks. Idle workers receive no verification requests. A promising candidate with stable screens gets a new 120s worker, bracketed by fresh 30s v8 controls. Same 40 proofs/s, binary packets and full validation; all samples retained.'});
 try{
  for(const [pairIndex,candidate] of order.entries()){
   const aFirst=(pairIndex%2===0)===firstControl,sequence=aFirst?['v8-control',candidate,candidate,'v8-control']:[candidate,'v8-control','v8-control',candidate],handles={};
   try{for(const v of [...new Set(sequence)])handles[v]=await open(v);
    for(const [blockIndex,v]of sequence.entries())await block(handles[v],{mode:'screen-'+pairIndex+'-'+blockIndex,durationSeconds:10,phase:'screen',candidate,pairIndex,blockIndex});
   }finally{for(const h of Object.values(handles))close(h);}
  }
  selected=selectCandidate(runs);
  if(selected){
   for(const [v,mode,durationSeconds] of [['v8-control','control-before-confirmation',30],[selected.variant,'confirmation',120],['v8-control','control-after-confirmation',30]]){
    const h=await open(v);try{await block(h,{mode,durationSeconds,phase:mode==='confirmation'?'confirmation':'confirmation-control'});}finally{close(h);}
   }
  }
  return report();
 }catch(error){fail(error);const partial=report();partial.error=String(error.message??error);partial.goal.passed=false;error.partialReport=partial;throw error;}
 finally{signal?.removeEventListener('abort',abort);for(const h of [...live])close(h);}
}
