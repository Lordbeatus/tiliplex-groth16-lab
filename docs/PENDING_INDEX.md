# Sparse pending-index transition

`producer/sparse-order.mjs` implements one subrelation, independent of the Groth16 harness. It is a reference implementation of authenticated pending-set maintenance and exact-prefix consumption. The word `proveTransition` means constructing a transparent hash-tree witness, not generating a zero-knowledge proof.

## State and request

State is `(context, ids, order)`:

- `ids`: AVL tree keyed by a 32-byte identifier, storing its 8-byte timestamp and 32-byte payload commitment.
- `order`: AVL tree keyed by `(timestamp, identifier)` using fixed-width big-endian byte order, storing the payload commitment.
- The accepted root hashes the context and both complete root summaries together.

Every child summary contains a hash, height, count, minimum and maximum key. A parent's hash authenticates both summaries. All encodings have fixed widths and domain tags. Both trees start empty and are updated atomically. This initialization/induction condition is essential: accepting two unrelated externally supplied roots is not sufficient to establish their bijection.

A caller supplies `context`, an ordered array of additions, a strict timestamp cutoff, and a maximum selected count. The verifier must receive these from the surrounding authorized protocol; the prover cannot be allowed to choose an easier request. Identifiers and commitments use canonical lowercase hex. Timestamps are unsigned 64-bit BigInts. Tree counts are bounded by 2^32-1 and witness expansion by one million nodes. These finite bounds are resource limits, not a claim of infinite history or execution.

## Operation

1. Reject an addition if its identifier is already pending, including an identifier inserted earlier in the same request.
2. Insert each addition into both indexes.
3. Select the first `limit` records with timestamp strictly below `cutoff`, in `(timestamp, identifier)` order. Select fewer if the eligible set is smaller.
4. Check the matching entry in both indexes and remove each selected record from both.
5. Return the exact selected records and successor paired root.

A selected record can have been admitted in this same request. Import order is part of deterministic tree construction, though it does not alter the mathematical minimum-prefix rule. Different import orders may yield different AVL shapes and therefore different roots.

## Witness and verifier

The producer tracks accessed old nodes while executing the transition. Untouched old subtrees become authenticated summaries; accessed nodes are opened recursively. The verifier:

1. Checks structure, canonical encodings, depth/node bounds, local search order and opened-node AVL balance.
2. Reconstructs the paired predecessor root and matches an externally accepted root.
3. Repeats the same transition. An attempt to access a pruned node fails.
4. Recomputes the successor root and compares the exact serialized selected list.

A pruned subtree can be skipped only when the authenticated minimum proves it is beyond the cutoff, or the requested count is already filled. A producer cannot claim an earlier eligible record does not exist merely by withholding the corresponding path. Missing paths cause rejection, which preserves safety but cannot guarantee that an uncooperative producer supplies a live proposal.

## Mathematical claim and scope

Conditioned on collision resistance, a root accepted from empty initialization through this transition rule binds the paired state. Verification accepts only the specified prefix and successor state. The argument is by commitment binding, deterministic replay, and induction over updates; it is written in `mathematical_note.tex`. This is a pen-and-paper argument for the abstract relation, not a Lean proof of the JavaScript implementation.

Let `n` be the pending size, `i` the additions and `k` the selected count. AVL height is O(log(n+i+1)). Inserts and removals touch O((i+k) log(n+i+1)) nodes; prefix traversal adds O(k+log(n+i+1)) in the general case. A conservative bound for producer work and the sparse witness is O((i+k+1) log(n+i+2)). Hash operations use fixed-width records. The producer still stores O(n) state. The current implementation does not optimize multi-key changes into a batched range algorithm and does not claim constant proving cost.

## Limits that the surrounding protocol must close

The input root is trusted only because it was authenticated from a valid genesis/checkpoint and accepted transitions. This module does not validate arbitrary imported snapshots. Admissions must independently establish transaction authorization, duplicate/replay rules outside the pending set, timestamp-observer certificates, availability and resource limits. Re-inserting an already consumed identifier succeeds here by design; the complete protocol's emitted-ID/ticket mechanism must reject replay. Payload commitments do not execute transactions.

The new root domain is `TiliplexLab/PendingPair/1`, with separate AVL tree tags. The paper's previous vector commitments are not equal to these roots. Integration requires an explicit versioned format change or a proven refinement and a matching circuit. Small proof verification does not imply that this SHA-256 relation will be cheap to prove.
