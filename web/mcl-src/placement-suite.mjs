const complete=(r,n)=>Boolean(r&&r.status==='completed'&&r.metrics.completed===n&&r.samplesMs?.length===n&&r.latency?.samplesMs?.length===n);
const fastScreen=r=>complete(r,1200)&&r.metrics.deadlineMisses===0&&Number.isFinite(r.metrics.meanMs)&&r.metrics.meanMs<=6;
export function selectConfirmation(runs) {
 const before=runs.find(r=>r.mode==='worker-before'),page=runs.find(r=>r.mode==='page-screen'),after=runs.find(r=>r.mode==='worker-after');
 const choices=[];
 if(fastScreen(page))choices.push({location:'page',screenMeanMs:page.metrics.meanMs});
 if(fastScreen(before)&&fastScreen(after))choices.push({location:'worker',screenMeanMs:(before.metrics.meanMs+after.metrics.meanMs)/2});
 choices.sort((a,b)=>a.screenMeanMs-b.screenMeanMs);return choices[0]??null;
}
export function assessPlacement(runs,{phoneConfirmed=false,selected=null}={}) {
 const sustained=runs.find(r=>r.mode==='confirmation'),windows=sustained?.windows30s;
 const screeningComplete=['worker-before','page-screen','worker-after','existing-fixed-reference'].every(mode=>complete(runs.find(r=>r.mode===mode),1200));
 const confirmationComplete=complete(sustained,4800)&&Boolean(selected)&&sustained.location===selected.location;
 const allWindows=windows?.length===4&&windows.every((w,i)=>w.startSecond===30*i&&w.completed===1200&&Number.isFinite(w.meanMs)&&w.meanMs<=6);
 const meanAtMostSix=Boolean(sustained&&Number.isFinite(sustained.metrics.meanMs)&&sustained.metrics.meanMs<=6);
 const everyDeadlineMet=Boolean(sustained&&sustained.metrics.deadlineMisses===0);
 return {targetMeanMs:6,phoneConfirmed,screeningComplete,confirmationComplete,selectedLocation:selected?.location??null,
  allFourThirtySecondMeansAtMostSix:Boolean(allWindows),meanAtMostSix,everyDeadlineMet,
  passed:Boolean(phoneConfirmed&&screeningComplete&&confirmationComplete&&allWindows&&meanAtMostSix&&everyDeadlineMet),
  scope:'Only the independent 120-second confirmation at 40 checks/s can pass. The 30-second screens select a location; they cannot qualify the phone. Verification elapsed time, not CPU time, energy or transaction throughput.'};
}
export async function runPlacementSuite({worker,page,progress=()=>{},signal,phoneConfirmed=false}) {
 let pending=null,failed=null,selected=null;const runs=[],metadata={};
 const endpoints={worker,page};
 const request=(location,message,type)=>new Promise((resolve,reject)=>{
  if(failed)return reject(failed);if(pending)return reject(Error('Overlapping verifier requests'));
  pending={location,type,resolve,reject};try{endpoints[location].postMessage(message);}catch(error){fail(error);}
 });
 const fail=error=>{if(failed)return;failed=error;pending?.reject(error);pending=null;worker.terminate();page.terminate();};
 const abort=()=>fail(Error('Stopped: page hidden or test cancelled. This run does not qualify.'));
 for(const [location,endpoint] of Object.entries(endpoints)){
  endpoint.onerror=e=>fail(Error(e.message??String(e)));
  endpoint.onmessage=({data:d})=>{
   if(failed)return;if(d.type==='error')return fail(Error(d.message));
   if(d.type==='status'||d.type==='progress'){progress({...d,location});return;}
   if(location!==pending?.location||d.type!==pending?.type)return fail(Error('Unexpected verifier result'));
   const p=pending;pending=null;p.resolve(d);
  };
 }
 if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 const report=()=>({schema:'tiliplex.placement.v7',diagnosticVersion:7,metadata,runs,selected,
  goal:assessPlacement(runs,{phoneConfirmed,selected}),
  protocol:'Worker candidate 30 s → page candidate 30 s → worker candidate 30 s. If a complete screen meets 6 ms without missed deadlines, independently confirm the faster eligible location for 120 s. Finish with the old fixed-base worker reference for 30 s.',
  scope:'Identical v6 WASM, fixed tables, binary packets, all proof checks and 40/s absolute arrivals in both locations. No spin load, audio keepalive, proof caching or cross-proof batching. UI blocking is reported separately. Repeated real lab fixtures do not qualify production ORDER/EXEC.'});
 async function run(location,mode,engine='candidate',durationSeconds=30){
  progress({message:({ 'worker-before':'Worker · before: 30 seconds','page-screen':'Page main thread: 30 seconds','worker-after':'Worker · after: 30 seconds',confirmation:'Sustained confirmation on '+location+': 120 seconds','existing-fixed-reference':'Old fixed-base reference: 30 seconds'})[mode]});
  const {run}=await request(location,{type:'run',mode,engine,durationSeconds},'finished');runs.push({...run,location});progress({message:'Run completed',runs});
  if(run.status!=='completed')throw Error('Incomplete '+mode+': '+run.reason);
 }
 try{
  for(const location of ['worker','page'])metadata[location]=(await request(location,{type:'initialize'},'initialized')).metadata;
  for(const key of ['fixtureSha256','actualBundleSha256','kernelSha256'])if(metadata.worker[key]!==metadata.page[key])throw Error('Page and worker differ: '+key);
  await run('worker','worker-before');await run('page','page-screen');await run('worker','worker-after');
  selected=selectConfirmation(runs);
  if(selected)await run(selected.location,'confirmation','candidate',120);
  else progress({message:'Neither location reached 6 ms in screening. Skipping the long confirmation; checking the old reference.'});
  await run('worker','existing-fixed-reference','control');return report();
 }catch(error){const partial=report();partial.goal.passed=false;partial.error=String(error.message??error);error.partialReport=partial;throw error;}
 finally{signal?.removeEventListener('abort',abort);worker.terminate();page.terminate();}
}
