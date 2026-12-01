import {CANDIDATES, BUILD_ID} from './variants.mjs';
export const PARENT = 'v10-reuse-control';
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const validSamples = a => Array.isArray(a) && a.every(x => Number.isFinite(x) && x >= 0);
export function drift(a) {const m = mean(a); return a.length >= 2 && m > 0 ? 100 * (Math.max(...a) - Math.min(...a)) / m : null;}
export function complete(run, seconds) {
  const n = 40 * seconds, a = run?.samplesMs, l = run?.latency?.samplesMs, m = run?.metrics, c = run?.config;
  return Boolean(run?.status === 'completed' && !run.aborted && m?.completed === n && m.offered === n && m.backlog === 0 && validSamples(a) && a.length === n && validSamples(l) && l.length === n && l.every((x,i)=>x+1e-6>=a[i]) && Number.isFinite(m.meanMs) && Math.abs(mean(a) - m.meanMs) < 1e-6 && m.deadlineMisses === l.filter(x => x > 25).length && c?.targetRate === 40 && c.durationSeconds === seconds && c.publicInputCount === 2 && c.wireFormat === 'binary' && c.scheduler === 'event-driven');
}
export function summarizePairs(runs) {
  return CANDIDATES.map(candidate => {
    const all = runs.filter(r => r.phase === 'screen' && r.candidate === candidate), rounds = [];
    for (const roundIndex of [0, 1]) {
      const blocks = all.filter(r => r.roundIndex === roundIndex).sort((a, b) => a.blockIndex - b.blockIndex);
      const controls = blocks.filter(r => r.variant === PARENT), variants = blocks.filter(r => r.variant === candidate);
      const order = blocks.map(r => r.variant === PARENT ? 'A' : r.variant === candidate ? 'B' : '?').join('');
      const profilePhase = blocks[0]?.profilePhase;
      const completed = blocks.length === 4 && ['ABBA', 'BAAB'].includes(order) && blocks.every((r, i) => r.blockIndex === i && r.profilePhase === profilePhase && complete(r, 10)) && controls.length === 2 && variants.length === 2 && Number.isInteger(profilePhase) && profilePhase >= 0 && profilePhase < 16;
      if (!completed) {rounds.push({roundIndex, completed: false, blocksCompleted: blocks.length}); continue;}
      const controlMeansMs = controls.map(r => mean(r.samplesMs)), candidateMeansMs = variants.map(r => mean(r.samplesMs)), controlMeanMs = mean(controlMeansMs), candidateMeanMs = mean(candidateMeansMs), controlDriftPercent = drift(controlMeansMs);
      rounds.push({roundIndex, completed, order, profilePhase, controlMeansMs, candidateMeansMs, controlMeanMs, candidateMeanMs, ratio: candidateMeanMs / controlMeanMs, controlDriftPercent, stable: controlDriftPercent !== null && controlDriftPercent <= 5, candidateDeadlineMisses: variants.reduce((n, r) => n + r.metrics.deadlineMisses, 0)});
    }
    const completed = all.length === 8 && rounds.every(r => r.completed) && rounds[0].order !== rounds[1].order;
    if (!completed) return {candidate, completed: false, rounds};
    const controlMeanMs = mean(rounds.map(r => r.controlMeanMs)), candidateMeanMs = mean(rounds.map(r => r.candidateMeanMs));
    const pairedGeometricRatio=Math.exp(mean(rounds.map(r=>Math.log(r.ratio)))),worstRoundRatio=Math.max(...rounds.map(r=>r.ratio));
    return {candidate, completed, rounds, pairedGeometricRatio, worstRoundRatio, replicatedFivePercentBenefit:rounds.every(r=>r.stable&&r.ratio<=0.95), controlMeanMs, candidateMeanMs, ratio: candidateMeanMs / controlMeanMs, improvementPercent: 100 * (1 - candidateMeanMs / controlMeanMs), stable: rounds.every(r => r.stable), candidateDeadlineMisses: rounds.reduce((n, r) => n + r.candidateDeadlineMisses, 0), scope: 'Two opposite crossover rounds, four 10s blocks each, same full-verification workload. Ratios describe comparisons; they do not measure CPU frequency.'};
  });
}
export function selectCandidate(runs) {
  const pairs = summarizePairs(runs), blocks = runs.filter(r => r.phase === 'screen');
  if (blocks.length !== CANDIDATES.length * 8 || !pairs.every(p => p.completed)) return null;
  // Always investigate a complete screen's best candidate. Drift or regression
  // changes the interpretation, never fabricates or suppresses a long result.
  const ranked = [...pairs].sort((a, b) => {
    const ag = a.candidateMeanMs <= 6, bg = b.candidateMeanMs <= 6;
    return ag !== bg ? (ag ? -1 : 1) : ag ? a.candidateMeanMs - b.candidateMeanMs : a.pairedGeometricRatio - b.pairedGeometricRatio;
  });
  const p = ranked[0];
  return {variant: p.candidate, screenMeanMs: p.candidateMeanMs, referenceMeanMs: p.controlMeanMs, pairedRatio: p.ratio, pairedGeometricRatio:p.pairedGeometricRatio, replicatedFivePercentBenefit:p.replicatedFivePercentBenefit, purpose: 'exploratory confirmation', note: 'Selection is not qualification. A full 120s run follows even when controls drift or no candidate beats its parent.'};
}
export function assess(runs, {phoneDetected = false, phoneConfirmed = false, selected = null} = {}) {
  const pairs = summarizePairs(runs), screens = runs.filter(r => r.phase === 'screen');
  const screeningComplete = screens.length === CANDIDATES.length * 8 && pairs.every(p => p.completed);
  const parent = screens.filter(r => r.variant === PARENT && complete(r, 10));
  const parentDriftPercent = drift(parent.map(r => mean(r.samplesMs)));
  const localControlsStable = screeningComplete && pairs.every(p => p.stable) && parent.length === CANDIDATES.length * 4 && parentDriftPercent !== null && parentDriftPercent <= 5;
  const modes = ['control-before-screens', 'control-before-confirmation', 'control-after-confirmation'];
  const anchors = modes.map(mode => runs.filter(r => r.mode === mode && r.variant === 'v8-control'));
  const anchorsComplete = anchors.every(a => a.length === 1 && complete(a[0], 30));
  const anchorMeansMs = anchors.filter(a => a.length === 1 && complete(a[0], 30)).map(a => mean(a[0].samplesMs)), anchorDriftPercent = drift(anchorMeansMs);
  const anchorsStable = anchorsComplete && anchorDriftPercent !== null && anchorDriftPercent <= 5;
  const confirmations = runs.filter(r => r.mode === 'confirmation'), confirmation = confirmations[0];
  const expectedSelection = screeningComplete ? selectCandidate(runs) : null;
  const confirmationComplete = confirmations.length === 1 && complete(confirmation, 120) && expectedSelection?.variant === selected?.variant && confirmation.variant === selected?.variant;
  const rawWindows = confirmationComplete ? Array.from({length: 4}, (_, i) => mean(confirmation.samplesMs.slice(i * 1200, (i + 1) * 1200))) : null;
  const reportedWindowsAgree = confirmationComplete && confirmation.windows30s?.length === 4 && confirmation.windows30s.every((w, i) => w.startSecond === i * 30 && w.completed === 1200 && Number.isFinite(w.meanMs) && Math.abs(w.meanMs - rawWindows[i]) < 1e-6);
  const meanAtMostSix = confirmationComplete ? mean(confirmation.samplesMs) <= 6 : null;
  const allFourThirtySecondMeansAtMostSix = confirmationComplete ? reportedWindowsAgree && rawWindows.every(x => x <= 6) : null;
  const everyDeadlineMet = confirmationComplete ? confirmation.metrics.deadlineMisses === 0 && confirmation.latency.samplesMs.every(x => x <= 25) : null;
  const noUnexpectedRuns = runs.length === CANDIDATES.length * 8 + 4;
  return {targetMeanMs: 6, phoneDetected, phoneConfirmed, screeningComplete, confirmationComplete, confirmationStatus: confirmation ? (confirmationComplete ? 'completed' : 'incomplete') : 'not tested', localControlsStable, parentDriftPercent, anchorsComplete, anchorsStable, anchorMeansMs, anchorDriftPercent, maximumControlDriftPercent: 5, meanAtMostSix, allFourThirtySecondMeansAtMostSix, everyDeadlineMet, rawThirtySecondMeansMs: rawWindows, passed: Boolean(phoneDetected && phoneConfirmed && screeningComplete && confirmationComplete && localControlsStable && anchorsStable && meanAtMostSix && allFourThirtySecondMeansAtMostSix && everyDeadlineMet && noUnexpectedRuns), scope: '4,800 uninterrupted proofs at 40/s; total and all four 30s means at most 6ms; no 25ms deadline misses; exact-parent and v8 controls within 5%. Elapsed finite-fixture verification only, not CPU, power, network, production-TPS or phone-proof-generation qualification.'};
}

export async function runSuite({makeWorker, release, progress = () => {}, signal, phoneConfirmed = false, phoneDetected = false, order = CANDIDATES, firstControl = true} = {}) {
  if (release.version !== 13 || release.buildId !== BUILD_ID) throw Error('Wrong v13 release');
  if (order.length !== CANDIDATES.length || new Set(order).size !== order.length || order.some(v => !CANDIDATES.includes(v))) throw Error('Invalid candidate order');
  const runs = [], sessions = [], timeline = [], live = new Set(), started = performance.now(); let selected = null, failure = null;
  const mark = (type, data = {}) => timeline.push({type, elapsedMs: performance.now() - started, ...data});
  function close(h) {if (!h || h.closed) return; h.closed = true; h.worker.terminate(); live.delete(h);}
  function fail(error) {if (!failure) failure = error; for (const h of [...live]) {h.pending?.reject(failure); h.pending = null; close(h);}}
  const abort = () => fail(Error('Stopped because the page was hidden or the test was cancelled.'));
  if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, {once: true});
  function request(h, message, type) {return new Promise((resolve, reject) => {if (failure) return reject(failure); if (h.closed || h.pending) return reject(Error('Invalid worker request state')); h.pending = {resolve, reject, type}; h.worker.postMessage(message);});}
  async function open(variant) {
    if (failure) throw failure;
    const h = {worker: makeWorker(), pending: null, closed: false, variant, id: sessions.length}; live.add(h);
    h.worker.onerror = e => {if (!h.closed) fail(Error(e.message ?? String(e)));};
    h.worker.onmessage = ({data: d}) => {
      if (h.closed || failure) return;
      if (d.type === 'error') return fail(Error(d.message));
      if (['status', 'progress'].includes(d.type)) {progress({...d, variant}); return;}
      if (d.type !== h.pending?.type) return fail(Error('Unexpected worker response'));
      const p = h.pending; h.pending = null; p.resolve(d);
    };
    mark('prepare-start', {variant, sessionId: h.id}); progress({message: 'Preparing ' + variant + '…', variant});
    try {
      const {metadata} = await request(h, {type: 'initialize', variant, release}, 'initialized');
      if (metadata.variant !== variant || metadata.buildId !== release.buildId || metadata.fixtureSha256 !== release.fixtureSha256 || metadata.controlSha256 !== release.controlSha256) throw Error('Build/control/fixture changed between runs');
      sessions.push({sessionId: h.id, ...metadata}); mark('prepare-end', {variant, sessionId: h.id}); return h;
    } catch (error) {close(h); throw error;}
  }
  async function block(h, {mode, durationSeconds, phase, candidate = null, pairIndex = null, roundIndex = null, blockIndex = null, profilePhase = 0}) {
    const extra = {phase, candidate, pairIndex, roundIndex, blockIndex, profilePhase, sessionId: h.id};
    mark('run-start', {variant: h.variant, mode, ...extra}); progress({message: 'Running ' + h.variant + ' for ' + durationSeconds + ' seconds…', variant: h.variant, mode});
    const {run} = await request(h, {type: 'run', mode, durationSeconds, profilePhase}, 'finished');
    if (run.variant !== h.variant || run.mode !== mode || run.profilePhase !== profilePhase) throw Error('Worker returned the wrong run or profile phase');
    runs.push({...run, ...extra}); mark('run-end', {variant: h.variant, mode, ...extra}); progress({runs, variant: h.variant, mode, message: 'Block completed'});
    if (!complete(run, durationSeconds)) throw Error('Incomplete ' + h.variant + ': ' + (run.reason ?? 'result shape mismatch'));
  }
  async function fresh(variant, mode, durationSeconds, phase, profilePhase) {const h = await open(variant); try {await block(h, {mode, durationSeconds, phase, profilePhase});} finally {close(h);}}
  const report = () => ({schema: 'tiliplex.pairing.v13', diagnosticVersion: 13, release, screenOrder: [...order], firstControl, sessions, runs, pairs: summarizePairs(runs), timeline, selected, goal: assess(runs, {phoneConfirmed, phoneDetected, selected}), protocol: 'Controlled arithmetic combinations, each in two opposite ABBA/BAAB rounds against the exact v10 reuse parent. Every round has two fresh workers reused for four 10s blocks, at 40 full proofs/s. Matched rotating profile fixtures. Exact v8 30s anchors before screens, before confirmation and after confirmation. Best complete screen always gets a fresh uninterrupted 120s exploratory run; drift prevents qualification, not data collection.'});
  try {
    await fresh('v8-control', 'control-before-screens', 30, 'anchor', 0);
    for (const [pairIndex, candidate] of order.entries()) for (const roundIndex of [0, 1]) {
      const aFirst = ((pairIndex + roundIndex) % 2 === 0) === firstControl;
      const sequence = aFirst ? [PARENT, candidate, candidate, PARENT] : [candidate, PARENT, PARENT, candidate];
      const handles = {}, profilePhase = ((pairIndex * 2 + roundIndex) * 5) % 16;
      try {
        for (const variant of [...new Set(sequence)]) handles[variant] = await open(variant);
        for (const [blockIndex, variant] of sequence.entries()) await block(handles[variant], {mode: `screen-${pairIndex}-${roundIndex}-${blockIndex}`, durationSeconds: 10, phase: 'screen', candidate, pairIndex, roundIndex, blockIndex, profilePhase});
      } finally {for (const h of Object.values(handles)) close(h);}
    }
    selected = selectCandidate(runs);
    if (!selected) throw Error('Complete screens did not yield an exploratory candidate');
    await fresh('v8-control', 'control-before-confirmation', 30, 'anchor', 0);
    await fresh(selected.variant, 'confirmation', 120, 'confirmation', 10);
    await fresh('v8-control', 'control-after-confirmation', 30, 'anchor', 0);
    return report();
  } catch (error) {
    fail(error); const partial = report(); partial.error = String(error.message ?? error); partial.goal.passed = false; error.partialReport = partial; throw error;
  } finally {signal?.removeEventListener('abort', abort); for (const h of [...live]) close(h);}
}
