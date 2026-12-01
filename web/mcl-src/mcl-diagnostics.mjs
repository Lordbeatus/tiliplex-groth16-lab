// Sparse instrumentation shared by the host and browser diagnostic workload.
// Capacity and stack snapshots cannot measure device temperature or GC pauses.
export function memorySnapshot(m){
 return {wasmCapacityBytes:m.getMemory().buffer.byteLength,wasmStackPointer:typeof m.mod?.stackSave==='function'?m.mod.stackSave():null,jsHeapUsedBytes:performance.memory?.usedJSHeapSize??null};
}
export function createDiagnosticProbe(verifier,m){
 const started=performance.now(),samples=[];let index=0;
 const startMemory=memorySnapshot(m);
 return {async verify(packet){
  const proofIndex=index++;
  // 19 is coprime to the 16-fixture cycle: all fixture positions get sampled.
  if(proofIndex%19!==0)return verifier.verify(packet);
  const memoryBefore=memorySnapshot(m),atMs=performance.now()-started,t=performance.now();
  const result=await verifier.profile(packet);
  samples.push({proofIndex,atMs,elapsedMs:performance.now()-t,stages:result.stages,memoryBefore,memoryAfter:memorySnapshot(m)});
  return result.accepted;
 },result(){return {sampleEvery:19,scope:'Instrumented subset of measured proof calls; stage timing includes clock overhead. WASM memory is capacity, not live allocation. JS heap may be unavailable. No direct GC, thermal or CPU measurement.',startMemory,endMemory:memorySnapshot(m),samples};}};
}
