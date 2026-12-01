import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { emptyState, stateRoot, proveTransition, verifyTransition, entries, auditState } from './sparse-order.mjs';

const context = 'ab'.repeat(32);
const id = n => BigInt(n).toString(16).padStart(64, '0');
const item = (n, t = n) => ({ id: id(n), timestamp: BigInt(t), payload: createHash('sha256').update(`body:${n}`).digest('hex') });
const request = (additions = [], cutoff = 0n, limit = 0) => ({ context, additions, cutoff, limit });
const copy = value => JSON.parse(JSON.stringify(value));
const order = (a, b) => a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : a.id.localeCompare(b.id);
function apply(state, req) {
  const result = proveTransition(state, req);
  const checked = verifyTransition(stateRoot(state), req, copy(result.proof));
  assert.equal(checked.afterRoot, stateRoot(result.state));
  assert.deepEqual(checked.selected, result.selected);
  auditState(result.state);
  return result;
}
function findPruned(tree) {
  if (!tree) return null;
  if (tree.type === 'pruned') return tree;
  return findPruned(tree.left) ?? findPruned(tree.right);
}
function replaceFirstNodeWithPruned(tree, fullTree) {
  if (tree?.type === 'node') return { type: 'pruned', ...fullTree.summary };
  throw new Error('expected full witness root');
}

test('genesis and zero-cap transitions authenticate without opening the state', () => {
  let state = emptyState(context);
  assert.equal(entries(state).length, 0);
  const loaded = apply(state, request([item(1, 10), item(2, 20)]));
  state = loaded.state;
  const hold = apply(state, request([], 100n, 0));
  assert.deepEqual(hold.selected, []);
  assert.equal(hold.proof.before.order.type, 'pruned');
  assert.equal(hold.proof.afterRoot, stateRoot(state));
});

test('strict cutoff and ID tie-break give the exact complete prefix', () => {
  const state = apply(emptyState(context), request([item(8, 10), item(2, 10), item(9, 9), item(3, 11)])).state;
  const first = apply(state, request([], 10n, 9));
  assert.deepEqual(first.selected.map(x => x.id), [id(9)]);
  const second = apply(first.state, request([], 11n, 9));
  assert.deepEqual(second.selected.map(x => x.id), [id(2), id(8)]);
  assert.deepEqual(entries(second.state).map(x => x.id), [id(3)]);
});

test('newly imported earlier records are selected before older pending records', () => {
  const state = apply(emptyState(context), request([item(1, 50), item(2, 80)])).state;
  const result = apply(state, request([item(3, 10)], 100n, 2));
  assert.deepEqual(result.selected.map(x => x.id), [id(3), id(1)]);
  assert.deepEqual(entries(result.state).map(x => x.id), [id(2)]);
});

test('duplicate identifier cannot be inserted at a different timestamp', () => {
  const state = apply(emptyState(context), request([item(1, 50)])).state;
  assert.throws(() => proveTransition(state, request([item(1, 2)])), /already pending/);
  assert.throws(() => proveTransition(emptyState(context), request([item(1, 2), item(1, 9)])), /already pending/);
  assert.deepEqual(entries(state), [item(1, 50)]);
});

test('omitted, reordered, altered, and additional selected records are rejected', () => {
  const state = apply(emptyState(context), request([item(1), item(2), item(3), item(4)])).state;
  const req = request([], 99n, 3), result = proveTransition(state, req);
  for (const mutate of [
    p => p.selected.shift(),
    p => p.selected.reverse(),
    p => { p.selected[0].id = id(4); },
    p => { p.selected[0].payload = 'cd'.repeat(32); },
    p => p.selected.push(p.selected[0]),
  ]) {
    const proof = copy(result.proof); mutate(proof);
    assert.throws(() => verifyTransition(stateRoot(state), req, proof));
  }
});

test('a valid root alone cannot hide an earlier ready node behind a pruned witness', () => {
  const state = apply(emptyState(context), request(Array.from({ length: 32 }, (_, i) => item(i + 1)))).state;
  const req = request([], 100n, 1), result = proveTransition(state, req);
  const proof = copy(result.proof);
  proof.before.order = replaceFirstNodeWithPruned(proof.before.order, state.order);
  assert.throws(() => verifyTransition(stateRoot(state), req, proof), /incomplete witness/);
});

test('authenticated frontier rejects forged range, count, height, and hash', () => {
  const state = apply(emptyState(context), request(Array.from({ length: 64 }, (_, i) => item(i + 1)))).state;
  const req = request([], 100n, 1), result = proveTransition(state, req);
  for (const mutate of [
    p => { p.hash = 'fe'.repeat(32); },
    p => { p.min = p.min.replace(/^./, p.min[0] === '0' ? '1' : '0'); },
    p => { p.height += 1; },
    p => { p.size += 1; },
  ]) {
    const proof = copy(result.proof);
    const frontier = findPruned(proof.before.order);
    assert.ok(frontier); mutate(frontier);
    assert.throws(() => verifyTransition(stateRoot(state), req, proof));
  }
});

test('caller-bound context, additions, cutoff, limit and predecessor prevent substitution', () => {
  const state = apply(emptyState(context), request([item(1), item(2), item(3)])).state;
  const req = request([item(4, 0)], 99n, 2), result = proveTransition(state, req);
  for (const other of [
    { ...req, context: 'ff'.repeat(32) },
    { ...req, additions: [item(5, 0)] },
    { ...req, cutoff: 0n },
    { ...req, limit: 1 },
  ]) assert.throws(() => verifyTransition(stateRoot(state), other, result.proof));
  assert.throws(() => verifyTransition(stateRoot(emptyState(context)), req, result.proof), /root mismatch/);
});

test('integer bounds, canonical hex and unexpected witness fields are rejected', () => {
  const state = emptyState(context);
  for (const req of [
    request([item(1, -1)]),
    request([item(1, 1n << 64n)]),
    request([{ ...item(1), id: 'FF'.repeat(32) }]),
    request([], -1n),
    request([], 0n, -1),
    request([], 0n, 1.1),
  ]) assert.throws(() => proveTransition(state, req));
  const req = request([item(1)]), proof = proveTransition(state, req).proof;
  assert.throws(() => verifyTransition(stateRoot(state), req, { ...proof, ignored: true }), /unexpected object fields/);
});

test('deterministic differential trials cover rotations, deletions, cutoff and import', () => {
  let seed = 0x1234abcd;
  const random = n => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % n; };
  let state = emptyState(context), reference = [], nextID = 0;
  for (let step = 0; step < 300; step++) {
    const additions = Array.from({ length: random(6) }, () => item(++nextID, random(100)));
    const cutoff = BigInt(random(102)), limit = random(6);
    reference.push(...additions); reference.sort(order);
    const selected = reference.filter(e => e.timestamp < cutoff).slice(0, limit);
    const ids = new Set(selected.map(e => e.id));
    reference = reference.filter(e => !ids.has(e.id));
    const result = apply(state, request(additions, cutoff, limit));
    assert.deepEqual(result.selected, selected);
    assert.deepEqual(entries(result.state), reference);
    state = result.state;
  }
});

test('sparse witness remains smaller than a full 1024-entry state for one consumption', () => {
  const state = apply(emptyState(context), request(Array.from({ length: 1024 }, (_, i) => item(i + 1)))).state;
  const req = request([], 2000n, 1), result = proveTransition(state, req);
  const checked = verifyTransition(stateRoot(state), req, result.proof);
  assert.ok(checked.witnessNodes < 150, `unexpected ${checked.witnessNodes} witness nodes`);
  assert.equal(entries(result.state).length, 1023);
  assert.ok(auditState(state).idHeight <= 16);
});

test('complete drain and later reinsertion are pending-index operations only', () => {
  const start = apply(emptyState(context), request([item(1), item(2)])).state;
  const drained = apply(start, request([], 100n, 2)).state;
  assert.equal(stateRoot(drained), stateRoot(emptyState(context)));
  // An emitted-ID/ticket set in the complete protocol must forbid replay.
  // This subrelation intentionally models the pending index alone.
  const reinserted = apply(drained, request([item(1)])).state;
  assert.equal(entries(reinserted).length, 1);
});
