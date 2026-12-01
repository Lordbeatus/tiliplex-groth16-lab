import {statistics} from './load.mjs';
import {createDiagnosticProbe} from './mcl-diagnostics.mjs';

// Diagnostic only: all 64 jobs are immediately available. No artificial CPU
// spin, proof-result caching, skipped verification, or altered paced workload.
// Time here must never be substituted for the 40/s run's measured service time.
export async function runUnpacedProbe(verifier, packets, m, count=64) {
  if(!Number.isInteger(count)||count<1||!packets.length)throw Error('Invalid probe shape');
  const probe=createDiagnosticProbe(verifier,m),samplesMs=[],started=performance.now();
  for(let i=0;i<count;i++) {
    const t=performance.now();
    if(!await probe.verify(packets[i%packets.length]))throw Error('Unpaced proof rejected');
    samplesMs.push(performance.now()-t);
  }
  return {kind:'unpaced-diagnostic',count,elapsedMs:performance.now()-started,
    metrics:statistics(samplesMs),firstEight:statistics(samplesMs.slice(0,8)),
    lastHalf:statistics(samplesMs.slice(Math.floor(count/2))),samplesMs,
    diagnostics:probe.result(),hardwareConcurrency:globalThis.navigator?.hardwareConcurrency??null,
    scope:'Same full verifier, back-to-back requests with asynchronous header hashing; not 40/s capacity or CPU/battery qualification'};
}
