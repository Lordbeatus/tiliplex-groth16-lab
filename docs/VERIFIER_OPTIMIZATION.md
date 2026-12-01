# Historical three-term prepared-verifier comparison, version 0.3.1

This historical note records the original 0.3.1 rollout. Later phone exports exercised three-term and digest-v2 verification successfully. Current status, fixed-base changes, and measured evidence are in `FIXED_BASE.md`, `TWO_FIELD_DIGEST.md`, and `RECORDED_RESULTS.md`; statements below about pending work describe that earlier release.

## What changed

Version 0.3.0 failed the actual Windows build gate at `three-term`, input 0. Version 0.3.1 makes the raw G1/G2 preparation boundary explicitly Jacobian, adds an initialization equality check between the raw prepared path and the high-level pairing, and reports underlying adapter errors when an algebraic case fails. The local model now distinguishes point representations; its earlier representation-free abstraction could not detect this class of error. The suspected cause is not confirmed until the corrected real-crypto gate passes.

`prepared` and `prepared-single` preserve the version-0.2 four-term computation. New `three-term` and `three-term-single` modes reuse the same strict decoder, noble subgroup checks, WASM point validation, and public-input MSM. They change only the pairing path and key preparation. No circuit, verification key, proof fixture, transaction encoding, or trusted-setup change is needed.

For a validated key the new mode computes e(alpha,beta) once, and prepares -gamma and -delta once. Each call computes X = IC_0 + sum(s_i IC_i) from the canonical public scalars. It combines the Miller-loop outputs for (A,B), (X,-gamma), (C,-delta), performs ONE final exponentiation, and compares the result with the fixed target. When X=0, its term is the multiplicative identity; this does not permit identity proof or key points.

The implementation is `src/prepared-pairing.mjs`, invoked by `src/crypto.mjs`. It uses the curve's public `pairing`, `prepareG1`, `prepareG2`, `millerLoop`, `finalExponentiation`, and target-field operations. An unavailable API fails initialization. The fixed pairing/preparations belong to a cloned validated key. Proof packets cannot supply or replace the target. All changing proof data and all public-input-dependent arithmetic are recomputed.

## Algebraic equivalence

The existing verifier checks

    e(-A,B) e(X,gamma) e(C,delta) e(alpha,beta) = 1.

Bilinearity and inverses make that equivalent to

    e(A,B) e(X,-gamma) e(C,-delta) = e(alpha,beta).

Final exponentiation is multiplicative, so reducing the product of three Miller outputs once gives the product of the three reduced pairings. Caching the fixed target and fixed G2 preparations changes no term. This argument assumes that the library implements those operations correctly and that the surrounding protocol authenticates the verification key. Tests do not replace those assumptions or prove SNARK soundness.

## Scheduling is explicit

The new public-API Miller loops execute sequentially in the verifier worker. The existing four-term `pairingEq` delegates scheduling to the library. In both default modes, the public-input MSM still uses the default engine; in both `*-single` modes it uses the private single-thread engine. Accordingly a default-mode before/after comparison measures the implemented adapters as a whole, including this scheduling difference; it does not isolate term count alone. Fewer pairing terms are not a speedup guarantee. The single-thread variants provide an additional matched-engine comparison if needed, not a requirement to repeat every earlier phone run.

The browser's reference-correctness preflight also initializes the shared baseline engine. A single-thread test is consequently not a measurement of an isolated single-engine memory footprint. The new backend exports `pairingTerms`, `fixedTargetPairing`, `negativeGammaPrepared`, `negativeDeltaPrepared`, `preparedPairingBytes`, and `millerLoopSchedule` in `preparation`.

## Required real-crypto build gate

`npm run build:verifier` retains all five existing fixture files and checks every count (1,16,32,64,128) before publishing a bundle. For every mode it checks actual valid proofs plus malformed JSON/shape, scalar range/canonical encoding, input count, curve/scheme, G1/G2 off-curve/identity/wrong-subgroup, and mismatched-proof cases. Each candidate is also compared to the original verifier on this case set, changes at every public-input position, and mixed A/B/C components. Any disagreement blocks the build.

Additional host gates check malformed keys, sign-changed valid key points (alpha, beta, gamma, delta, IC_0), and mutation of the caller's key after preparation. Constructed real BLS pairing equations cover X=0, other public accumulators, and changed C. These algebraic equations are explicitly not circuit-generated proofs. A G2 wrong-subgroup fixture is checked independently for its curve equation and nonzero [FR] multiple before it is used as a rejection test.

The report is `results/verifier-build-checks.json`; `test:crypto` repeats the same gate. Browser runs repeat the selected mode's proof correctness and reference comparisons, but not the entire host key suite. The build manifest and imported module must both identify version 4. A cache-busting bundle URL and an exported code-version check prevent silently running the old module with the new menu.

## What has actually run

The authoring environment rejects npm package downloads with HTTP 403. Therefore the new mode has not been executed here with real BLS arithmetic, and no new phone timing is claimed. `results/local-checks.json` records dependency-free logic and algebra-model tests. Their small bilinear exponent model checks signs, the nontrivial final exponent, zero accumulators, key isolation, fixed preparation, and repeated noncached evaluations; it does not exercise ffjavascript or noble. The user's host must pass the real-crypto gate above before serving this candidate.

Historical user evidence for the old code includes an iPhone 16e/Brave prepared run at 64 inputs and 40 checks/s for 120 seconds, mean 13.241 ms. New user exports include a completed 300-second run with 12,000 checks, mean 16.090 ms, p99 20.50 ms and 75 individual deadline misses. The other 300-second run ended 50 checks short; the user reports closing the browser. All those exports identify the old four-term equation and the same crypto-bundle/fixture hashes. They are controls, not new-mode measurements. The different run duration and uncontrolled device conditions do not establish a regression.

## Phone comparison

Use the same iPhone, browser, 64 inputs, 40 checks/s, and 300-second duration for `prepared` and `three-term`. Keep device/charging/Low Power Mode and competing work as consistent as practical. Export both JSONs and retain the old completed five-minute result. No additional standalone baseline is required before installing this update. If a small improvement is comparable to run variation, a reverse-order pair can resolve that particular uncertainty.

Compare mean/p50/p95/p99/max, finished checks, deadline misses, backlog, initialization, and `stageProfile`. The profile is a separate short instrumented pass, not a decomposition of the sustained mean. Initialization includes loading and key preparation; it is excluded from the per-check timer. The measured loop includes parsing, proof checks, MSM, and pairing completion. Sixteen distinct fixtures cycle without caching verification outcomes; a live diverse proof stream can behave differently.

At 40 checks/s, the illustrative 250 ms/s elapsed-service proxy requires at most 6.25 ms/check before other work. Elapsed timers are not CPU or battery measurement. The two-public-field circuit and PIPELINE protocol remain separate, unimplemented changes. No TPS, finality, producer, or full-validator qualification follows from this verifier experiment.

## Upstream references

- snarkjs 0.7.6: https://github.com/iden3/snarkjs/tree/v0.7.6
- ffjavascript 0.3.1, the pinned snarkjs arithmetic dependency: https://www.npmjs.com/package/ffjavascript/v/0.3.1
- Groth16 prepared-verifier structure: https://github.com/arkworks-rs/groth16/blob/master/src/verifier.rs

The host gate is required to confirm the installed API and arithmetic. snarkjs/ffjavascript are GPL-3.0; generated bundles retain upstream legal comments and licenses. This lab is not a new pairing implementation.
