import {runSuite} from './suite.mjs';import {BUILD_ID,CANDIDATES,VARIANTS} from './variants.mjs';
const $=id=>document.getElementById(id),root=new URL('../../',import.meta.url);
const phoneDetected=/iPhone|Android.*Mobile/i.test(navigator.userAgent);
let active=false,controller,report;
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
async function verifyRelease(signal){
  const response=await fetch(new URL('web/research-v9/release.json',root),{cache:'no-store',signal});
  if(!response.ok)throw Error('Version 9 release file is missing. Run the v9 installer.');
  const release=await response.json();if(release.version!==9||release.buildId!==BUILD_ID)throw Error('V9 files do not match. Reinstall the complete package and reload this page.');
  const files=Object.entries({...release.referenceFiles,...release.files});
  for(let start=0;start<files.length;start+=8)await Promise.all(files.slice(start,start+8).map(async([path,expected])=>{
    const r=await fetch(new URL(path,root),{cache:'no-store',signal});
    if(!r.ok||await sha(await r.arrayBuffer())!==expected)throw Error('Installation mismatch: '+path+'. Reinstall v9 and reload.');
  }));
  return release;
}
function shuffled(){const a=[...CANDIDATES];for(let i=a.length-1;i>0;i--){const n=new Uint32Array(1);crypto.getRandomValues(n);const j=n[0]%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function render(runs){
  $('rows').replaceChildren();
  for(const r of runs){
    const tr=document.createElement('tr');
    const label=r.variant==='v8-control'?({'control-before':'V8 control · before','control-after-screens':'V8 control · after screens','control-after-confirmation':'V8 control · final'})[r.mode]:VARIANTS[r.variant].label+(r.mode==='confirmation'?' · 120 seconds':' · 30 seconds');
    for(const v of [label,(r.metrics.meanMs?.toFixed(3)??'—')+' ms',(r.metrics.p95Ms?.toFixed(3)??'—')+' ms',r.metrics.deadlineMisses]){const td=document.createElement('td');td.textContent=v;tr.append(td);}
    $('rows').append(tr);
  }
}
const environment=()=>({userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,secureContext:isSecureContext,crossOriginIsolated});
function finish(r){return {...r,environment:environment(),deviceScope:phoneDetected?'phone':'desktop',lowPowerMode:phoneDetected?'off-user-reported':'not-reported',finishedAt:new Date().toISOString()};}
function verdict(){
  const g=report.goal;
  if(!phoneDetected)return 'Desktop comparison only. These results cannot qualify the phone target.';
  if(g.passed)return 'Passed the sustained 6 ms phone timing target in this run.';
  if(!g.stableControls)return 'V8 controls drifted by more than 5%, or were incomplete. This run cannot qualify.';
  if(!report.selected)return 'No candidate earned a long confirmation. The 6 ms target remains unmet.';
  return 'The sustained 6 ms target remains unmet. Export the result for the next iteration.';
}
if(!phoneDetected){$('setting-text').textContent='Desktop comparison only. I will keep this page visible.';$('start').textContent='Run desktop comparison';}
$('start').onclick=async()=>{
  if(active)return;
  if(!$('settings').checked){$('status').textContent=phoneDetected?'Confirm Low Power Mode is off first.':'Confirm the desktop comparison setting first.';return;}
  if(!isSecureContext||!crypto.subtle){$('status').textContent='Open this page using your HTTPS tunnel (or localhost on this PC).';return;}
  active=true;report=null;controller=new AbortController();$('start').disabled=true;$('stop').disabled=false;$('save').disabled=true;
  $('verdict').textContent='';$('controls').textContent='';$('windows').textContent='';render([]);
  try{
    $('status').textContent='Checking v9 installation and the unchanged v8 reference…';const release=await verifyRelease(controller.signal);
    report=finish(await runSuite({release,phoneConfirmed:phoneDetected,phoneDetected,order:shuffled(),signal:controller.signal,makeWorker:()=>new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}),progress:d=>{
      if(d.runs)render(d.runs);
      $('status').textContent=d.metrics?VARIANTS[d.variant].label+' · '+d.metrics.completed+' proofs · '+d.metrics.meanMs.toFixed(3)+' ms mean':d.message;
    }}));
    $('verdict').textContent=verdict();$('status').textContent='Finished. Export the JSON result.';
    const g=report.goal;$('controls').textContent=g.controlDriftPercent===null?'V8 control comparison incomplete.':'V8-control drift: '+g.controlDriftPercent.toFixed(2)+'% (maximum 5% for qualification).';
    const confirmation=report.runs.find(r=>r.mode==='confirmation');
    if(confirmation)$('windows').textContent='Confirmation, each 30 seconds: '+confirmation.windows30s.map(w=>w.meanMs.toFixed(3)+' ms').join(' · ');
  }catch(error){report=error.partialReport?finish(error.partialReport):null;$('status').textContent=String(error.message??error);$('verdict').textContent='No qualifying result. Completed runs remain exportable.';}
  finally{active=false;$('start').disabled=false;$('stop').disabled=true;$('save').disabled=!report;}
};
$('stop').onclick=()=>controller?.abort();document.addEventListener('visibilitychange',()=>{if(active&&document.hidden)controller.abort();});
$('save').onclick=()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='tiliplex-pairing-v9-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
