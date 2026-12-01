// Simulated clock/verifier tests qualify scheduling logic ONLY, never crypto speed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runLoad, offeredAt, statistics, validateConfig} from '../src/load.mjs';

const config={targetRate:40,durationSeconds:30,publicInputCount:64};
function harness(cost, extras={}) {
  let clock=0, calls=0;
  const args={config,packets:['scheduler-test-only'],now:()=>clock,
    sleep:async ms=>{clock+=ms;},
    verify:async()=>{clock+=typeof cost==='function'?cost(calls):cost;calls++;return true;},
    ...extras};
  return {run:()=>runLoad(args),advance:ms=>{clock+=ms;},calls:()=>calls};
}
test('arrival count follows elapsed time, independent of worker progress',()=>{
  assert.equal(offeredAt(-1,40,30),0);
  assert.equal(offeredAt(0,40,30),1);
  assert.equal(offeredAt(24.99,40,30),1);
  assert.equal(offeredAt(25,40,30),2);
  assert.equal(offeredAt(999,40,30),40);
  assert.equal(offeredAt(1000,40,30),41);
  assert.equal(offeredAt(99999,40,30),1200);
});
test('supported config is narrow and canonical',()=>{
  assert.deepEqual(validateConfig(config),config);
  for(const c of [{...config,targetRate:41},{...config,durationSeconds:0},{...config,publicInputCount:0},{...config,targetRate:'40'}]) assert.throws(()=>validateConfig(c));
});
test('statistics use all completed samples and nearest-rank percentiles',()=>{
  assert.deepEqual(statistics([1,2,3,4,100]),{meanMs:22,p50Ms:3,p95Ms:100,p99Ms:100,maxMs:100});
  assert.equal(statistics([]).meanMs,null);
});
test('fast workload retains requested rate without turning idle time into capacity',async()=>{
  const r=await harness(5).run();
  assert.equal(r.status,'completed');assert.equal(r.metrics.completed,1200);
  assert.equal(r.metrics.elapsedSeconds,30);assert.equal(r.metrics.achievedRate,40);
  assert.equal(r.metrics.meanMs,5);assert.equal(r.metrics.deadlineMisses,0);
  assert.equal(r.qualification.arrivalWindowCompleted,true);
  assert.equal(r.qualification.cpuBudgetQualified,false);
  assert.equal(r.qualification.iphoneQualified,false);
});
test('overload accumulates backlog rather than reducing the offered rate',async()=>{
  const r=await harness(50).run();
  assert.equal(r.status,'incomplete');assert.equal(r.metrics.completed,600);
  assert.equal(r.metrics.offered,1200);assert.equal(r.metrics.backlog,600);
  assert.equal(r.metrics.achievedRate,20);
  assert.equal(r.qualification.arrivalWindowCompleted,false);
});
test('a slow final proof cannot turn an overrun into a complete result',async()=>{
  const r=await harness(i=>i===1199?100:1).run();
  assert.equal(r.metrics.completed,1200);
  assert.equal(r.status,'incomplete');assert.equal(r.qualification.arrivalWindowCompleted,false);
  assert.equal(r.qualification.everyPerProofDeadlineMet,false);
});
test('temporary slowdown can recover but missed deadlines remain recorded',async()=>{
  const r=await harness(i=>i===10?100:1).run();
  assert.equal(r.status,'completed');assert.ok(r.metrics.deadlineMisses>0);
  assert.equal(r.qualification.everyPerProofDeadlineMet,false);
});
test('explicit cancellation produces no qualified completion',async()=>{
  const h=harness(5);h.run=()=>runLoad({config,packets:['x'],now:()=>0,sleep:async()=>{},verify:async()=>true,cancelled:()=>true});
  const r=await h.run();assert.equal(r.aborted,true);assert.equal(r.metrics.completed,0);
  assert.equal(r.qualification.arrivalWindowCompleted,false);
});
test('fixture rejection stops the load and is not counted as completed work',async()=>{
  const r=await harness(0,{verify:async()=>false}).run();
  assert.equal(r.status,'incomplete');assert.equal(r.metrics.completed,0);
  assert.match(r.reason,/rejected/);
});
test('a timer suspension is visible as backlog',async()=>{
  let clock=0;
  const r=await runLoad({config,packets:['x'],now:()=>clock,
    sleep:async ms=>{clock+=ms?1000:0;},verify:async()=>{clock+=1;return true;}});
  assert.ok(r.metrics.maxBacklog>=39);assert.ok(r.metrics.deadlineMisses>0);
});
test('event-driven arrival scheduling retains deadlines and reduces timer requests',async()=>{
  const old=await harness(5).run(),events=await harness(5,{config:{...config,scheduler:'event-driven'}}).run();
  for(const key of ['meanMs','completed','offered','elapsedSeconds','deadlineMisses','maxBacklog'])assert.equal(events.metrics[key],old.metrics[key]);
  assert.ok(events.scheduling.timerWaits<old.scheduling.timerWaits);
  assert.equal(events.scheduling.timerWaits,1200);
});
test('20/s is a workload choice and cannot activate joint proofs from lab fixtures',async()=>{
  const r=await harness(5,{config:{...config,targetRate:20,scheduler:'event-driven'}}).run();
  assert.equal(r.metrics.completed,600);assert.equal(r.metrics.achievedRate,20);
  assert.throws(()=>validateConfig({...config,proofWorkload:'joint'}),/transition circuit/);
  assert.throws(()=>validateConfig({...config,wireFormat:'binary',backend:'baseline'}));
  assert.throws(()=>validateConfig({...config,scheduler:'spin'}));
});
test('event-driven scheduling still reports overload and deadline misses',async()=>{
  const r=await harness(50,{config:{...config,scheduler:'event-driven'}}).run();
  assert.equal(r.status,'incomplete');assert.equal(r.metrics.completed,600);assert.ok(r.metrics.deadlineMisses>0);
});
