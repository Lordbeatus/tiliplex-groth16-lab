import {statistics} from './load.mjs';

export const SUSTAIN_MODES=Object.freeze([
 {id:'fixed-control',kind:'timer',wireFormat:'json',batchSize:1,engine:'fixed'},
 {id:'timer-json',kind:'timer',wireFormat:'json',batchSize:1},
 {id:'message-json',kind:'message',wireFormat:'json',batchSize:1},
 {id:'message-binary',kind:'message',wireFormat:'binary',batchSize:1},
 {id:'paired-binary',kind:'message',wireFormat:'binary',batchSize:2},
 {id:'paired-binary',kind:'message',wireFormat:'binary',batchSize:2},
 {id:'message-binary',kind:'message',wireFormat:'binary',batchSize:1},
 {id:'message-json',kind:'message',wireFormat:'json',batchSize:1},
 {id:'timer-json',kind:'timer',wireFormat:'json',batchSize:1},
 {id:'fixed-control',kind:'timer',wireFormat:'json',batchSize:1,engine:'fixed'},
]);

// Producer timing is independent of verification completion. Only release jobs
// whose declared arrival has occurred. No waiting for future jobs to coalesce.
export function createMessageLoad({packets,batchSize=1,durationSeconds=30,post,now=()=>performance.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),progress=()=>{}}) {
 if(![1,2].includes(batchSize)||!Number.isFinite(durationSeconds)||durationSeconds<=0||!Number.isInteger(durationSeconds*40)||!packets.length)throw Error('Invalid message load configuration');
 const total=durationSeconds*40,interval=batchSize*25,endMs=durationSeconds*1000;
 const service=[],roundTrip=[],workerQueue=[],releaseLateness=[];let offered=0,completed=0,started=null,latestResult=0,deadlineMisses=0,latency50msMisses=0,lastProgress=0,producerWorkMs=0,timerRequests=0;
 const scheduled=id=>Math.floor(id/batchSize)*interval;
 return {
  receive(r){
   if(started===null||r.id!==completed||r.id>=offered||!Number.isFinite(r.serviceMs)||r.serviceMs<0||!Number.isFinite(r.queueMs)||r.queueMs<0)throw Error('Invalid result sequence or timing');
   const elapsed=now()-started,latency=elapsed-scheduled(r.id);
   service.push(r.serviceMs);workerQueue.push(r.queueMs);roundTrip.push(latency);completed++;latestResult=elapsed;
   if(latency>interval)deadlineMisses++;if(latency>50)latency50msMisses++;
   if(elapsed-lastProgress>=500){lastProgress=elapsed;progress({completed,offered,meanMs:service.reduce((a,b)=>a+b,0)/service.length});}
  },
  async offer(){
   if(started!==null)throw Error('Producer already started');started=now();
   while(offered<total){
    const due=scheduled(offered),remaining=due-(now()-started);
    if(remaining>0){timerRequests++;await sleep(remaining);continue;}
    const jobs=[],transfer=[],t=now();
    for(let k=0;k<batchSize;k++){
     const id=offered++,fixture=packets[id%packets.length];
     // Templates are never transferred. Copy the tiny binary packet once and
     // transfer ownership to the worker; there is no receiver-side clone.
     const packet=typeof fixture==='string'?fixture:fixture.slice().buffer;
     if(typeof packet!=='string')transfer.push(packet);
     jobs.push({id,packet});releaseLateness.push(t-started-scheduled(id));
    }
    post({type:'jobs',jobs},transfer);producerWorkMs+=now()-t;
   }
   while(now()-started<endMs){timerRequests++;await sleep(endMs-(now()-started));}
  },
  result(){
   const complete=completed===total,within=complete&&latestResult<=endMs;
   return {status:within?'completed':'incomplete',reason:within?null:complete?'Last result arrived after the arrival window':'Missing verification results',config:{targetRate:40,durationSeconds,publicInputCount:2,batchSize,arrivalIntervalMs:interval,wireFormat:typeof packets[0]==='string'?'json':'binary',proofWorkload:'lab'},
    metrics:{...statistics(service),completed,offered,deadlineMisses,latency50msMisses,verificationElapsedMs:service.reduce((a,b)=>a+b,0),arrivalWindowSeconds:durationSeconds,lastResultAtMs:latestResult,achievedRate:completed/Math.max(durationSeconds,latestResult/1000)},
    samplesMs:service,latency:{arrivalToResult:statistics(roundTrip),samplesMs:roundTrip,workerQueue:statistics(workerQueue),producerReleaseLateness:statistics(releaseLateness),deadlineMs:interval,commonLatencyThresholdMs:50},
    scheduling:{timerLocation:'producer/main thread',timerRequests,producerCopyAndPostElapsedMs:producerWorkMs,dispatch:'postMessage',binaryOwnershipTransfer:typeof packets[0]!=='string',scope:batchSize===2?'Two independent lab proofs become available together every 50 ms; models paired delivery, not an implemented ORDER/EXEC circuit or joint proof':'One lab proof becomes available every 25 ms'},
    qualification:{cpuBudgetQualified:false,iphoneQualified:false,fullValidatorQualified:false,scope:'Latency includes simulated arrival, sender scheduling/copy, worker queue, verification and result delivery; no network or proof production. Elapsed service time is not CPU time.'}};
  }
 };
}
