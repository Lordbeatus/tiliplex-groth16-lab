# VEDA USC Builders Grant 2027 — proposal

**Project:** Tiliplex — mobile-verifiable ordering for a zero-knowledge ledger
**Repository:** https://github.com/Lordbeatus/tiliplex-groth16-lab
**Program:** USC Builders Grant, inaugural 2027 cohort — 10 weeks, non-dilutive, mentor-supported, presentation slot at SCBC (late March 2027)
**Requesting:** the full $10,000 award, non-dilutive. No travel costs are included; the build is based at USC, so SCBC attendance is local.
**Category:** Core protocol / infrastructure (client-side validation)

---

## One sentence

We are building a ledger where a phone can verify the ordering of transactions itself, and we publish exactly what that verification does and does not prove.

## The problem

Every "mobile-first" crypto product eventually asks the user to trust a server. The phone shows a balance; an RPC endpoint decides whether it is real. Light clients exist, but their cryptographic guarantees are usually partial, and their performance claims are usually unmeasured — particularly on the hardware users actually hold.

Two specific gaps motivate this work:

1. **Verifier performance on real phones is asserted, not measured.** Sustained verification under a deadline is a different workload from a one-shot benchmark, and it is the one a wallet actually runs.
2. **"The proof says the transition is valid" often hides what the circuit never constrained.** Ordered-set maintenance, admission quorum, and exact prefix selection are usually left outside the relation.

## The approach

Three layers, each with its own falsifiable check:

- **Measure the verifier.** A browser worker verifies fixed-base BLS12-381 Groth16 proofs under a fixed arrival schedule, reporting per-proof percentiles, missed deadlines, backlog, and verifier ms/s. Same fixture bytes, changing coefficients.
- **Constrain the transition.** A universal ORDER/EXEC/JOINT circuit over an explicit, small, fully stated profile: 4 equal-weight authors, quorum 3, 2 accounts, complete pending and history vectors, actual in-circuit Ed25519, exact median/cutoff rank, exact ready-priority selection, ticket and fee semantics, balance conservation.
- **Publish the boundary.** Every document states the bounds of its claim. Negative results and superseded numbers stay in `results/`.

## What already exists (pre-grant)

| Evidence | Result | Artifact |
| --- | --- | --- |
| Sustained browser verification, iPhone 16e / Brave, 40 checks/s × 300 s | 12,000/12,000 checks, **0 missed deadlines**, mean 11.15 ms, p99 13.10 ms | `results/fixed-base-comparison.json` |
| Correctness and differential cases on device | 45 + 50, all passed | same |
| Bounded ORDER + EXEC circuit, 4 authors | 25,589,575 constraints; **every** serialized constraint evaluated against WTNS, 0 failures | `results/native-compile-authors-4.json` |
| Authenticated pending index, 100k records | 1-record consumption discloses 66 witness nodes for a 200k-node state | `results/producer-index.json` |
| Adversarial arithmetic suite | 11 cases, same semantic constraint hash across modes | `results/native-adversarial.json` |

The honest gap: **native Groth16 setup and proving for the ORDER/EXEC circuit have not been run** — power-25 parameters alone exceed ~54 GiB of monomial arrays, which does not fit the development environment. That gate is the first milestone of the cohort, not a footnote.

## 10-week plan

| Week | Deliverable |
| --- | --- |
| 1 | Rental of an adequate host; power-25 parameter generation; disk/RAM budget measured rather than estimated |
| 2 | Real Groth16 setup + key verification; one valid and one invalid native proof for ORDER, EXEC and JOINT; fixtures published |
| 3–4 | Matched standalone-vs-joint measurement on a physical phone, interleaved and order-reversed, controls retained; result published whether or not it shows a saving |
| 5–6 | Constraint-reduction study: what the 25.6M figure is actually made of, and the largest honest reduction (target: a profile that fits a consumer proving budget) |
| 7–8 | End-to-end path: sparse pending-index witness → circuit → browser verification of native 1,065-byte packets |
| 9 | Reproducible harness: one command rebuilds fixtures, runs every gate and regenerates all result tables |
| 10 | Public write-up + live demo for SCBC |

## Budget ($10,000, non-dilutive)

| Item | Amount | Why |
| --- | ---: | --- |
| Power-25 setup and proving host (high-RAM cloud, ~6 weeks elapsed) | $6,000 | 54+ GiB of parameter monomial arrays, multiple ~0.76 GiB witnesses, and the retries a real setup needs; the profile cannot be shrunk to fit cheaper hardware |
| Physical device testing (used iPhone + one Android-class device) | $1,600 | A performance claim that survives only one device is not a result |
| Review of the Ed25519 / non-native arithmetic gadget | $2,400 | Highest-risk component, scoped to one gadget and its constraint equations — a reviewable engagement, not a full audit |
| **Total** | **$10,000** | No travel line: the work is based at USC and SCBC is a local event |

## What the cohort gets

- A working, auditable measurement of mobile proof verification, with the raw artifacts.
- A bounded ORDER/EXEC relation that others can build on, or attack.
- A reproducible harness, so the numbers can be re-derived rather than trusted.
- Documentation that treats "we did not measure that" as a first-class result.

## Team

Independent research project based at USC, currently a single builder plus reviewers. The repository history is the work record. Open to a USC or non-USC collaborator for the measurement and write-up phases — the phone-test protocol in `docs/BINARY_PIPELINE.md` is written so a second person can independently reproduce it.

## What we will not claim

No TPS figure, no battery saving, no "full validator", no consensus protocol, no production readiness. If the joint-frequency saving does not materialize on real hardware, that null result gets published with the same prominence as a positive one.
