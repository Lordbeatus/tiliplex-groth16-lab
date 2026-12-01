# Tiliplex — Groth16 verification lab

**Measuring what a zero-knowledge verifier can actually do on a phone, and building the smallest honest circuit that proves an ordered ledger transition.**

This is a research prototype for client-side validation: a browser-based Groth16 verifier benchmarked under sustained load on a physical iPhone, plus a bounded, fully constrained ORDER + EXEC transition circuit intended for a Tiliplex-style ledger. It is deliberately **not** a validator, not a consensus implementation, and not a throughput claim.

> **Status: research lab, v0.7.0 working line.** Circuit, witness and serialized-constraint checks pass. Native Groth16 setup/proving has **not** been run on this checkout (no power-25 parameters, no fixtures). See [What is and is not established](#what-is-and-is-not-established) before citing any number here.

---

## Why this exists

Light clients are the part of a blockchain stack that users actually touch, and the part that is hardest to make trustworthy on a phone. Two questions drive the work:

1. **Can a real mobile browser sustain continuous proof verification** without dropping deadlines, and what does that cost per proof?
2. **What has to be inside the circuit** for a client to accept an ordered, authenticated ledger transition rather than trusting a server?

The lab answers (1) with measurements on an iPhone and answers (2) with an explicit constrained relation — including what it *fails* to cover. Both answers are recorded as machine-readable artifacts in [`results/`](results) so a reviewer can audit the claims instead of taking them on faith.

## What is implemented

| Component | What it does | Where |
| --- | --- | --- |
| Browser Groth16 verifier | Three-term and fixed-base BLS12-381 verification, JSON and canonical binary packets, worker-isolated | [`web/`](web), [`src/crypto.mjs`](src/crypto.mjs), [`src/fixed-base.mjs`](src/fixed-base.mjs) |
| Load harness | Absolute-deadline scheduler, polling **and** event-driven modes, backlog, missed-deadline and per-proof percentile accounting | [`src/load.mjs`](src/load.mjs), [`src/events.mjs`](src/events.mjs) |
| Binary wire format | Fixed-width, big-endian, strict; rejects wrong version/flags/kind/length, non-canonical fields, trailing bytes. 496 B for the 2-input lab packet, 1,065 B for the native packet | [`src/binary.mjs`](src/binary.mjs), [`docs/BINARY_PIPELINE.md`](docs/BINARY_PIPELINE.md) |
| Header-binding circuit | Circom SHA-256 relation over a 64-byte header → two 128-bit public fields | [`circuits/header-digest.circom`](circuits/header-digest.circom) |
| Bounded ORDER + EXEC circuit | One universal circuit, constrained ORDER / EXEC / JOINT kinds: quorum admission, median/cutoff rank, exact ready-priority selection, pending preservation, ticket and fee semantics, balance conservation | [`src/joint/`](src/joint), [`docs/NATIVE_JOINT.md`](docs/NATIVE_JOINT.md) |
| Ed25519 in-circuit | Actual constrained signature equations — decompression, canonicity, `S < L`, SHA-512 challenge, non-native arithmetic. No validity-bit oracle | [`src/joint/ed25519-r1cs.mjs`](src/joint/ed25519-r1cs.mjs) |
| Sparse pending index | Paired AVL indexes with an exact-prerefix consumption witness (transparent hash witness, not a SNARK) | [`producer/sparse-order.mjs`](producer/sparse-order.mjs), [`docs/PENDING_INDEX.md`](docs/PENDING_INDEX.md) |

## Measured evidence

All figures below are copied from recorded artifacts in [`results/`](results); none are extrapolated.

**iPhone 16e, Brave, lab 0.4.6 — sustained verification, 40 checks/s for 300 s**

| Metric | Value |
| --- | --- |
| Proof checks completed | 12,000 / 12,000 |
| Missed deadlines | 0 |
| Mean / p99 / max | 11.15 ms / 13.10 ms / 16.54 ms |
| Correctness + differential cases | 45 + 50, all passed |

**Fixed-base candidate, lab 0.5.0, same phone** — 12,000 checks, 45 correctness and 50 differential cases passed, mean 10.46 ms, 2 missed deadlines. Two back-to-back runs do not isolate a causal speedup; the earlier controls themselves moved 25.7%, and that variation is preserved rather than smoothed away ([`docs/RECORDED_RESULTS.md`](docs/RECORDED_RESULTS.md)).

**Sparse pending index, 100,000 records**

| Pending | Consumed | Witness nodes | Producer | Parse + replay verify |
| ---: | ---: | ---: | ---: | ---: |
| 100,000 | 1 | 66 | 0.115 ms | 0.362 ms |
| 100,000 | 1,024 | 13,440 | 143.2 ms | 193.7 ms |

A single-record consumption discloses 66 nodes for a 200,000-node paired state — the point of an authenticated index. Seeding 100,000 records took 15.36 s. This is a state component, not a TPS measurement.

**Bounded ORDER + EXEC circuit (4 authors)**

| Metric | Value |
| --- | --- |
| R1CS constraints / wires | 25,589,575 / 25,377,714 (incl. 18 Ed25519 jobs) |
| Serialized constraints evaluated vs WTNS | all, **0 failures** |
| Source hash | `cf863819…12c64` |
| Setup cost | power 25; the three parameter monomial arrays alone exceed ~54 GiB |

## What is and is not established

**Established here:** the arithmetic relations compile to standard R1CS; every serialized constraint evaluates against the serialized witness; the browser verifier sustained 40 checks/s on a physical phone with zero missed deadlines; the binary codecs reject malformed frames; the pending-index witness binds a paired state from empty initialization.

**Not established:** native Groth16 setup, keys or proofs for the ORDER/EXEC circuit (parameters do not fit this workspace); any measured 40 → 20 checks/s joint saving; iPhone behaviour for the native circuit; battery, bandwidth, CPU or thermal cost; production networking; a scalable circuit capacity; a security audit; million-TPS or full-validator performance.

**Test status:** `npm test` passes 102/102. The native transport path is covered: kind 2 is explicit, a packet is exactly 1,065 bytes, the 633-byte statement is returned as a view of the received buffer, and wrong kind, wrong length, non-canonical coordinates and malformed fixtures are rejected. Lab and native sets cannot be decoded as each other. Passing codec tests say nothing about proof validity — that is the setup gate above.

## Run it

Requires Node ≥ 22.

```sh
npm ci                 # @noble/curves 1.9.7, snarkjs 0.7.6
npm test               # dependency-free logic suite: 102 cases
npm run check:local    # syntax + logic + independent G1 arithmetic checks
```

The browser lab needs the verifier bundle, which requires the prepared installation's keys and fixtures:

```sh
npm run build:verifier # real-crypto gate: JSON/binary vs reference, key checks
npm run serve          # http://127.0.0.1:8081
```

Native ORDER/EXEC work is gated behind a host with real resources:

```sh
npm run prepare:joint -- --authors=1 --fixtures=1   # one-author smoke profile
npm run prepare:joint                              # four-author, power 25, ≥54 GiB
```

`prepare:lab`, `prepare:digest` and `recover:fixtures` are historical launchers. They are not part of the 0.6.0/0.7.0 upgrade path.

## Repository map

```
circuits/    Circom relations
src/         verifier, codecs, scheduler, joint circuit + R1CS/WTNS tooling
src/joint/   ORDER / EXEC / JOINT relation, Ed25519, layout, public projection
producer/    authenticated pending index + benchmark
web/         browser lab: worker, UI, workload controls, exports (see web/README.md for the version index)
tools/       build, gates, preparation, upgrade and benchmark entry points
tests/       dependency-free logic and adversarial suites
results/     recorded evidence, including negative results and scope notes
docs/        design notes, mathematical note, recorded results, history
```

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/NATIVE_JOINT.md`](docs/NATIVE_JOINT.md) | The 0.7.0 ORDER / EXEC / JOINT relation, exact profile bounds, cost, and why the profile is not production-scale |
| [`docs/BINARY_PIPELINE.md`](docs/BINARY_PIPELINE.md) | Wire grammar, event-driven scheduler, integration boundary, matched-comparison protocol |
| [`docs/PENDING_INDEX.md`](docs/PENDING_INDEX.md) | Sparse paired-index transition, witness/verifier construction, proof-obligation argument and its limits |
| [`docs/RECORDED_RESULTS.md`](docs/RECORDED_RESULTS.md) | Raw measurement tables and the phone control runs |
| [`docs/INPUT_SCHEMA.md`](docs/INPUT_SCHEMA.md) | Fixture and input formats |
| [`docs/mathematical_note.tex`](docs/mathematical_note.tex) | Pen-and-paper argument for the pending-index relation |
| [`docs/HISTORY_PRE_0_6.md`](docs/HISTORY_PRE_0_6.md) | Superseded setup and implementation notes, kept for reference |
| [`docs/GRANT_2027.md`](docs/GRANT_2027.md) | The 2027 builders-grant proposal: 10-week plan, milestones and budget |

## 10-week plan (grant cohort)

| Weeks | Milestone | Done when |
| --- | --- | --- |
| 1–2 | Native setup gate | Power-25 parameters produced on adequate hardware; real Groth16 setup, key verification and one valid + one invalid native proof per kind |
| 3–4 | Matched phone measurement or a recorded null result | Standalone vs joint runs on a physical device, interleaved and order-reversed, with controls retained whichever way it lands |
| 5–6 | Constraint reduction | A reduced profile with lower degree/constraint count, or a documented reason the 25.6M figure is irreducible under this relation |
| 7–8 | End-to-end path | Pending-index witness feeding the circuit, browser verification of native packets |
| 9 | Reproducible harness | One command rebuilds fixtures, runs the gates and regenerates every table in `results/` |
| 10 | Report + demo | Reviewable write-up stating exactly what was and was not measured, plus a live SCBC demo |

## License

Original source is MIT — see [`LICENSE`](LICENSE). Bundled verifier artifacts include **snarkjs, which is GPL-3.0**; those bundles retain their license headers. `circomlib` and `circom2` retain their own terms.

## Citation

If you reference these measurements, cite the artifact, not the README:

```bibtex
@misc{tiliplex_groth16_lab_2026,
  title  = {Tiliplex Groth16 Lab: browser verification and a bounded ORDER/EXEC relation},
  year   = {2026},
  note   = {Research prototype; see results/ for recorded scope and limitations},
  url    = {https://github.com/Lordbeatus/tiliplex-groth16-lab}
}
```
