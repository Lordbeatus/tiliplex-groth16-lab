// DOM and Worker doubles test UI result classification. This is NOT a browser run.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import vm from 'node:vm';
const code=(await readFile(new URL('../web/app.mjs',import.meta.url),'utf8')).replaceAll('import.meta.url',JSON.stringify('https://unit.test/web/app.mjs'));
function page({fetchFile=async()=>({status:200,ok:true,redirected:false,headers:{get:()=> 'text/javascript'}})}={}){
  const items=new Map(),timers=new Map(),blobs=new Map();let next=0,worker,intervalCalls=0;
  class Element{
    constructor(){this.value='';this.disabled=false;this.dataset={};this.style={};this.handlers={};}
    addEventListener(type,fn){this.handlers[type]=fn;}
    setAttribute(key,value){this[key]=value;}
    querySelectorAll(){return [get('start'),get('duration'),get('public-inputs'),get('target-rate'),get('backend')];}
    append(){}remove(){}click(){this.handlers.click?.();}
  }
  const get=id=>{if(!items.has(id))items.set(id,new Element());return items.get(id);};
  class Worker{
    constructor(){worker=this;this.handlers={};}
    addEventListener(type,fn){this.handlers[type]=fn;}
    postMessage(message){this.sent=message;}
    terminate(){this.terminated=true;}
    send(data){this.handlers.message({data});}
  }
  const document={getElementById:get,querySelector:()=>get('progressbar'),visibilityState:'visible',body:new Element(),createElement:()=>new Element(),addEventListener(type,fn){this[type]=fn;}};
  get('target-rate').value='40';get('duration').value='30';get('public-inputs').value='64';get('backend').value='prepared';
  const context={document,Worker,WebAssembly,BigInt,Blob,Date,structuredClone,AbortController,fetch:fetchFile,crypto:{subtle:{}},performance:{now:()=>0},navigator:{userAgent:'UNIT TEST DOUBLE',platform:'test',hardwareConcurrency:1},innerWidth:400,innerHeight:800,devicePixelRatio:1,
    URL:class extends URL{static createObjectURL(blob){const id=String(++next);blobs.set(id,blob);return id;}static revokeObjectURL(id){blobs.delete(id);}},
    setInterval:()=>++intervalCalls,clearInterval:()=>{},setTimeout:(fn,ms)=>{const id=++next;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),addEventListener:()=>{}};
  vm.runInNewContext(code,context);
  return {get,document,timers,intervalCount:()=>intervalCalls,start(){get('run-form').handlers.submit({preventDefault(){}});},send(data){worker.send(data);},async workerError(message=''){worker.handlers.error({message});await new Promise(setImmediate);},
    async exported(){get('export').click();return JSON.parse(await [...blobs.values()].at(-1).text());}};
}
test('UI never labels an incomplete overloaded worker result complete',async()=>{
  const p=page();p.start();p.send({type:'result',result:{status:'incomplete',reason:'backlog'}});
  assert.equal(p.get('state').textContent,'Incomplete');assert.equal(p.get('start').disabled,false);
  assert.equal((await p.exported()).completion.completed,false);
});
test('worker errors diagnose a missing imported file instead of blaming HTTPS',async()=>{
  const p=page({fetchFile:async url=>({status:url.pathname.endsWith('/differential.mjs')?404:200,ok:!url.pathname.endsWith('/differential.mjs'),redirected:false,headers:{get:()=>url.pathname.endsWith('.json')?'application/json':'text/javascript'}})});
  p.start();await p.workerError();
  const r=await p.exported();assert.equal(r.completion.completed,false);
  assert.equal(r.workerResult.startupDiagnosis.checks.find(c=>c.path.includes('differential')).status,404);
  assert.match(p.get('status').textContent,/differential.mjs/);
});
test('HTML challenge response is not mistaken for a JavaScript module',async()=>{
  const p=page({fetchFile:async()=>({status:200,ok:true,redirected:true,headers:{get:()=> 'text/html'}})});
  p.start();await p.workerError();
  const r=await p.exported();assert.ok(r.workerResult.startupDiagnosis.checks.every(c=>!c.ok));
  assert.match(p.get('status').textContent,/text\/html/);
});
test('worker readiness removes its startup timeout',()=>{
  const p=page();p.start();assert.ok([...p.timers.values()].some(t=>t.ms===15000));
  p.send({type:'ready'});assert.equal([...p.timers.values()].some(t=>t.ms===15000),false);
});
test('blocked crypto artifacts expose an error and an exportable diagnosis',async()=>{
  const p=page();p.start();p.send({type:'error',message:'Missing prepared artifacts',result:{status:'blocked'}});
  assert.equal(p.get('state').textContent,'Error');assert.equal(p.get('export').disabled,false);
  const r=await p.exported();assert.equal(r.completion.completed,false);assert.equal(r.workerResult.status,'blocked');
});
test('completed worker status is accepted only for a visible uninterrupted run',async()=>{
  const p=page();p.start();p.send({type:'result',result:{status:'completed'}});
  const complete=await p.exported();assert.equal(complete.completion.completed,true);assert.equal(complete.config.backend,'prepared');
  const hidden=page();hidden.start();hidden.document.visibilityState='hidden';hidden.document.visibilitychange();
  hidden.send({type:'result',result:{status:'completed'}});
  const r=await hidden.exported();assert.equal(r.completion.completed,false);assert.equal(r.completion.invalidatedByVisibility,true);
});
test('abort timeout releases the UI even if the worker never responds',async()=>{
  const p=page();p.start();p.get('stop').click();
  [...p.timers.values()].find(t=>t.ms===5000).fn();
  assert.equal(p.get('start').disabled,false);assert.equal((await p.exported()).completion.completed,false);
});
test('three-term selection and preparation metadata survive result export',async()=>{
  const p=page();p.get('backend').value='three-term';p.start();
  p.send({type:'result',result:{status:'completed',preparation:{pairingTerms:3,fourPairEquation:false}}});
  const r=await p.exported();assert.equal(r.config.backend,'three-term');
  assert.equal(r.workerResult.preparation.pairingTerms,3);assert.equal(r.workerResult.preparation.fourPairEquation,false);
});
test('fixed-base mode, table memory, and public scalar width survive result export',async()=>{
  const p=page();p.get('backend').value='three-term-fixed';p.get('public-inputs').value='2';p.start();
  p.send({type:'result',result:{status:'completed',preparation:{pairingTerms:3,publicInputMethod:'fixed-base-positional-window-v1',fixedBaseTableBytes:138240,fixedBaseScalarBits:128,msmResultCaching:false}}});
  const r=await p.exported();assert.equal(r.config.backend,'three-term-fixed');assert.equal(r.config.publicInputCount,2);
  assert.equal(r.workerResult.preparation.fixedBaseTableBytes,138240);assert.equal(r.workerResult.preparation.msmResultCaching,false);
});
test('event-driven telemetry removes periodic heartbeat and exports the actual workload flags',async()=>{
  const p=page();p.get('backend').value='three-term-fixed';p.get('public-inputs').value='2';
  p.get('wire-format').value='binary';p.get('scheduler').value='event-driven';p.get('telemetry').value='event-driven';p.start();
  assert.equal(p.intervalCount(),0);
  p.send({type:'result',result:{status:'completed',protocolCapabilities:{jointOrderExec:false}}});
  const r=await p.exported();assert.equal(r.config.wireFormat,'binary');assert.equal(r.config.scheduler,'event-driven');
  assert.equal(r.uiTelemetry.heartbeatIntervalMs,null);assert.equal(r.uiTelemetry.heartbeatLagMs.count,0);
  assert.equal(r.workerResult.protocolCapabilities.jointOrderExec,false);assert.equal(r.config.proofWorkload,'lab');
});
