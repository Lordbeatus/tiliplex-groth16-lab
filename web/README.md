# Browser lab versions

This directory holds every browser experiment from the verifier work, oldest to newest. The files are hash-pinned in each release's `release.json` and cross-import their predecessors, so they stay in place rather than being renamed or folded together.

**Start here:** [`index.html`](index.html) — the current lab (verifier benchmark, workload controls, exports).

## Current

| Path | What it is |
| --- | --- |
| `index.html`, `app.mjs`, `worker.mjs`, `style.css` | The 0.6/0.7 lab: JSON and binary packets, polling and event-driven scheduling, exports |
| `fused-worker.js`, `fused-release.json` | Fused single-worker verifier build and its pinned hashes |
| `mcl-src/` | Shared modules for the MCL (multi-scalar / pairing) comparison builds |

## Superseded iterations

Each row is a completed experiment, kept because the recorded results in `results/` reference them. `pairing-vN.html` is the entry page for `research-vN/`; the `mcl-*` pages are the fused-verifier and placement comparisons.

| Entry page | Implementation | Status |
| --- | --- | --- |
| [`pairing-v8.html`](pairing-v8.html) | `research-v8/` | superseded |
| [`pairing-v9.html`](pairing-v9.html) | `research-v9/` | superseded |
| [`pairing-v10.html`](pairing-v10.html) | `research-v10/` | superseded |
| [`pairing-v11.html`](pairing-v11.html) | `research-v11/` | superseded |
| [`pairing-v12.html`](pairing-v12.html) | `research-v12/` | superseded |
| [`pairing-v13.html`](pairing-v13.html) | `research-v13/` | superseded |
| [`pairing-v14.html`](pairing-v14.html) | `research-v14/` | superseded |
| [`pairing-v15.html`](pairing-v15.html) | `research-v15/` | superseded |
| [`pairing-v16.html`](pairing-v16.html) | `research-v16/` | superseded |
| [`mcl-compare.html`](mcl-compare.html) | `mcl-src/placement-*`, `placement-worker.js` | superseded |
| [`mcl-compare-v5.html`](mcl-compare-v5.html) | `mcl-src/sustain-suite.mjs`, `mcl-sustain-worker.js` | superseded |
| [`mcl-compare-v6.html`](mcl-compare-v6.html) | `mcl-src/fused-suite.mjs`, `fused-worker.js` | superseded |
| [`wide-arithmetic.html`](wide-arithmetic.html) | — | exploratory page |

## Why the duplicates stay

`research-vN/session.mjs` imports the previous iteration's verifier directly (v11 imports v10 and v8, v12 imports v10 and v8), and each `release.json` pins the SHA-256 of every file it loads, including `vendor/research-vN/*.wasm`. Renaming or merging directories would invalidate those hashes and break the recorded comparisons. Treat this directory as an archive with one live entry point, not as a package.
