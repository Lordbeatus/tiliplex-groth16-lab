// Authenticated sparse pending-index transition prototype. Node.js >= 22.
// This is NOT the complete Tiliplex ORDER relation or a SNARK circuit.
import { createHash } from 'node:crypto';

const MAX_SIZE = 0xffff_ffff;
const MAX_HEIGHT = 64;
const MAX_WITNESS_NODES = 1_000_000;
const ZERO = '0'.repeat(64);
const EMPTY = Object.freeze({ hash: ZERO, height: 0, size: 0, min: '', max: '' });
const hash = (...parts) => createHash('sha256').update(Buffer.concat(parts)).digest('hex');
const bytes = hex => Buffer.from(hex, 'hex');
const ascii = value => Buffer.from(value, 'ascii');
const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32BE(value); return b; };
function requireThat(condition, message) { if (!condition) throw new Error(message); }
function hex(value, n, label) {
  requireThat(typeof value === 'string' && new RegExp(`^[0-9a-f]{${n * 2}}$`).test(value), `invalid ${label}`);
  return value;
}
function natural(value, max, label) {
  requireThat(Number.isSafeInteger(value) && value >= 0 && value <= max, `invalid ${label}`);
  return value;
}
function uint64(value, label) {
  requireThat(typeof value === 'bigint' && value >= 0n && value <= 0xffff_ffff_ffff_ffffn, `invalid ${label}`);
  return value;
}
function exactFields(value, names) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), 'object required');
  requireThat(Object.keys(value).sort().join(',') === names.slice().sort().join(','), 'unexpected object fields');
}
const meta = node => node ? node.summary : EMPTY;
function encodeSummary(summary, keyBytes) {
  return Buffer.concat([
    bytes(summary.hash), Buffer.from([summary.height]), u32(summary.size),
    summary.size ? bytes(summary.min) : Buffer.alloc(keyBytes),
    summary.size ? bytes(summary.max) : Buffer.alloc(keyBytes),
  ]);
}
function nodeSummary(kind, key, value, left, right) {
  const keyBytes = kind === 'id' ? 32 : 40;
  const l = meta(left), r = meta(right);
  requireThat(!l.size || l.max < key, 'left search-order violation');
  requireThat(!r.size || key < r.min, 'right search-order violation');
  const size = 1 + l.size + r.size;
  const height = 1 + Math.max(l.height, r.height);
  requireThat(size <= MAX_SIZE && height <= MAX_HEIGHT, 'tree capacity exceeded');
  return {
    hash: hash(ascii(`TiliplexLab/AVL/1/${kind}\0`), bytes(key), bytes(value), encodeSummary(l, keyBytes), encodeSummary(r, keyBytes)),
    height, size, min: l.size ? l.min : key, max: r.size ? r.max : key,
  };
}
function node(kind, key, value, left = null, right = null) {
  return { key, value, left, right, summary: nodeSummary(kind, key, value, left, right) };
}
function access(tree, touched) {
  if (!tree) return null;
  requireThat(!tree.opaque, 'incomplete witness: required node is pruned');
  touched?.add(tree);
  return tree;
}
function rotateRight(kind, top, touched) {
  const pivot = access(top.left, touched);
  requireThat(pivot, 'missing rotation pivot');
  return node(kind, pivot.key, pivot.value, pivot.left, node(kind, top.key, top.value, pivot.right, top.right));
}
function rotateLeft(kind, top, touched) {
  const pivot = access(top.right, touched);
  requireThat(pivot, 'missing rotation pivot');
  return node(kind, pivot.key, pivot.value, node(kind, top.key, top.value, top.left, pivot.left), pivot.right);
}
function balance(kind, top, touched) {
  const delta = meta(top.left).height - meta(top.right).height;
  if (delta > 1) {
    const l = access(top.left, touched);
    if (meta(l.left).height < meta(l.right).height) {
      top = node(kind, top.key, top.value, rotateLeft(kind, l, touched), top.right);
    }
    return rotateRight(kind, top, touched);
  }
  if (delta < -1) {
    const r = access(top.right, touched);
    if (meta(r.right).height < meta(r.left).height) {
      top = node(kind, top.key, top.value, top.left, rotateRight(kind, r, touched));
    }
    return rotateLeft(kind, top, touched);
  }
  return top;
}
function lookup(tree, key, touched) {
  while (tree) {
    tree = access(tree, touched);
    if (tree.key === key) return tree.value;
    tree = key < tree.key ? tree.left : tree.right;
  }
  return null;
}
function insert(kind, tree, key, value, touched) {
  if (!tree) return node(kind, key, value);
  tree = access(tree, touched);
  requireThat(key !== tree.key, 'duplicate key');
  return balance(kind, key < tree.key
    ? node(kind, tree.key, tree.value, insert(kind, tree.left, key, value, touched), tree.right)
    : node(kind, tree.key, tree.value, tree.left, insert(kind, tree.right, key, value, touched)), touched);
}
function remove(kind, tree, key, touched) {
  requireThat(tree, 'missing removal key');
  tree = access(tree, touched);
  if (key < tree.key) return balance(kind, node(kind, tree.key, tree.value, remove(kind, tree.left, key, touched), tree.right), touched);
  if (key > tree.key) return balance(kind, node(kind, tree.key, tree.value, tree.left, remove(kind, tree.right, key, touched)), touched);
  if (!tree.left) return tree.right;
  if (!tree.right) return tree.left;
  let successor = access(tree.right, touched);
  while (successor.left) successor = access(successor.left, touched);
  return balance(kind, node(kind, successor.key, successor.value, tree.left, remove(kind, tree.right, successor.key, touched)), touched);
}
function priorityKey(entry) { return entry.timestamp.toString(16).padStart(16, '0') + entry.id; }
function idValue(entry) { return entry.timestamp.toString(16).padStart(16, '0') + entry.payload; }
function unpack(key, payload) { return { id: key.slice(16), timestamp: BigInt(`0x${key.slice(0, 16)}`), payload }; }
function entry(value) {
  exactFields(value, ['id', 'timestamp', 'payload']);
  return { id: hex(value.id, 32, 'identifier'), timestamp: uint64(value.timestamp, 'timestamp'), payload: hex(value.payload, 32, 'payload commitment') };
}
function request(value) {
  exactFields(value, ['context', 'additions', 'cutoff', 'limit']);
  requireThat(Array.isArray(value.additions) && value.additions.length <= 1_000_000, 'invalid additions');
  return {
    context: hex(value.context, 32, 'context'), additions: value.additions.map(entry),
    cutoff: uint64(value.cutoff, 'cutoff'), limit: natural(value.limit, MAX_SIZE, 'limit'),
  };
}
function collectPrefix(tree, cutoff, limit, touched, selected = []) {
  if (!tree || selected.length >= limit) return selected;
  // A pruned subtree's authenticated minimum can establish that the entire
  // subtree lies outside the strict cutoff; no leaf disclosure is needed.
  if (BigInt(`0x${meta(tree).min.slice(0, 16)}`) >= cutoff) return selected;
  tree = access(tree, touched);
  collectPrefix(tree.left, cutoff, limit, touched, selected);
  if (selected.length >= limit) return selected;
  const e = unpack(tree.key, tree.value);
  if (e.timestamp >= cutoff) return selected;
  selected.push(e);
  collectPrefix(tree.right, cutoff, limit, touched, selected);
  return selected;
}
function advance(state, req, touched) {
  requireThat(state.context === req.context, 'context mismatch');
  let ids = state.ids, order = state.order;
  requireThat(meta(ids).size === meta(order).size, 'index count mismatch');
  for (const e of req.additions) {
    requireThat(lookup(ids, e.id, touched) === null, 'identifier already pending');
    ids = insert('id', ids, e.id, idValue(e), touched);
    order = insert('order', order, priorityKey(e), e.payload, touched);
  }
  const selected = collectPrefix(order, req.cutoff, req.limit, touched);
  for (const e of selected) {
    requireThat(lookup(ids, e.id, touched) === idValue(e), 'paired-index value mismatch');
    requireThat(lookup(order, priorityKey(e), touched) === e.payload, 'priority value mismatch');
    ids = remove('id', ids, e.id, touched);
    order = remove('order', order, priorityKey(e), touched);
  }
  requireThat(meta(ids).size === meta(order).size, 'successor index count mismatch');
  return { state: { context: state.context, ids, order }, selected };
}

/** Trusted initialization: the two indexes start empty together. */
export function emptyState(context = ZERO) { return { context: hex(context, 32, 'context'), ids: null, order: null }; }

/** Binds BOTH index root summaries, including their heights and key ranges. */
export function stateRoot(state) {
  return hash(ascii('TiliplexLab/PendingPair/1\0'), bytes(hex(state.context, 32, 'context')),
    encodeSummary(meta(state.ids), 32), encodeSummary(meta(state.order), 40));
}
function partial(tree, touched) {
  if (!tree) return null;
  if (!touched.has(tree)) return { type: 'pruned', ...tree.summary };
  return { type: 'node', key: tree.key, value: tree.value, left: partial(tree.left, touched), right: partial(tree.right, touched) };
}
function summaryFromProof(value, kind) {
  exactFields(value, ['type', 'hash', 'height', 'size', 'min', 'max']);
  const keyBytes = kind === 'id' ? 32 : 40;
  const result = {
    hash: hex(value.hash, 32, 'subtree hash'), height: natural(value.height, MAX_HEIGHT, 'height'),
    size: natural(value.size, MAX_SIZE, 'subtree count'),
    min: hex(value.min, keyBytes, 'minimum key'), max: hex(value.max, keyBytes, 'maximum key'),
  };
  requireThat(result.size > 0 && result.height > 0 && result.height <= result.size, 'noncanonical pruned subtree');
  requireThat(result.min <= result.max, 'invalid subtree range');
  return result;
}
function expand(value, kind, budget, depth = 0) {
  if (value === null) return null;
  requireThat(depth < MAX_HEIGHT, 'witness depth exceeded');
  requireThat(++budget.nodes <= MAX_WITNESS_NODES, 'witness node budget exceeded');
  requireThat(value && typeof value === 'object', 'invalid witness node');
  if (value.type === 'pruned') return { opaque: true, summary: summaryFromProof(value, kind) };
  exactFields(value, ['type', 'key', 'value', 'left', 'right']);
  requireThat(value.type === 'node', 'invalid witness node type');
  const keyBytes = kind === 'id' ? 32 : 40;
  const valueBytes = kind === 'id' ? 40 : 32;
  const left = expand(value.left, kind, budget, depth + 1), right = expand(value.right, kind, budget, depth + 1);
  requireThat(Math.abs(meta(left).height - meta(right).height) <= 1, 'invalid AVL witness');
  return node(kind, hex(value.key, keyBytes, 'node key'), hex(value.value, valueBytes, 'node value'), left, right);
}
const serializedEntry = e => ({ id: e.id, timestamp: e.timestamp.toString(), payload: e.payload });

/**
 * Produce a transition witness from a complete local state. The request's
 * additions/cutoff/limit must be separately authorized by the complete protocol.
 */
export function proveTransition(state, suppliedRequest) {
  const req = request(suppliedRequest);
  const touched = new Set();
  const result = advance(state, req, touched);
  const proof = {
    version: 1,
    before: { ids: partial(state.ids, touched), order: partial(state.order, touched) },
    afterRoot: stateRoot(result.state), selected: result.selected.map(serializedEntry),
  };
  return { ...result, proof, beforeRoot: stateRoot(state) };
}

/**
 * Verify against an EXTERNALLY supplied request and previously accepted root.
 * Returns the exact selected entries and successor root, or throws.
 */
export function verifyTransition(expectedBeforeRoot, suppliedRequest, proof) {
  const req = request(suppliedRequest);
  hex(expectedBeforeRoot, 32, 'expected root');
  exactFields(proof, ['version', 'before', 'afterRoot', 'selected']);
  requireThat(proof.version === 1, 'unsupported witness version');
  exactFields(proof.before, ['ids', 'order']);
  requireThat(Array.isArray(proof.selected) && proof.selected.length <= req.limit, 'invalid selected list');
  const budget = { nodes: 0 };
  const before = { context: req.context, ids: expand(proof.before.ids, 'id', budget), order: expand(proof.before.order, 'order', budget) };
  requireThat(stateRoot(before) === expectedBeforeRoot, 'predecessor root mismatch');
  const result = advance(before, req);
  const afterRoot = stateRoot(result.state);
  requireThat(afterRoot === hex(proof.afterRoot, 32, 'successor root'), 'successor root mismatch');
  requireThat(JSON.stringify(result.selected.map(serializedEntry)) === JSON.stringify(proof.selected), 'selected prefix mismatch');
  return { afterRoot, selected: result.selected, witnessNodes: budget.nodes };
}

/** Full-state reference view; intentionally not usable on pruned witnesses. */
export function entries(state) {
  const out = [];
  const walk = tree => {
    if (!tree) return;
    tree = access(tree);
    walk(tree.left); out.push(unpack(tree.key, tree.value)); walk(tree.right);
  };
  walk(state.order);
  return out;
}

/** Diagnostic complete-state check for the producer's stored indexes. */
export function auditState(state) {
  const values = entries(state);
  requireThat(meta(state.ids).size === values.length, 'index size mismatch');
  for (const e of values) requireThat(lookup(state.ids, e.id) === idValue(e), 'index bijection violated');
  const audit = (tree, kind) => {
    if (!tree) return;
    tree = access(tree);
    audit(tree.left, kind); audit(tree.right, kind);
    requireThat(Math.abs(meta(tree.left).height - meta(tree.right).height) <= 1, 'AVL balance violated');
    requireThat(JSON.stringify(nodeSummary(kind, tree.key, tree.value, tree.left, tree.right)) === JSON.stringify(tree.summary), 'stored summary mismatch');
  };
  audit(state.ids, 'id'); audit(state.order, 'order');
  return { count: values.length, idHeight: meta(state.ids).height, orderHeight: meta(state.order).height, root: stateRoot(state) };
}
