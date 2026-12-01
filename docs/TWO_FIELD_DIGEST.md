# Two-field digest recovery — lab 0.4.6, circuit v2

The user’s 0.4.4 Windows run compiled 63,106 constraints, completed degree-17 Powers of Tau preparation (over 1,350 seconds), and generated a circuit key. Its first fullProve returned, but the public outputs disagreed with native SHA-256. No corrected digest fixtures were published. The wrapper unnecessarily reversed every 32-bit output word. Version 0.4.5 removes that reversal, changes the circuit identifier to `tiliplex.lab.header-sha256-64.v2`, and generates a separate key in `.build/digest-two-v2`. The old circuit-specific key is not reusable for the corrected circuit.

The lab header is exactly 64 bytes: two 32-byte root fields. Its semantics are not checked. The circuit range-checks every byte, hashes all 512 header bits (with SHA padding), and exposes the first and last 128 digest bits as exact, big-endian scalar-field values. The browser still receives and independently hashes the complete header inside every timed verification call. This is a synthetic hash-binding circuit, not an ORDER/EXEC transition circuit or transaction-throughput test.

## Recovery without repeating the long preparation

Keep the existing project, all five `inputs-*.json` fixtures, its manifest, installed packages, package lock, and especially `.build/digest-two-v1/pot-final.ptau`. Extract the new archive to a separate location. Run the new archive’s `tools/recover-installed.mjs` with the existing project directory as its only argument. It checks the source version and presence of saved parameters before copying source folders; it never copies over `.build`, fixtures, or vendor artifacts. No dependency reinstall is needed.

Version 0.4.5 passed all three real host witness checks in 4.9 seconds after an 8.2-second compile. The old launcher then redundantly started a second compiler; that run stalled at WASM output for at least 390 seconds. Stop the old process with Ctrl+C before recovering. Do not delete its build directory.

The 0.4.6 recovery launcher invokes `prepare:digest --reuse-ptau --resume-preflight` exactly once. It matches R1CS and WASM hashes against the successful preflight checkpoint; matching artifacts skip compilation. Legacy 0.4.5 checkpoints have no source hash, so migration requires the explicit `--resume-preflight` flag and always repeats native witness/constraint checks before proceeding. New checkpoints additionally bind the staged source digest and artifact directory. If the second compiler changed or truncated an output, a single compile runs in a fresh, unique directory without overwriting old artifacts. The observed cause of the second compiler hang is unknown; avoiding duplicate compilation and existing output paths addresses the workflow problem, not a proven general Circom fix.

Before any parameter or key work, the generator runs witness preflight using the selected compiled artifacts. It calculates witnesses for zero, ascending-byte, and all-255 headers, compares their public outputs against independent native SHA-256, and checks each witness against the R1CS. It exits without parameter or key generation if any check fails. Passing preflight is not a SNARK soundness proof.

Within that same process, only after preflight passes, the generator validates the saved file’s structure, BLS curve and capacity, and runs snarkjs’s cryptographic Powers of Tau verification. It does NOT run new/contribute/prepare phase2 on the saved parameters. Verification itself still costs time. It then creates and verifies a NEW circuit-specific development key and generates 16 proofs, checking the native digest and snarkjs verifier for each. No elapsed-time promise is made for these remaining steps.

`--reuse-ptau` refuses missing or invalid parameters rather than silently generating new ones. The saved v1 parameters and key are not overwritten. Circuit/key fingerprint markers and per-proof checkpoints permit reuse of completed v2 work on a retry; cached proof packets are reverified. Files in `.build` contain disposable development material and are never published as production ceremony parameters.

For a fresh parameter run, `npm run prepare:digest` uses a power derived from the compiled constraint count plus public wires. With the reported circuit size this is 16, rather than the unnecessary 17 in earlier scripts. The reuse path keeps the already-completed larger parameter file.

After all 16 corrected proofs pass, the full build gate checks all old and new fixtures across the reference, four-term, and three-term modes. It publishes a content-hashed `digest-two-v2-*.json`, a new manifest entry, and a version-6 browser bundle. A failed build restores the original manifest. The two-field phone test should not run until this gate passes.

## Evidence and limits

The authoring environment’s package installation still returns HTTP 403. It has not executed the real SHA circuit, BLS key generation, or proofs. Its dependency-free tests cover native digest vectors, rejection of word-reversed outputs, preflight failure control, nested include rewriting, and parameter-file parsing/curve/capacity checks using synthetic binary fixtures. These do not establish installed API compatibility or actual BLS correctness. The user’s 0.4.5 host-side witness preflight passed all three vectors and their constraint checks. Circuit v2 full proofs and the full build gate are still pending.

Reports: `results/digest-preflight.json`, `results/digest-generation.json`, and `results/verifier-build-checks.json`. Proof timing is separate from setup. The old 64-input verifier measurements remain separate controls; no digest speedup or TPS result has been measured.
