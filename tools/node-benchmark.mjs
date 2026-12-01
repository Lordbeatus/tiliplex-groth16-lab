import {readFile,writeFile,mkdir}from'node:fs/promises';import os from'node:os';import{fileURLToPath}from'node:url';
import{runLoad}from'../src/load.mjs';import{runCorrectness}from'../src/correctness.mjs';
import{createHash}from'node:crypto';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
try{
  const{createVerifier}=await import('../src/crypto.mjs');
  const count=Number(process.env.LAB_INPUTS??64),rate=Number(process.env.LAB_RATE??40),duration=Number(process.env.LAB_DURATION??30);
  const backend=process.env.LAB_BACKEND??'prepared';
  const manifest=JSON.parse(await readFile('fixtures/manifest.json','utf8'));
  const entry=count===2?manifest.digest:manifest.sets.find(s=>s.count===count);
  if(!entry||(count===2?!/^digest-two-v2-[0-9a-f]{16}\.json$/.test(entry.file):entry.file!==`inputs-${count}.json`))throw Error('Missing requested fixture set');
  const bytes=await readFile('fixtures/'+entry.file);
  if(bytes.byteLength!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Fixture integrity error');
  const f=JSON.parse(bytes),verifier=await createVerifier(f.vk,count,backend);
  const correctness=await runCorrectness(verifier,f.packets);
  const cpuBefore=process.cpuUsage(),report=await runLoad({config:{publicInputCount:count,targetRate:rate,durationSeconds:duration,backend},verify:x=>verifier.verify(x),packets:f.packets});
  report.backend=verifier.backend;
  report.preparation=verifier.preparation??null;report.fixtureSha256=entry.sha256;report.circuitId=f.circuitId??'tiliplex.lab.squares.v1';
  report.cpuUsageMicroseconds=process.cpuUsage(cpuBefore);report.correctness=correctness;
  report.host={node:process.version,platform:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length};
  report.scope='Local Node verifier measurement only. Does not qualify Safari, iPhone, producer or full validator.';
  await mkdir('results',{recursive:true});await writeFile('results/node-run.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:report.status,metrics:report.metrics,cpu:report.cpuUsageMicroseconds,scope:report.scope},null,2));process.exit(0);
}catch(e){console.error('BENCHMARK BLOCKED OR FAILED: '+e.message);process.exit(2);}
