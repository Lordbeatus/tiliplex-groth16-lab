const $ = (id) => document.getElementById(id);
const form = $('run-form');
let worker;
let active = false;
let report = null;
let config = null;
let startedAt = null;
let stopReason = null;
let samples = [];
let uiLags = [];
let progressLags=[];
let longTasks = [];
let visibilityEvents = [];
let heartbeat;
let abortTimer;
let startupTimer;
let workerReady=false;
let longTaskObserver;
let longTaskSupported = false;
let latestMetrics = {};

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, digits = 2) => finite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];
};

function setState(text, state) {
  $('state').textContent = text;
  $('state').dataset.state = state;
}

function setActive(value) {
  active = value;
  for (const control of form.querySelectorAll('input,select,button')) control.disabled = value;
  $('stop').disabled = !value;
  $('export').disabled = value || report === null;
}

function resetView() {
  latestMetrics = {};
  samples = [];
  for (const id of ['achieved-rate', 'mean-ms', 'p50-ms', 'p95-ms', 'p99-ms', 'max-ms', 'elapsed-duty', 'ui-lag']) $(id).textContent = '—';
  for (const id of ['completed', 'backlog', 'max-backlog']) $(id).textContent = '0';
  $('elapsed').textContent = '0 s';
  $('progress-fill').style.width = '0%';
  document.querySelector('[role=progressbar]').setAttribute('aria-valuenow', '0');
  $('plot-line').setAttribute('points', '');
  $('plot-caption').textContent = 'Waiting for samples';
  $('long-tasks').textContent = longTaskSupported ? '0' : 'Unavailable';
  $('export-note').textContent = 'Results stay on this device.';
}

function renderMetrics(metrics = {}) {
  latestMetrics = { ...latestMetrics, ...metrics };
  const m = latestMetrics;
  $('achieved-rate').textContent = fmt(m.achievedRate, 1);
  $('mean-ms').textContent = finite(m.meanMs) ? `${fmt(m.meanMs)} ms` : '—';
  for (const [id, key] of [['p50-ms', 'p50Ms'], ['p95-ms', 'p95Ms'], ['p99-ms', 'p99Ms'], ['max-ms', 'maxMs']]) $(id).textContent = finite(m[key]) ? `${fmt(m[key])} ms` : '—';
  $('completed').textContent = fmt(m.completed, 0);
  $('backlog').textContent = fmt(m.backlog, 0);
  $('max-backlog').textContent = fmt(m.maxBacklog, 0);
  $('elapsed').textContent = finite(m.elapsedSeconds) ? `${fmt(m.elapsedSeconds, 1)} s` : '—';
  if (finite(m.verificationElapsedMs) && m.elapsedSeconds > 0) $('elapsed-duty').textContent = `${fmt(m.verificationElapsedMs / m.elapsedSeconds, 1)} ms / s`;
  if (config && finite(m.elapsedSeconds)) {
    const pct = Math.max(0, Math.min(100, 100 * m.elapsedSeconds / config.durationSeconds));
    $('progress-fill').style.width = `${pct}%`;
    document.querySelector('[role=progressbar]').setAttribute('aria-valuenow', String(Math.round(pct)));
  }
  if (finite(m.meanMs)) {
    samples.push(m.meanMs);
    if (samples.length > 180) samples.shift();
    const max = Math.max(...samples, 1);
    const points = samples.map((v, i) => `${samples.length === 1 ? 0 : i * 600 / (samples.length - 1)},${90 - v * 75 / max}`).join(' ');
    $('plot-line').setAttribute('points', points);
    $('plot-caption').textContent = `Running mean · scale 0–${fmt(max, 1)} ms`;
  }
}

function startTelemetry() {
  uiLags = [];
  progressLags=[];
  longTasks = [];
  visibilityEvents = [{ at: new Date().toISOString(), state: document.visibilityState }];
  $('ui-lag-label').textContent=config.telemetry==='event-driven'?'Progress-message delivery, p95':'Interface timer lag, p95';
  $('long-tasks').textContent=config.telemetry==='event-driven'?'Not collected':longTaskSupported?'0':'Unavailable';
  let expected = performance.now() + 100;
  if(config.telemetry!=='event-driven')heartbeat = setInterval(() => {
    const now = performance.now();
    uiLags.push(Math.max(0, now - expected));
    expected = now + 100;
    $('ui-lag').textContent = `${fmt(quantile(uiLags, 0.95))} ms`;
  }, 100);
  if (longTaskSupported&&config.telemetry!=='event-driven') {
    longTaskObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longTasks.push({ startTime: entry.startTime, duration: entry.duration });
      $('long-tasks').textContent = String(longTasks.length);
    });
    longTaskObserver.observe({ type: 'longtask', buffered: false });
  }
}

function stopTelemetry() {
  clearInterval(heartbeat);
  heartbeat = null;
  if (longTaskObserver) {
    for (const entry of longTaskObserver.takeRecords()) longTasks.push({ startTime: entry.startTime, duration: entry.duration });
    longTaskObserver.disconnect();
    longTaskObserver = null;
  }
}

function environment() {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    hardwareConcurrency: navigator.hardwareConcurrency ?? null,
    deviceMemoryGiB: navigator.deviceMemory ?? null,
    crossOriginIsolated: globalThis.crossOriginIsolated ?? false,
    secureContext: globalThis.isSecureContext,
    visibilityState: document.visibilityState,
    viewport: { width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio },
    webAssembly: typeof WebAssembly === 'object',
    longTaskApi: longTaskSupported,
  };
}

function finish(result = {}, error = null) {
  if (!active) return;
  clearTimeout(abortTimer);
  clearTimeout(startupTimer);
  stopTelemetry();
  const finalMetrics = result.metrics ?? result.summary ?? latestMetrics;
  renderMetrics(finalMetrics);
  const aborted = Boolean(stopReason || result.aborted || result.status === 'aborted');
  const hidden = visibilityEvents.some((event) => event.state !== 'visible');
  const complete = result.status === 'completed' && !aborted && !hidden && !error;
  report = {
    schema: 'tiliplex.groth16.browser-run.v1',
    startedAt,
    finishedAt: new Date().toISOString(),
    deviceLabel: $('device-label').value.trim() || null,
    environment: environment(),
    config,
    completion: { completed: complete, invalidatedByVisibility: hidden, stopReason, error },
    workerResult: result,
    uiTelemetry: {
      scope: 'Main-thread telemetry includes setup, correctness checks, warmup, and measured workload.',
      mode:config.telemetry??'diagnostic',
      heartbeatIntervalMs:config.telemetry==='event-driven'?null:100,
      heartbeatLagMs: { count: uiLags.length, p50: quantile(uiLags, 0.5), p95: quantile(uiLags, 0.95), p99: quantile(uiLags, 0.99), max: uiLags.length ? Math.max(...uiLags) : null },
      progressDeliveryLagMs:{count:progressLags.length,p50:quantile(progressLags,.5),p95:quantile(progressLags,.95),p99:quantile(progressLags,.99),max:progressLags.length?Math.max(...progressLags):null,scope:'Worker progress-message delivery, not a periodic UI responsiveness probe'},
      longTaskApiSupported: longTaskSupported,
      longTaskCollectionEnabled:longTaskSupported&&config.telemetry!=='event-driven',
      longTasks,
      visibilityEvents,
    },
    interpretation: {
      notCpuUtilization: true,
      notBatteryMeasurement: true,
      notFullValidatorQualification: true,
      notTransactionThroughputMeasurement: true,
    },
  };
  if (error) {
    setState('Error', 'error');
    $('status').textContent = error;
  } else if (!complete) {
    setState('Incomplete', 'invalid');
    $('status').textContent = `Run incomplete: ${stopReason ?? result.reason ?? 'worker did not report completion'}. This is not a completed sustained-load result.`;
  } else {
    setState('Complete', 'complete');
    $('status').textContent = 'Run complete. Export includes the proof checks, timings, workload configuration and visibility record. This is verifier evidence only.';
  }
  $('export-note').textContent = !complete ? 'Incomplete results can be exported for diagnosis.' : 'Download this run to compare devices.';
  setActive(false);
  worker?.terminate();
  worker = null;
}

function abort(reason) {
  if (!active || stopReason) return;
  stopReason = reason;
  $('stop').disabled = true;
  $('status').textContent = 'Stopping after the current proof check…';
  worker?.postMessage({ type: 'abort', reason });
  abortTimer = setTimeout(() => finish({ status: 'aborted', aborted: true, reason: 'Worker terminated after abort timeout; no completed measurement.' }), 5000);
}

async function diagnoseWorker(message) {
  if(!active)return;
  const diagnosedRun=startedAt;
  $('status').textContent='Checking worker files and server responses…';
  const paths=['./worker.mjs','../src/load.mjs','../src/correctness.mjs','../src/differential.mjs','../src/encoding.mjs','../vendor/crypto.mjs','../fixtures/manifest.json'];
  const checks=await Promise.all(paths.map(async path=>{
    const url=new URL(path,import.meta.url),controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),8000);
    try{
      const r=await fetch(url,{method:'HEAD',cache:'no-store',signal:controller.signal});
      const type=r.headers.get('content-type')??'';
      const expected=path.endsWith('.mjs')?/javascript/:/json/;
      return {path,status:r.status,type,redirected:r.redirected,ok:r.ok&&expected.test(type)};
    }catch(e){return {path,ok:false,error:String(e?.message??e)};}
    finally{clearTimeout(timer);}
  }));
  if(!active||startedAt!==diagnosedRun)return;
  const failed=checks.filter(c=>!c.ok);
  const explanation=failed.length?'File checks failed: '+failed.map(c=>`${c.path} (${c.status??c.error}; ${c.type??'no response'})`).join(', '):'All checked files are reachable with expected types. This points to a worker runtime/browser failure rather than missing HTTPS; export this diagnosis.';
  finish({status:'blocked',startupDiagnosis:{message,workerReady,checks}},`${message} ${explanation}`);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (active) return;
  if (document.visibilityState !== 'visible') {
    $('status').textContent = 'Bring this page to the foreground before starting.';
    return;
  }
  config = {
    backend: $('backend').value,
    targetRate: Number($('target-rate').value),
    durationSeconds: Number($('duration').value),
    publicInputCount: Number($('public-inputs').value),
    wireFormat:$('wire-format').value||'json',
    scheduler:$('scheduler').value||'polling',
    telemetry:$('telemetry').value||'diagnostic',
    proofWorkload:'lab',
  };
  startedAt = new Date().toISOString();
  stopReason = null;
  report = null;
  resetView();
  setActive(true);
  setState('Running', 'running');
  $('status').textContent = 'Loading the verifier and checking valid and deliberately invalid proofs…';
  startTelemetry();
  try {
    workerReady=false;
    const workerUrl=new URL('./worker.mjs',import.meta.url);workerUrl.search='?startup=binary-events-lab-v8';
    worker = new Worker(workerUrl, { type: 'module' });
    startupTimer=setTimeout(()=>{if(active&&!workerReady)diagnoseWorker('Worker did not start within 15 seconds.');},15000);
    worker.addEventListener('message', ({ data }) => {
      if (!active || !data || typeof data !== 'object') return;
      if(data.type==='ready'){workerReady=true;clearTimeout(startupTimer);}
      else if (data.type === 'status') $('status').textContent = String(data.message ?? 'Working…');
      else if (data.type === 'progress') {
        if(config.telemetry==='event-driven'&&finite(data.sentAtEpochMs)&&finite(performance.timeOrigin)){
          progressLags.push(Math.max(0,performance.timeOrigin+performance.now()-data.sentAtEpochMs));
          $('ui-lag').textContent=`${fmt(quantile(progressLags,.95))} ms (message delivery)`;
        }
        renderMetrics(data.metrics);
      }
      else if (data.type === 'result') finish(data.result ?? {});
      else if (data.type === 'error') finish(data.result ?? {}, String(data.message ?? 'Worker reported an error.'));
    });
    worker.addEventListener('error', (event) => {clearTimeout(startupTimer);diagnoseWorker(event.message||'Browser reported a worker startup/runtime error.');});
    worker.addEventListener('messageerror', () => finish({}, 'Could not read a verifier-worker response.'));
    worker.postMessage({ type: 'start', config });
  } catch (error) {
    finish({}, String(error?.message ?? error));
  }
});

$('stop').addEventListener('click', () => abort('user stopped the run'));
document.addEventListener('visibilitychange', () => {
  if (!active) return;
  visibilityEvents.push({ at: new Date().toISOString(), state: document.visibilityState });
  if (document.visibilityState !== 'visible') abort('page became hidden; foreground service cannot be assessed');
});
addEventListener('pagehide', () => { if (active) abort('page was unloaded or suspended'); });

$('export').addEventListener('click', () => {
  if (!report) return;
  const blob = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `tiliplex-groth16-${report.startedAt.replaceAll(':', '-').replaceAll('.', '-')}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
});

longTaskSupported = typeof PerformanceObserver === 'function' && (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');
const supported = typeof Worker === 'function' && typeof WebAssembly === 'object' && typeof BigInt === 'function' && typeof structuredClone === 'function' && Boolean(globalThis.crypto?.subtle);
$('environment').textContent = supported ? `Lab 0.6.0 · Binary and event-driven comparison · ${navigator.hardwareConcurrency ?? '?'} reported logical processors` : 'Required Worker, WebAssembly or BigInt support is missing';
if (!supported) {
  $('start').disabled = true;
  setState('Unsupported', 'error');
  $('status').textContent = 'This browser needs Worker, WebAssembly, BigInt, structuredClone and WebCrypto in a secure context. Use HTTPS or desktop localhost.';
}
resetView();
