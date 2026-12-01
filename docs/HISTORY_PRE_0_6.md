# Tiliplex Groth16 qualification lab

**Fixed-base verifier update (0.5.0):** Use `docs/FIXED_BASE.md` and the new `tools/upgrade-verifier.mjs` updater. This update reuses the existing keys and proof fixtures and runs the real-crypto gate before bundling. **Do not run `prepare:lab`, `prepare:digest`, or the historical recovery launcher for this update.** The new `three-term-fixed` mode is separate from the existing `three-term` control; no fixed-base phone speedup has been measured yet. The completed 0.4.6 phone control averaged 11.1549 ms at 40 checks/s for five minutes with all 12,000 checks completed and zero reported deadline misses. These are real measurements of that verifier workload, not full-chain TPS.

This package implements a browser verification workload, reproducible proof-generation commands, and a sparse authenticated pending-transaction index. It is research code, not a deployed Tiliplex validator. Start with `results/qualification-status.json` for exactly what has and has not run.

## Historical version 0.3.1: three-term prepared pairing

Version 0.3.0 failed the user's real-crypto gate on the first three-term algebraic case. This patch explicitly converts every raw-preparation input to Jacobian form and cross-checks the prepared alpha/beta Miller path against the library's high-level pairing during initialization. This addresses a suspected point-buffer format mismatch; subsequent user phone exports have exercised the corrected three-term path successfully. No failed check has been removed or relaxed.

This release implements a new `three-term` verifier alongside the existing `prepared` four-term control. It precomputes the fixed target pairing and negative gamma/delta G2 preparations, then combines three Miller-loop outputs and performs one final exponentiation. All canonical encoding, input-count, curve, subgroup and nonidentity proof/key checks remain. Public-input-dependent work and verification results are not cached. This is a verifier implementation change; it uses the same circuits, keys and proofs.

**Upgrade your existing successful installation.** Stop the server, extract this archive somewhere else, then copy its `src`, `tools`, `tests`, and `web` folders plus `package.json` into the existing lab folder. Keep your existing `fixtures`, `vendor`, `.build`, `node_modules`, and `package-lock.json`. Do not delete files from those retained folders and do not run `prepare:lab` for this update. No dependency versions changed. In PowerShell, run:

```powershell
npm run build:verifier
if ($LASTEXITCODE -ne 0) { throw 'Verifier checks or build failed; stop here.' }
npm run serve
```

The build runs the actual valid/invalid proof, reference-agreement, key-isolation and pairing-edge tests before publishing the new bundle. It retains every proof-fixture byte and hash. If a dependency/API or correctness check fails, it stops; do not bypass it. The build report is `results/verifier-build-checks.json`. A missing manifest with all five old fixture files can instead use `npm run recover:fixtures`, which also runs the build gate.

Leave the server window open. In a second PowerShell window, use the existing tunnel command:

```powershell
cloudflared tunnel --url http://127.0.0.1:8081
```

Open the newly printed HTTPS hostname plus `/web/` on the phone. The footer must read **Lab 0.3.1 · Three-term comparison**. Compare **Prepared key · existing four-term** with **Three-term prepared · new** at the same 64 public inputs, 40 checks/s, and 300 seconds. Export both JSONs. Your already completed five-minute control run remains useful; no additional standalone baseline is required before this update. The new run should report `fourPairEquation: false`, `pairingTerms: 3`, and `fixedTargetPairing: true`.

**Validation boundary:** the authoring environment cannot fetch the pinned npm packages (HTTP 403), so the new real-crypto gate and iPhone candidate have not run here. Local algebra-model/logic tests are separate from that gate. No new performance number is claimed. The new public-API Miller loops are sequential; the existing default four-term path uses library-managed scheduling. Both single-thread variants are provided to investigate this difference. Fewer algebraic terms do not guarantee a faster run. See `docs/VERIFIER_OPTIMIZATION.md`.

## Windows `circom2` timeout fix

The old `prepare:lab` wrapper stopped **every** child command after 600,000 ms. On Windows, a slow `circom2` WebAssembly output step could therefore raise `spawnSync ... ETIMEDOUT` after successfully writing `circuit.r1cs` and `circuit.sym`. This release runs child tools without that arbitrary limit and prints a status line every 30 seconds with the stage name and elapsed time. It does not make Circom faster. If compilation genuinely stalls, use Ctrl+C and note the last stage and duration.

**If Circom prints R1CS and symbols but remains silent on WASM for minutes, stop the run.** The timeout was a symptom, not proof that compilation would eventually finish. The failed run removed `fixtures/manifest.json` at startup but had not reached the code that rewrites the five `inputs-*.json` proof fixtures. If those files survived from an earlier complete run, replace `tools/recover-fixtures.mjs` and `package.json` from this release and run `npm run recover:fixtures` rather than compiling again. It checks that all five sets and 16 proofs per set exist, records their current hashes, then runs the full real-crypto valid/invalid checks and rebuilds the bundle. It will refuse to create a ready manifest if a set or a check fails. Without the old manifest, the recomputed file hashes cannot prove the files are identical to the original run; compare the printed hashes with any saved manifest or export you have. No proof is fabricated.

If the five fixture files are missing, restore the complete `fixtures` folder from a copy that finished `prepare:lab`, then run `npm run build:verifier`. If neither is available, a real working compiler or witness generator is still necessary; the recovery command cannot supply one. Restarting the server or Cloudflare tunnel does not fix the compiler stall. After a successful `recover:fixtures` or `build:verifier`, run `npm run test:crypto`, then `npm run serve`.


## Worker startup diagnostics update

The prior worker-diagnostics update is retained. A bootstrap failure triggers checks for missing files, wrong content types or tunnel HTML responses. Export the failed run JSON to preserve those checks. HEAD failures alone do not prove why a browser runtime failed. Version 0.3.1 additionally changes the cryptographic bundle, so follow the full upgrade instructions above, including `build:verifier`.

## Historical 0.2 upgrade

Stop the local server. Copy the updated `src`, `web`, `tools`, `tests` and `package.json` into your existing project, replacing their older versions. Keep your existing `fixtures`, `vendor`, `node_modules`, `package-lock.json` and `.build` directories/files. No dependencies were changed. Then run each command separately:

```sh
npm run build:verifier
npm run serve
```

Do not regenerate fixtures for this comparison. The build checks the candidate backends against the original verifier and then updates the browser bundle, retaining all proof-fixture hashes. Stop if the build reports an error. A fresh installation still uses the full preparation instructions below.

Version 0.2 added the four-term prepared and single-thread controls. An earlier user-supplied prepared-key iPhone run averaged 13.24 ms/check for a synthetic 64-input workload. Version 0.3.1 retains those modes and adds the three-term candidates. Follow the current upgrade and comparison instructions above.

## What is implemented

- A Web Worker verification harness for Groth16 over BLS12-381, with explicit point/subgroup checks through noble-curves and pairing verification through snarkjs.
- A fixture generator for 1, 16, 32, 64 and 128 public field elements. It generates 16 distinct proofs per count, checks valid and invalid cases, builds the browser verifier and records artifact hashes.
- Fixed offered loads of 20 or 40 proof checks per second for 30, 120 or 300 seconds. Arrivals follow elapsed time even when processing slows. Overruns, deadline misses, backlog, UI timer lag and tab visibility are recorded.
- Exportable JSON results. An incomplete, hidden or aborted run cannot become a completed result. Missing cryptographic artifacts produce a visible error, never simulated verification.
- A persistent pair of SHA-256-authenticated AVL indexes. These implement unique pending identifiers and exact earliest-prefix selection with a sparse transition witness.
- Local tests, measured producer-index results, and a mathematical note specifying the component's assumptions and limits.

## Current qualification

The baseline has run on the user's Windows computer and iPhone 16e in Brave. User-supplied build logs show five fixture sets, 80 generated proofs and 140 passing baseline correctness checks. The phone completed 40 checks/s for two minutes at a 19.99 ms mean using 64 public values. A later user-supplied prepared-key iPhone run completed the same offered load at a 13.24 ms mean and 16 deadline misses; it still did not meet the 250 ms/s elapsed-service proxy. These runs used synthetic verifier fixtures, not full ORDER/EXEC circuits. The authoring environment still cannot install the cryptographic dependencies (HTTP 403); local logic tests run without them. UI tests use DOM/Worker doubles, not a browser.

Retain the package lock from the successful installation. There is no package lock in this archive because installation failed in the authoring environment; do not treat version pins alone as a complete dependency snapshot. Keep your locally generated proof fixtures for comparison between versions.

**Windows preparation fix.** An initial PowerShell run installed packages successfully but the `circom2` compiler rejected an absolute drive-letter output path. The preparation command now runs that compiler inside each build directory with `-o .`. This exact Windows retry has not yet been run in the authoring environment. The missing manifest and browser's missing-artifacts message are consequences of preparation stopping before fixture generation. Run each command below separately and stop if one fails; PowerShell will otherwise continue to the next line.

The initial install also reported three high-severity audit findings and blocked `esbuild`'s postinstall script. Those messages are separate from the Circom path failure. Review `npm audit --omit=dev` and the full `npm audit` output before changing dependencies; a blind `npm audit fix` could change the pinned research toolchain. If preparation later fails specifically when bundling with an esbuild binary error, review and approve only its blocked install script using the command npm printed.

## Run the checks that need no dependencies

Install Node.js 22 or newer, open a terminal in this directory and run:

```sh
npm test
npm run bench:producer
```

The benchmark writes `results/producer-index.json`. Its timings belong to that machine. They measure pending-index updates and witness replay, not blockchain transactions per second or SNARK production.

## Build the real cryptographic workload

On a machine with npm package access:

```sh
npm install
npm run prepare:lab
npm run test:crypto
npm run serve
```

Open `http://127.0.0.1:8081/web/` on that same computer. Installation creates `package-lock.json`; keep it with results and use `npm ci` to reproduce subsequent installations. Preparation generates disposable development parameters and actual proof fixtures. It writes its ready manifest only after generation, verification, invalid-case checks and bundling succeed. Any error is a failed build, not permission to skip a check.

The circuits prove knowledge of square roots of public scalar-field values. They are deliberately small **verifier workloads**, not ORDER or EXEC circuits. Public values are sampled across the scalar field rather than filled with small counters. Recurring measurements include JSON parsing, boundary checks, proof-point validation, public-input multiplication and the pairing equation. The baseline calls the original snarkjs verifier; candidates prepare fixed key data once. Setup, preflight correctness and diagnostic passes are recorded separately. The 16 fixtures cycle without caching verification outcomes; this finite-fixture warm workload can have different cache behavior from a live stream.

The local setup is for development only. It does not establish the trusted-setup guarantees needed for a deployed protocol. No staking keys or wallet keys are required.

## Run on an iPhone

Build on the computer first; the phone performs verification, not fixture generation. Serve the `web`, `src`, `vendor` and `fixtures` directories together under one trusted HTTPS origin. Preserve directory paths. Use the development server with a certificate already trusted by the phone, or your own HTTPS static host. The server supports `LAB_HOST`, `LAB_PORT`, `LAB_TLS_CERT` and `LAB_TLS_KEY`; its default listens only on desktop localhost. An example for a trusted local certificate is:

```sh
LAB_HOST=0.0.0.0 LAB_TLS_CERT=/absolute/path/cert.pem LAB_TLS_KEY=/absolute/path/key.pem npm run serve
```

Open that server's HTTPS address in Safari. Use an explicit device/iOS label, keep the screen on and the page visible, begin with 30 seconds, then run five minutes at both rates and the relevant public-input counts. Export each result. Record whether the device was charging, battery level, temperature conditions and other active work separately. These contextual observations matter; the browser result is not a battery or CPU-utilization trace.

Hiding the page stops and invalidates the run. This lab does not establish continuous background validation on iOS. It also does not measure live proof arrival, payload distribution or timestamp-observer traffic.

## Interpreting the rates

For two proof checks per batch, 40 checks/s represents 20 batches/s; 20 checks/s represents 10 batches/s. If batches contained 50,000 or 100,000 transactions respectively, each arithmetic product would be one million transactions/s. Neither product establishes that transactions can be admitted, ordered, executed, proved or distributed at that rate.

With a residual allowance of 250 ms of CPU time per wall second, the necessary mean budget would be 6.25 ms per check at 40 checks/s, or 12.5 ms at 20 checks/s. Browser elapsed time is not CPU time. The interface reports an elapsed-time proxy and deliberately never auto-qualifies the CPU budget, iPhone or full validator. Finishing a run is also distinct from meeting every deadline.

`npm run bench:node` runs the same cryptographic workload in Node and records process CPU time. Optional environment variables are `LAB_INPUTS`, `LAB_RATE` and `LAB_DURATION`; only the interface's supported values are accepted. Node results do not qualify Safari.

## Where the tree work fits

The producer keeps complete paired indexes. A transition witness opens only the old paths required by inserts, prefix selection and deletions, while committing to untouched subtrees. The verifier reconstructs the accepted predecessor root, repeats the deterministic operation, and checks the selected prefix and successor root.

These are transparent Merkle-style witnesses, not succinct proofs. A phone should not be assumed to receive all of them in the proposed succinct-validator architecture. The intended future ORDER circuit would check this relation inside the proof. That circuit and its refinement to the paper's commitment format are not implemented here. The lab's roots have an explicit new domain and are not drop-in replacements for the paper's roots.

The index forbids duplicate **pending** identifiers. It does not maintain a history of executed identifiers, authenticate admissions, certify observer timestamps, establish data availability or run execution. The complete protocol must supply those predicates and bind the request. See `docs/PENDING_INDEX.md`, `docs/INPUT_SCHEMA.md` and `docs/mathematical_note.tex`.

## Files and evidence

| Path | Purpose |
| --- | --- |
| `web/` | Interface and Worker orchestration |
| `src/crypto.mjs` | Strict adapter to the proposed Groth16 backend |
| `src/load.mjs` | Absolute-time load scheduler |
| `tools/prepare.mjs` | Development setup, proof fixtures, correctness and browser build |
| `producer/` | Sparse pending-index implementation, adversarial tests and benchmark |
| `tests/` | Boundary, scheduler, server and UI-classification tests |
| `results/` | Actual local results and explicit qualification status |
| `docs/` | Specification, reasoning and limits |

Upstream documentation supports choosing a browser-capable implementation, but it does not certify this adapter or an iPhone throughput target:

- [iden3/snarkjs](https://github.com/iden3/snarkjs): browser/Node implementation, BLS12-381 support and Groth16 setup/proving/verification interfaces.
- [Circom installation](https://docs.circom.io/getting-started/installation/): compilation and selectable scalar fields.
- [noble-curves](https://github.com/paulmillr/noble-curves): elliptic-curve operations and point validation. This lab pins the older 1.9 API; the current major-version API differs.

snarkjs is GPL-3.0. Generated bundles retain linked legal comments and copied primary dependency licenses; review all transitive licenses before redistributing a built bundle.
