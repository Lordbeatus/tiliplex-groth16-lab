// Model checks for orchestration, not actual ORDER/EXEC circuits or proofs.
// The injected test verifier is explicitly a stub and supplies no crypto claim.
import test from 'node:test';import assert from 'node:assert/strict';
import {encodePipelineHeader,decodePipelineHeader,pipelinePublicSignals,createPipelineReceiver,createPipelinePlanner} from '../src/pipeline.mjs';
import {createHash} from 'node:crypto';
const r=n=>n.toString(16).padStart(64,'0');
function header(){return {network:r(1),configuration:r(2),circuit:r(3),custodyRoot:r(4),order:{parent:r(5),from:10n,to:12n,creditPosition:3n,creditRoot:r(6),orderRoot:r(7),bodyRoot:r(8),statement:Uint8Array.of(1,2)},exec:{finalized:r(9),from:5n,to:8n,inputRoot:r(10),outputRoot:r(11),orderedRoot:r(12),statement:Uint8Array.of(3,4)},counts:{orderTransactions:2,execTransactions:3,custodyBytes:100}};}
const activation=()=>({enabled:true,protocolCircuit:true,relation:'tiliplex.ORDER+older-EXEC.v1',network:r(1),configuration:r(2),circuit:r(3),creditCap:20n,maxReplayRecords:2,maxCustodyBytes:1000});
const initial=()=>({parent:r(5),orderedPosition:10n,executionCursor:5n,executionRoot:r(10),creditPosition:3n,creditRoot:r(6)});
function receiver(overrides={}){let calls=0;const instance=createPipelineReceiver({activation:activation(),state:initial(),verifyJoint:async(_header,proof)=>{calls++;return proof[0]===1;},authenticateExecution:async()=>true,authenticateCustody:async()=>true,authenticateCheckpoint:async()=>true,orderVoteGates:async()=>true,...overrides});return {...instance,calls:()=>calls};}
const envelope=h=>({header:encodePipelineHeader(h),proof:Uint8Array.of(1)});
test('joint header round trips complete substatements and the unique null EXEC',()=>{
  const h=header();assert.deepEqual(decodePipelineHeader(encodePipelineHeader(h)),h);
  h.exec=null;h.counts.execTransactions=0;assert.deepEqual(decodePipelineHeader(encodePipelineHeader(h)),h);
  const b=encodePipelineHeader(h);assert.throws(()=>decodePipelineHeader(new Uint8Array(b.length+1)));
  const extra=new Uint8Array(b.length+1);extra.set(b);assert.throws(()=>decodePipelineHeader(extra),/Trailing/);
});
test('joint public signals bind the domain, exact byte length and complete composite header',async()=>{
  const h=header(),bytes=encodePipelineHeader(h),length=Buffer.alloc(4);length.writeUInt32BE(bytes.length);
  const digest=createHash('sha256').update('TILIPLEX-PUBLIC-v18').update(length).update(bytes).digest('hex');
  const expected=[BigInt('0x'+digest.slice(0,32)).toString(),BigInt('0x'+digest.slice(32)).toString()];
  assert.deepEqual(await pipelinePublicSignals(bytes),expected);
  h.exec.statement[0]^=1;assert.notDeepEqual(await pipelinePublicSignals(encodePipelineHeader(h)),expected);
  assert.notEqual(createHash('sha256').update(bytes).digest('hex'),digest);
});
test('joint header rejects malformed flags, overflows, unbounded or hidden fields',()=>{
  const b=encodePipelineHeader(header());
  for(const offset of [0,4,5,6,7]){const x=new Uint8Array(b);x[offset]=255;assert.throws(()=>decodePipelineHeader(x));}
  for(let n=0;n<b.length;n++)assert.throws(()=>decodePipelineHeader(b.subarray(0,n)));
  for(const mutate of [h=>h.extra=1,h=>h.order.extra=1,h=>h.order.to=1n<<64n,h=>h.counts.orderTransactions++,h=>h.order.statement=new Uint8Array(8193),h=>h.network='A'.repeat(64)]){
    const h=header();mutate(h);assert.throws(()=>encodePipelineHeader(h));
  }
});
test('newly proposed execution cannot be smuggled into an older EXEC window',()=>{
  const h=header();h.exec.to=12n;h.counts.execTransactions=7;assert.throws(()=>encodePipelineHeader(h),/older window/);
});
test('shared execution positions require equal roots while different positions retain independent roots',()=>{
  const h=header();h.order.creditPosition=8n;h.order.creditRoot=r(99);assert.throws(()=>encodePipelineHeader(h),/identical logical position/);
  h.order.creditRoot=h.exec.outputRoot;assert.deepEqual(decodePipelineHeader(encodePipelineHeader(h)),h);
});
test('missing or lab-scoped activation is refused by the joint receiver',()=>{
  for(const a of [{...activation(),protocolCircuit:false},{...activation(),enabled:false},{...activation(),relation:'tiliplex.lab.header-sha256-64.v2'}])assert.throws(()=>receiver({activation:a}),/not activated/);
  assert.throws(()=>receiver({authenticateExecution:null}),/mandatory/);
});
test('one joint call advances old local EXEC without increasing global credit or finalizing ORDER',async()=>{
  const x=receiver(),result=await x.receive(envelope(header()));
  assert.equal(x.calls(),1);assert.equal(result.proofChecks,1);assert.equal(result.executionAdvanced,true);assert.equal(result.voteEligible,true);
  assert.equal(result.state.executionCursor,8n);assert.equal(result.state.executionRoot,r(11));
  assert.equal(result.state.creditPosition,3n);assert.equal(result.state.creditRoot,r(6));assert.equal(result.state.orderedPosition,10n);
  // Roots at distinct execution positions are deliberately different.
  assert.notEqual(result.state.creditRoot,result.state.executionRoot);
});
test('wrong context, parent, credit and certificate failures cannot advance execution',async()=>{
  for(const mutate of [h=>h.network=r(99),h=>h.circuit=r(99),h=>h.order.parent=r(99),h=>h.order.creditRoot=r(99),h=>{h.order.to=40n;h.counts.orderTransactions=30;}]){
    const x=receiver(),h=header();mutate(h);await assert.rejects(x.receive(envelope(h)));assert.deepEqual(x.snapshot(),initial());
  }
  for(const key of ['authenticateExecution','authenticateCustody','authenticateCheckpoint','verifyJoint']){
    const x=receiver({[key]:async()=>false});await assert.rejects(x.receive(envelope(header())));assert.deepEqual(x.snapshot(),initial());
  }
});
test('missing execution links and wrong input roots are rejected',async()=>{
  for(const mutate of [h=>{h.exec.from=6n;h.counts.execTransactions=2;},h=>h.exec.inputRoot=r(99)]){
    const x=receiver(),h=header();mutate(h);await assert.rejects(x.receive(envelope(h)),/contiguous/);assert.deepEqual(x.snapshot(),initial());
  }
});
test('old exact execution may be rechecked without rolling state backward',async()=>{
  const x=receiver();await x.receive(envelope(header()));
  const h=header();h.order.bodyRoot=r(50);
  const result=await x.receive(envelope(h));assert.equal(result.executionAdvanced,false);assert.equal(result.state.executionCursor,8n);assert.equal(x.calls(),2);
  h.exec.outputRoot=r(99);await assert.rejects(x.receive(envelope(h)),/unrecorded replay/);
});
test('bounded replay record eviction rejects old unrecorded execution',async()=>{
  const x=receiver();let input=r(10);
  for(let i=5;i<8;i++){
    const h=header();h.exec.from=BigInt(i);h.exec.to=BigInt(i+1);h.exec.inputRoot=input;input=r(20+i);h.exec.outputRoot=input;h.counts.execTransactions=1;await x.receive(envelope(h));
  }
  const h=header();h.exec.to=6n;h.exec.outputRoot=r(25);h.counts.execTransactions=1;
  await assert.rejects(x.receive(envelope(h)),/unrecorded replay/);
});
test('valid EXEC is retained when a subsequent local ORDER vote gate is closed',async()=>{
  const x=receiver({orderVoteGates:async()=>false});const result=await x.receive(envelope(header()));
  assert.equal(result.executionAdvanced,true);assert.equal(result.voteEligible,false);assert.equal(x.snapshot().executionCursor,8n);
});
test('joint receiver snapshots mutable caller bytes before async verification',async()=>{
  let resolve;const blocked=new Promise(r=>resolve=r);const h=header(),e=envelope(h);
  const x=receiver({authenticateCheckpoint:async()=>{await blocked;return true;},verifyJoint:async(bytes,proof)=>decodePipelineHeader(bytes).network===r(1)&&proof[0]===1});
  const pending=x.receive(e);e.header.fill(0);e.proof[0]=0;
  await assert.rejects(x.receive(envelope(h)),/sequential/);resolve();assert.equal((await pending).executionAdvanced,true);
});
test('null EXEC advances no execution state',async()=>{
  const h=header();h.exec=null;h.counts.execTransactions=0;
  const x=receiver();assert.equal((await x.receive(envelope(h))).executionAdvanced,false);assert.deepEqual(x.snapshot(),initial());
});
test('producer join deadline is not reset by repeated offers and fixes the standalone route',()=>{
  const p=createPipelinePlanner({joinWaitMs:10,execFlushMs:30});p.offerOrder('slot',0);p.offerOrder('slot',9);
  assert.deepEqual(p.select('slot',9),{kind:'WAIT',wakeAt:10});
  assert.deepEqual(p.select('slot',10,{standaloneOrderReady:true,creditAvailable:true}),{kind:'ORDER',orderId:'slot'});
  p.offerFinalizedExecution('old',11);assert.equal(p.select('slot',12,{jointReady:true}).kind,'ORDER');
  p.publish('slot',r(1));p.publish('slot',r(1));assert.throws(()=>p.publish('slot',r(2)),/different custody/);
});
test('execution flush remains due without orders or credit and cannot be reset',()=>{
  const p=createPipelinePlanner({joinWaitMs:10,execFlushMs:30});assert.equal(p.nextDeadline(),Infinity);
  p.offerFinalizedExecution('old',0);p.offerFinalizedExecution('old',29);assert.equal(p.dueExecution(29),null);
  assert.deepEqual(p.dueExecution(30),{kind:'EXEC',execId:'old'});p.offerOrder('blocked',30);
  assert.deepEqual(p.select('blocked',30,{jointReady:true,creditAvailable:false}),{kind:'EXEC',execId:'old'});
});
test('joint route consumes one envelope and is selected before custody publication',()=>{
  const p=createPipelinePlanner({joinWaitMs:10,execFlushMs:30});p.offerOrder('slot',0);p.offerFinalizedExecution('old',0);
  assert.throws(()=>p.publish('slot',r(1)),/Route/);
  assert.deepEqual(p.select('slot',1,{jointReady:true}),{kind:'JOINT',orderId:'slot',execId:'old'});
  assert.equal(p.publish('slot',r(1)).kind,'JOINT');
});
test('a late joint witness cannot extend the configured join deadline',()=>{
  const p=createPipelinePlanner({joinWaitMs:10,execFlushMs:30});p.offerOrder('slot',0);p.offerFinalizedExecution('old',0);
  assert.equal(p.select('slot',11,{jointReady:true,standaloneOrderReady:true,creditAvailable:true}).kind,'ORDER');
  assert.equal(p.nextDeadline(),30);assert.deepEqual(p.dueExecution(30),{kind:'EXEC',execId:'old'});assert.equal(p.nextDeadline(),Infinity);
});
test('planner bounds pending work and rejects clock rollback',()=>{
  const p=createPipelinePlanner({joinWaitMs:10,execFlushMs:30,maxPending:1});p.offerOrder('one',0);
  assert.throws(()=>p.offerOrder('two',1),/full/);assert.throws(()=>p.offerFinalizedExecution('e',-1),/clock/);
});
