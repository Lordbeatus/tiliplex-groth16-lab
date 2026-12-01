export function validateConfig(c) {
  if (![20, 40].includes(c.targetRate) || ![10, 30, 120, 300].includes(c.durationSeconds) || ![1, 2, 16, 32, 64, 128].includes(c.publicInputCount)) throw Error('Unsupported workload configuration');
  if(c.backend!==undefined&&!['baseline','prepared','prepared-single','three-term','three-term-single','three-term-fixed'].includes(c.backend))throw Error('Unknown verifier mode');
  const result={targetRate:c.targetRate,durationSeconds:c.durationSeconds,publicInputCount:c.publicInputCount};
  if(c.backend!==undefined)result.backend=c.backend;
  for(const [key,values] of [['wireFormat',['json','binary']],['scheduler',['polling','event-driven']],['telemetry',['diagnostic','event-driven']]]){
    if(c[key]!==undefined){if(!values.includes(c[key]))throw Error('Unsupported '+key);result[key]=c[key];}
  }
  if(c.wireFormat==='binary'&&(c.backend===undefined||c.backend==='baseline'))throw Error('Binary transport requires a prepared verifier');
  if(c.proofWorkload!==undefined){
    if(!['lab','native-joint','native-separate'].includes(c.proofWorkload))throw Error('Joint ORDER/EXEC requires an activated transition circuit; hash-only lab fixtures cannot enable it');
    if(c.proofWorkload!=='lab'&&(c.publicInputCount!==2||c.targetRate!==(c.proofWorkload==='native-joint'?20:40)))throw Error('Native comparisons require 20 batches/s: joint 20 checks/s or separate 40 checks/s');
    result.proofWorkload=c.proofWorkload;
  }
  return result;
}
export function offeredAt(elapsedMs, rate, durationSeconds) {
  // Jobs arrive at 0, 1/r, ..., duration-1/r. Independent of timer delivery.
  return Math.min(rate * durationSeconds, Math.max(0, Math.floor(elapsedMs * rate / 1000) + 1));
}
export function statistics(values) {
  if (!values.length) return { meanMs: null, p50Ms: null, p95Ms: null, p99Ms: null, maxMs: null };
  const s = [...values].sort((a,b) => a-b), at = p => s[Math.ceil(p*s.length)-1];
  return { meanMs: values.reduce((a,b)=>a+b,0)/values.length, p50Ms: at(.5), p95Ms: at(.95), p99Ms: at(.99), maxMs:s.at(-1) };
}
export async function runLoad({ config, verify, packets, now = () => performance.now(), sleep = ms => new Promise(r => setTimeout(r,ms)), cancelled = () => false, progress = () => {}, onVerified = () => {} }) {
  const c = validateConfig(config);
  if (!packets.length) throw Error('No proof fixtures');
  const started = now(), endMs = c.durationSeconds*1000, total = c.targetRate*c.durationSeconds;
  const times = []; let completed=0, maxBacklog=0, deadlineMisses=0, sum=0, lastEmit=0;
  const native=c.proofWorkload?.startsWith('native-')??false,jobsPerBatch=c.proofWorkload==='native-separate'?2:1,batchRate=c.targetRate/jobsPerBatch,batchTimes=[];
  let batchDeadlineMisses=0;
  const arrivals=elapsed=>Math.min(total,Math.max(0,(Math.floor(elapsed*batchRate/1000)+1)*jobsPerBatch));
  let timerWaits=0;const eventDriven=c.scheduler==='event-driven';
  const wait=async ms=>{timerWaits++;await sleep(ms);};
  let reason=null;
  const metrics = () => {
    const elapsedMs = Math.max(0, now()-started);
    const batches=native?{completedBatches:Math.floor(completed/jobsPerBatch),achievedBatchRate:elapsedMs?Math.floor(completed/jobsPerBatch)*1000/elapsedMs:0,batchDeadlineMisses,...Object.fromEntries(Object.entries(statistics(batchTimes)).map(([k,v])=>['batch'+k[0].toUpperCase()+k.slice(1),v]))}:{};
    return { ...statistics(times), completed, offered:arrivals(elapsedMs), elapsedSeconds:elapsedMs/1000,
      achievedRate:elapsedMs ? completed*1000/elapsedMs : 0, backlog:Math.max(0,arrivals(elapsedMs)-completed),
      maxBacklog, deadlineMisses, verificationElapsedMs:sum,...batches };
  };
  while (completed < total) {
    if (cancelled()) { reason='cancelled'; break; }
    const elapsed=now()-started;
    if (elapsed >= endMs) { reason='arrival window ended with unprocessed proofs'; break; }
    const offered=arrivals(elapsed);
    maxBacklog=Math.max(maxBacklog,offered-completed);
    if (offered === completed) {
      const remaining=Math.max(0,Math.floor(completed/jobsPerBatch)*1000/batchRate-elapsed);
      await wait(eventDriven?remaining:Math.min(20,remaining));continue;
    }
    const t=now(); const valid=await verify(packets[completed % packets.length]); const dt=now()-t;
    if (!valid) { reason='cryptographic verification rejected a valid fixture'; break; }
    // Count uncompleted jobs at the end of service, including the in-flight job.
    maxBacklog=Math.max(maxBacklog,arrivals(now()-started)-completed);
    times.push(dt); sum+=dt; completed++;
    const finished=now(),arrival=started+Math.floor((completed-1)/jobsPerBatch)*1000/batchRate;
    onVerified({id:completed-1,serviceMs:dt,latencyMs:finished-arrival,startTimeMs:t,finishTimeMs:t+dt,scheduledArrivalTimeMs:arrival});
    const batchIndex=Math.floor((completed-1)/jobsPerBatch),late=finished-started>(batchIndex+1)*1000/batchRate;
    if(late)deadlineMisses++;
    if(native&&completed%jobsPerBatch===0){batchTimes.push(now()-started-batchIndex*1000/batchRate);if(late)batchDeadlineMisses++;}
    maxBacklog=Math.max(maxBacklog,arrivals(now()-started)-completed);
    if (now()-started-lastEmit>=500) { progress(metrics()); lastEmit=now()-started; }
    if (now()-started > endMs) { reason='verification completed after the arrival window'; break; }
    // Permit messages/visibility aborts even when overloaded.
    // With no ready work, the next loop arms exactly the next arrival. Yield
    // explicitly only when there is backlog; never spin on overdue timers.
    if(!eventDriven||arrivals(now()-started)>completed)await wait(0);
  }
  if (!reason && completed === total) {
    while (now()-started<endMs && !cancelled()) await wait(eventDriven?endMs-(now()-started):Math.min(20,endMs-(now()-started)));
    if (cancelled()) reason='cancelled';
  }
  const m=metrics(), interrupted=Boolean(reason);
  return { status:interrupted?'incomplete':'completed', aborted:reason==='cancelled', reason, config:c, metrics:m,
    samplesMs:times,timing:{startedAtMonotonicMs:started,finishedAtMonotonicMs:now()},
    ...(native?{batchSamplesMs:batchTimes}:{}),
    scheduling:{mode:c.scheduler??'polling',timerWaits,jobsPerBatch,batchRate:native?batchRate:null,arrivalClock:native?'20 application batches/s; simultaneous separate proof pair or one joint proof; 50 ms batch deadline':'absolute scheduled arrivals; unchanged per-proof deadlines',scope:'Harness timer requests, not device-wide wakeups or CPU time'},
    qualification:{
      scope:'Finite-fixture Groth16 verifier workload only; no network, consensus or producer qualification',
      arrivalWindowCompleted:!interrupted && completed===total,
      everyPerProofDeadlineMet:!interrupted && deadlineMisses===0,
      elapsedServiceProxyWithin250msPerSecond:!interrupted && sum/c.durationSeconds<=250,
      cpuBudgetQualified:false, iphoneQualified:false, fullValidatorQualified:false,
      note:'Elapsed time is not CPU time. Device identity, sustained behavior, workload and trace must be reviewed.'
    } };
}
