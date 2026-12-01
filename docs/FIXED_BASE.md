# Fixed-base candidate — lab 0.5.0

This is a verifier implementation change. It reuses the existing circuit IDs, Groth16 verification keys, and all fixture bytes. Do not run `prepare:lab` or `prepare:digest` for this upgrade. There is no new Powers of Tau, circuit compilation, key generation, or proof generation.

## What changed

`three-term` remains the control. `three-term-fixed` changes its public-input accumulator calculation from the library's general `multiExpAffine` call to fixed, positional base-16 lookup tables over the already-validated verification-key IC points. The lookup construction and per-call additions use the existing pinned WASM G1 operations; the lab does not replace the production curve arithmetic. Both modes retain the same decoder, complete-header hashing/binding, curve/subgroup/identity checks, three-term pairing equation, and fixed target/G2 preparation. Every changing public scalar and proof is still processed; repeated proof outcomes are never cached.

The two-field digest statement has two 128-bit scalars. Its tables occupy 138,240 bytes (135 KiB) of raw Jacobian lookup buffers, excluding JS objects, base/identity buffers, engine memory, and other verifier data. Generic 1/16/32/64/128-field workloads use 255-bit scalar support and larger tables. A 24 MiB lookup-buffer bound is checked before construction. Initialization time and memory are costs of this optimization, not free resources. Digit-dependent lookup timing concerns public values only; this helper must not be repurposed for secret scalars.

## Why the accumulator is identical

For a canonical scalar s with b bits, write s = sum_j d_j 16^j, where each digit is 0 through 15 and there are ceil(b/4) positions. Table entry T[i,j,k] is [k * 16^j] IC[i+1]. Initialization starts from IC[i+1], constructs each row by repeated addition, and advances the position's base by four doublings. Induction establishes every table entry. Each evaluation starts from the group identity and adds the selected entries. Therefore its sum is sum_i [s_i] IC[i+1], exactly the original MSM. Adding IC[0] gives the same X in the unchanged Groth16 pairing equation. Digit zero contributes the identity; X itself may legitimately be the identity. Proof/key identities remain rejected.

For count 2, the complete-header digest binding runs before evaluation and forces both public scalars into the 128-bit range. The table helper separately enforces that range, the canonical field range, scalar type, and count. Other counts retain the whole canonical scalar field. Scalars are not reduced to fit the table. Table buffers are privately owned, built from cloned validated key points, and are not exposed in the metadata or returned accumulator.

This algebraic argument assumes correct group operations and correct implementation of the stated loops. Tests supply additional implementation evidence, not a new proof of Groth16 soundness.

## Tests and what they establish

Local tests run the production table algorithm against independent test-only affine arithmetic on actual BLS12-381 G1 points. They establish on-curve/subgroup properties of the test base, compare with bit-by-bit double/add, exercise 128-bit digit boundaries, high 255-bit scalars, FR-1, zero accumulators, affine/projective representations, cloned inputs, repeated uncached calls, scalar/count rejection and the memory bound. They do not exercise installed ffjavascript or Groth16 pairings. All other local logic/UI/export tests remain.

The host `build:verifier` gate additionally compares tables with the installed library's general MSM on 14 coefficient vectors per fixture size, including zero, digit/carry boundaries, full range, and eight changing coefficient vectors; repeated evaluations are also checked. It checks actual valid and invalid proofs, baseline agreement, changed public positions, mixed A/B/C, malformed/wrong/mutable caller keys, G2 subgroup fixtures, and constructed real-pairing edge cases. All old modes remain in the gate. It also profiles the old and new digest modes on the host, clearly separated from phone measurements. Any disagreement blocks bundling. Browser mode/build version 7 must match the generated manifest.

The authoring environment cannot install the pinned crypto packages (HTTP 403), so its independent G1 tests are the local arithmetic evidence. The actual installed-library/proof gate must pass in the existing host project before serving this candidate. No fixed-base phone speedup has been measured yet.

## Upgrade and measure

Extract the 0.5.0 archive separately. Run its `tools/upgrade-verifier.mjs` with the existing prepared project directory as its argument. The updater copies source files and invokes the full crypto build gate once. It preserves `.build`, fixture/key files, package lock and installed dependencies; no dependency version changed. Run `npm run serve` after that gate passes and use the existing HTTPS tunnel.

On the same iPhone/browser, choose **Three-term + fixed-base tables**, **2 public inputs**, **40 checks/s**, **300 seconds**. Keep the page visible and export JSON. The existing completed digest control (mean 11.1549 ms, p99 13.10 ms, 12,000/12,000 checks, zero missed deadlines) is already useful comparison evidence; no extra pre-upgrade baseline is required. Both modes now use exactly the same circuit/key/fixtures. If a small difference is comparable to device/run variation, a matched comparison or reverse-order pair can resolve that uncertainty later.

Compare publicInputMsmMs, sustained mean/p99, completion, deadline misses, backlog, initialization and table metadata. Diagnostic stage profiles are short separate instrumented passes, not an exact decomposition of sustained timings. Sixteen proofs cycle; this is not a stream of unique live proofs. No minimum speedup is promised. The fixed-base path targets only the MSM component; pairing and point checks remain.

## These tests ARE evidence

The 0.4.6 iPhone export establishes that the specified two-field verifier completed 12,000 scheduled proof checks at 40/s over five minutes with zero reported deadline misses in that run. That is direct evidence of implementation correctness on tested cases and sustained service at that load, along with measured verification-time distribution. It is not a maximum-capacity measurement, a universal security proof, a CPU/battery measurement, or a measurement of transaction execution, data availability, consensus, or end-to-end finality. A proof may eventually certify many transactions, but this hash-only lab circuit does not execute them. Precise scope makes the evidence usable; it does not make it worthless.

Joint ORDER/EXEC circuits, reduced proof frequency, and binary/event-driven operation are not implemented by this update.
