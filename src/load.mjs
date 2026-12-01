export function validateConfig(c) {
  if (![20, 40].includes(c.targetRate) || ![30, 120, 300].includes(c.durationSeconds) || ![1, 2, 16, 32, 64, 128].includes(c.publicInputCount)) throw Error('Unsupported workload configuration');
  if(c.backend!==undefined&&!['baseline','prepared','prepared-single','three-term','three-term-single','three-term-fixed'].includes(c.backend))throw Error('Unknown verifier mode');
  const result={targetRate:c.targetRate,durationSeconds:c.durationSeconds,publicInputCount:c.publicInputCount};
  if(c.backend!==undefined)result.backend=c.backend;
  for(const [key,values] of [['wireFormat',['json','binary']],['scheduler',['polling','event-driven']],['telemetry',['diagnostic','event-driven']]]){
    if(c[key]!==undefined){if(!values.includes(c[key]))throw Error('Unsupported '+key);result[key]=c[key];}
  }
  if(c.wireFormat==='binary'&&(c.backend===undefined||c.backend==='baseline'))throw Error('Binary transport requires a prepared verifier');
  if(c.proofWorkload!==undefined){
    if(c.proofWorkload!=='lab')throw Error('Joint ORDER/EXEC requires an activated transition circuit; hash-only lab fixtures cannot enable it');
    result.proofWorkload='lab';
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
export async function runLoad({ config, verify, packets, now = () => performance.now(), sleep = ms => new Promise(r => setTimeout(r,ms)), cancelled = () => false, progress = () => {} }) {
  const c = validateConfig(config);
  if (!packets.length) throw Error('No proof fixtures');
  const started = now(), endMs = c.durationSeconds*1000, total = c.targetRate*c.durationSeconds;
  const times = []; let completed=0, maxBacklog=0, deadlineMisses=0, sum=0, lastEmit=0;
  let timerWaits=0;const eventDriven=c.scheduler==='event-driven';
  const wait=async ms=>{timerWaits++;await sleep(ms);};
  let reason=null;
  const metrics = () => {
    const elapsedMs = Math.max(0, now()-started);
    return { ...statistics(times), completed, offered:offeredAt(elapsedMs,c.targetRate,c.durationSeconds), elapsedSeconds:elapsedMs/1000,
      achievedRate:elapsedMs ? completed*1000/elapsedMs : 0, backlog:Math.max(0,offeredAt(elapsedMs,c.targetRate,c.durationSeconds)-completed),
      maxBacklog, deadlineMisses, verificationElapsedMs:sum };
  };
  while (completed < total) {
    if (cancelled()) { reason='cancelled'; break; }
    const elapsed=now()-started;
    if (elapsed >= endMs) { reason='arrival window ended with unprocessed proofs'; break; }
    const offered=offeredAt(elapsed,c.targetRate,c.durationSeconds);
    maxBacklog=Math.max(maxBacklog,offered-completed);
    if (offered === completed) {
      const remaining=Math.max(0,completed*1000/c.targetRate-elapsed);
      await wait(eventDriven?remaining:Math.min(20,remaining));continue;
    }
    const t=now(); const valid=await verify(packets[completed % packets.length]); const dt=now()-t;
    if (!valid) { reason='cryptographic verification rejected a valid fixture'; break; }
    // Count uncompleted jobs at the end of service, including the in-flight job.
    maxBacklog=Math.max(maxBacklog,offeredAt(now()-started,c.targetRate,c.durationSeconds)-completed);
    times.push(dt); sum+=dt; completed++;
    if (now()-started > completed*1000/c.targetRate) deadlineMisses++;
    maxBacklog=Math.max(maxBacklog,offeredAt(now()-started,c.targetRate,c.durationSeconds)-completed);
    if (now()-started-lastEmit>=500) { progress(metrics()); lastEmit=now()-started; }
    if (now()-started > endMs) { reason='verification completed after the arrival window'; break; }
    // Permit messages/visibility aborts even when overloaded.
    // With no ready work, the next loop arms exactly the next arrival. Yield
    // explicitly only when there is backlog; never spin on overdue timers.
    if(!eventDriven||offeredAt(now()-started,c.targetRate,c.durationSeconds)>completed)await wait(0);
  }
  if (!reason && completed === total) {
    while (now()-started<endMs && !cancelled()) await wait(eventDriven?endMs-(now()-started):Math.min(20,endMs-(now()-started)));
    if (cancelled()) reason='cancelled';
  }
  const m=metrics(), interrupted=Boolean(reason);
  return { status:interrupted?'incomplete':'completed', aborted:reason==='cancelled', reason, config:c, metrics:m,
    samplesMs:times,
    scheduling:{mode:c.scheduler??'polling',timerWaits,arrivalClock:'absolute scheduled arrivals; unchanged per-proof deadlines',scope:'Harness timer requests, not device-wide wakeups or CPU time'},
    qualification:{
      scope:'Finite-fixture Groth16 verifier workload only; no network, consensus or producer qualification',
      arrivalWindowCompleted:!interrupted && completed===total,
      everyPerProofDeadlineMet:!interrupted && deadlineMisses===0,
      elapsedServiceProxyWithin250msPerSecond:!interrupted && sum/c.durationSeconds<=250,
      cpuBudgetQualified:false, iphoneQualified:false, fullValidatorQualified:false,
      note:'Elapsed time is not CPU time. Device identity, sustained behavior, workload and trace must be reviewed.'
    } };
}
