import {runSuite,summarizePairs} from './suite.mjs';import {BUILD_ID,CANDIDATES,VARIANTS} from './variants.mjs';
const $=id=>document.getElementById(id),root=new URL('../../',import.meta.url),phoneDetected=/iPhone|Android.*Mobile/i.test(navigator.userAgent);
let active=false,controller,report,settings;
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
async function verifyRelease(signal){
 const response=await fetch(new URL('web/research-v15/release.json',root),{cache:'no-store',signal});if(!response.ok)throw Error('V15 release file is missing. Run the v15 installer.');
 const release=await response.json();if(release.version!==15||release.buildId!==BUILD_ID)throw Error('V15 files do not match. Reinstall the complete package and reload.');
 const files=Object.entries({...release.referenceFiles,...release.files});
 for(let start=0;start<files.length;start+=8)await Promise.all(files.slice(start,start+8).map(async([path,expected])=>{const r=await fetch(new URL(path,root),{cache:'no-store',signal});if(!r.ok||await sha(await r.arrayBuffer())!==expected)throw Error('Installation mismatch: '+path);}));
 return release;
}
function shuffled(){const a=[...CANDIDATES];for(let i=a.length-1;i>0;i--){const n=new Uint32Array(1);crypto.getRandomValues(n);const j=n[0]%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function row(values){const tr=document.createElement('tr');for(const v of values){const td=document.createElement('td');td.textContent=v;tr.append(td);}return tr;}
function render(runs){
 $('rows').replaceChildren();
 for(const p of summarizePairs(runs).filter(p=>p.completed))$('rows').append(row([VARIANTS[p.candidate].label,p.controlMeanMs.toFixed(3)+' ms',p.candidateMeanMs.toFixed(3)+' ms',(p.improvementPercent>=0?'+':'')+p.improvementPercent.toFixed(2)+'%',p.candidateDeadlineMisses,p.rounds.map(r=>(100*(1-r.ratio)).toFixed(1)+'%').join(' / ')]));
 for(const r of runs.filter(r=>r.phase!=='screen'))$('rows').append(row([r.mode==='confirmation'?VARIANTS[r.variant].label+' · 120s':r.mode==='control-before-screens'?'V8 · before screens':r.mode==='control-before-confirmation'?'V8 · before confirmation':'V8 · after confirmation',r.variant==='v8-control'?r.metrics.meanMs.toFixed(3)+' ms':'—',r.variant!=='v8-control'?r.metrics.meanMs.toFixed(3)+' ms':'—','—',r.metrics.deadlineMisses,'—']));
}
function finish(r){return {...r,environment:{userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,secureContext:isSecureContext,crossOriginIsolated},deviceScope:phoneDetected?'phone':'desktop',userReportedSettings:settings,finishedAt:new Date().toISOString()};}
function verdict(){
 const g=report.goal;if(!phoneDetected)return 'Desktop comparison only. This cannot qualify the phone target.';
 if(g.passed)return 'Passed the sustained 6 ms phone timing target in this run.';
 if(!g.confirmationComplete)return 'Confirmation incomplete. Completed blocks are available in the export.';
 if(!g.meanAtMostSix||!g.allFourThirtySecondMeansAtMostSix||!g.everyDeadlineMet)return 'The sustained 6 ms target was missed. Export the result, including the slow intervals.';
 if(!g.localControlsStable||!g.anchorsStable)return 'Timing met 6 ms in this run, but unstable controls prevent qualification. Export the result.';
 return 'The sustained 6 ms target remains unmet. Export the result for review.';
}
if(!phoneDetected){$('setting-text').textContent='Desktop comparison only. I will keep this page visible.';$('start').textContent='Run desktop comparison';}
$('start').onclick=async()=>{
 if(active)return;if(!$('settings').checked){$('status').textContent='Confirm the test setting first.';return;}
 if(!isSecureContext||!crypto.subtle){$('status').textContent='Use your HTTPS tunnel (or localhost on the PC).';return;}
 const battery=$('battery').value.trim();if(battery!==''&&(!Number.isFinite(Number(battery))||Number(battery)<0||Number(battery)>100)){$('status').textContent='Battery percentage must be between 0 and 100, or left blank.';return;}
 settings={charging:$('charging').value,batteryPercent:battery===''?null:Number(battery),lowPowerMode:phoneDetected?'off-user-reported':'not-reported',adaptivePower:$('adaptive').value,source:'User report at start; not automatic device telemetry'};
 active=true;report=null;controller=new AbortController();for(const id of ['start','settings','charging','battery','adaptive'])$(id).disabled=true;$('stop').disabled=false;$('save').disabled=true;
 $('verdict').textContent='';$('controls').textContent='';$('windows').textContent='';render([]);
 try{
  $('status').textContent='Checking installation and exact references…';const release=await verifyRelease(controller.signal),bit=new Uint32Array(1);crypto.getRandomValues(bit);
  report=finish(await runSuite({release,phoneConfirmed:phoneDetected,phoneDetected,signal:controller.signal,order:shuffled(),firstControl:Boolean(bit[0]&1),makeWorker:()=>new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}),progress:d=>{if(d.runs)render(d.runs);$('status').textContent=d.metrics?VARIANTS[d.variant].label+' · '+d.metrics.completed+' proofs · '+d.metrics.meanMs.toFixed(3)+' ms mean':d.message;}}));
  $('status').textContent='Finished. Export the JSON result.'+(!report.selected.replicatedFivePercentBenefit?' The selected candidate did not demonstrate a repeated benefit of at least 5% in both rounds.':'');$('verdict').textContent=verdict();
  const g=report.goal,range=x=>x===null?'incomplete':x.toFixed(2)+'%';$('controls').textContent='Control ranges: exact v14 adapter parent '+range(g.parentDriftPercent)+'; v8 anchors '+range(g.anchorDriftPercent)+'. Both must be ≤5% for qualification.';
  if(g.rawThirtySecondMeansMs)$('windows').textContent='Confirmation, each 30 seconds: '+g.rawThirtySecondMeansMs.map(x=>x.toFixed(3)+' ms').join(' · ');
 }catch(error){report=error.partialReport?finish(error.partialReport):null;if(report)render(report.runs);$('status').textContent=String(error.message??error);$('verdict').textContent='No qualifying result. Completed blocks remain exportable.';}
 finally{active=false;for(const id of ['start','settings','charging','battery','adaptive'])$(id).disabled=false;$('stop').disabled=true;$('save').disabled=!report;}
};
$('stop').onclick=()=>controller?.abort();document.addEventListener('visibilitychange',()=>{if(active&&document.hidden)controller.abort();});
$('save').onclick=()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='tiliplex-pairing-v15-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
