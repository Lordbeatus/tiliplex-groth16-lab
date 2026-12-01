# Native ORDER + older EXEC — 0.7.0

## What changed

Version 0.6 implemented binary encoding, event scheduling and a receiver/planner contract. It did not implement transition proofs. Version 0.7 adds the arithmetic relations, native reference model, witness construction, standard R1CS/WTNS compilation, independent serialized-constraint evaluation, genuine Groth16 setup/proving commands, and browser support for matched standalone and joint proofs. This fixes the missing implementation; the production system still needs a scalable circuit and full protocol integration.

`src/joint/circuit.mjs` builds one universal circuit with constrained ORDER, EXEC and JOINT kinds. Inactive fields have canonical zero encodings. The constraint bytes are identical across kinds and changing witnesses for a fixed configuration. Production preparation always includes authentication. The `authentication:false` option exists solely for explicitly labeled semantic constraint tests and is never used for proof preparation.

## Exact profile

| Item | Bound / rule |
| --- | --- |
| Authors | 4 configured equal-weight authors, quorum 3; separate 1-author smoke profile |
| Epoch | OPEN only; configuration and program digest compiled into the relation |
| Accounts | 2 registered Ed25519 accounts, 64-bit balances |
| Tickets | 2 allocated tickets per account; first attempt consumes its ticket even on failure |
| Native operation | Transfer; fee 1; initial balances 100 and 2^64−1 |
| Pending set | Complete canonical vector of at most 2 entries |
| Ordered history | Complete vector of at most 4 entries |
| Per-author import | At most 1 linked signed chunk, containing 0 or 1 record, per transition |
| Author state | At most 16 chunks and 6 distinct observed identifiers per author |
| ORDER output | At most 1 body, selected exactly by ready priority and credit |
| EXEC window | Exactly 1 older finalized ordered body when EXEC is present |
| Credit cap | 4; only an authenticated existing finalized checkpoint advances z |
| Signature primitive | Actual Ed25519 equation with SHA-512 challenge and nonnative field arithmetic |
| State / statement hashing | Domain-separated SHA-256 with explicit vector lengths |
| Public interface | Exact 633-byte native header → domain-separated SHA-256 → two 128-bit fields |

All limits are configuration constraints. Larger vectors, other opcodes, dynamic epochs, validator rotation, lifecycle/recovery modes and high-capacity authenticated data structures are outside this profile. Complete history/pending vectors make the transition semantics explicit.

## ORDER relation

Each enabled import verifies its configured author's signature, exact previous head and chunk counter, complete record prefix, monotone watermark and record timestamp range. Per-author observed IDs remain exact and distinct. Every newly imported ID is accounted for by an emitted body, an existing pending body, or the single fresh body. Existing pending timestamps/certificates cannot be edited and emitted IDs cannot be reinserted.

A fresh body verifies its registered client's signature, transaction identity, distinct-author quorum admission signatures and receipt signatures. Weighted lower-median rank inequalities constrain its timestamp. The cutoff is the maximum quorum watermark, constrained by at-or-above and strictly-above weight inequalities. Readiness is strict T < cutoff. The output is exactly the earliest ready entry up to the one-body limit and available execution credit; all remaining pending entries are preserved by a complete bijection. Ordered history is appended exactly, including the zero-output case. No-output transitions still require authenticated progress.

An imported checkpoint verifies distinct-author quorum signatures, its exact finalized prefix and a position strictly advancing the parent's credit without passing the parent or finality endpoint. It alone changes z. Executing a new local window does not itself create global credit.

## EXEC and joint relation

The execution cursor advances by one contiguous body from the accepted finalized prefix. The body, client signature, ticket, account ranges and previous sequence link are constrained. Exact failure priority is duplicate ticket, self transfer, zero amount, fee cap, insufficient funds, recipient overflow, then success. Every position appends its exact receipt. Success debits amount+fee, credits amount and burns the fee; failures preserve balances and burn; every first attempt consumes its ticket. Widened comparisons avoid amount+fee overflow, and balances+burn are conserved.

JOINT enforces both relations, uses the same parent sequence bodies, and executes only an older finalized position. If an existing checkpoint and EXEC state refer to the same logical position, their roots must match. Different logical positions remain separate. Standalone ORDER and EXEC are projections of the same witness, with canonical null fields for the other relation.

Finality and custody are authenticated external protocol inputs. The circuit binds the selected finalized prefix and input/custody descriptors; it does not prove consensus or physical availability. The browser is a finite-fixture proof benchmark, not a signing validator. The historical `pipeline.mjs` adapter is a separate integration contract with its own header, not a live network for this native benchmark.

## Authentication and encoding

Configured public keys are canonical, nonidentity, prime-order Ed25519 points validated before compilation and pinned by configuration. R and S are canonically constrained; R is decompressed on curve with matching sign/parity, S < L, and [S]G = R + [h]A is enforced. The challenge uses constrained SHA-512. Nonnative Fp arithmetic uses three 85-bit limbs, canonical remainders, bounded quotient limbs and signed carry equations whose integer bounds lie below BLS12-381 Fr. Fixed-base tables contain only public constants. No signature-validity oracle, proof-result cache or changing-scalar accumulator cache is used.

This is a versioned signature-message encoding: standard Ed25519 signs domain-separated SHA-256 digests binding complete typed fields and configuration. It does not claim byte compatibility with every earlier speculative wire format, ZIP215 edge behavior or arbitrary WebCrypto decoder acceptance. Fixture signing seeds and the padding key are public development data. Real deployment requires a separately reviewed configuration, key ceremony and implementation audit.

The public header starts with `TLPJ0001`. It binds configuration/program digests, proof kind, complete old/new state roots, sequence roots, distinct ORDER/EXEC positions, checkpoint roots, receipt roots, finalized endpoint, input/custody descriptors and ORDER output. Public fields are the big-endian halves of SHA-256(`TILIPLEX-PUBLIC-v18` || u32be(633) || header). Both circuit and browser recompute that hash. Two fields therefore do not limit transaction count to two or replace the transition checks.

Native binary packets use explicit kind 2, two 16-byte fields, eight uncompressed 48-byte BLS coordinates and the full 633-byte header: **1,065 bytes total**. Native/lab kinds cannot be interchanged. Fixture decoding returns shared-buffer views; production networking and device-wide copy/wakeup savings are not measured.

## Evidence and cost

The four-author circuit compiled here to 25,589,575 constraints and 25,377,714 wires, including 18 Ed25519 jobs. Every constraint in the serialized R1CS was independently evaluated against the serialized WTNS with zero failures. The one-author smoke profile compiled to 9,903,410 constraints and also passed serialized evaluation. These are circuit/witness checks, not Groth16 proofs, a formal soundness proof or an external security audit.

This profile needs power-25 development parameters. Even the three parameter files' base monomial arrays exceed roughly **54 GiB combined**. Prepared phase-2 additions, initial/final proving keys, temporary outputs and multiple ~0.76 GiB witnesses are additional. R1CS and first witness occupy about 5.3 GiB. No sufficient RAM/disk budget, setup duration or sustained proving rate has been established. Full history opening and nonnative Ed25519 make this an expensive correctness implementation; it does not substantiate a high-TPS architecture.

`tools/prepare-joint.mjs` checks a tiny standard R1CS/WTNS with installed snarkjs before large setup. It compiles the real circuit, independently checks the serialized witness, then uses a separate native setup directory. It checks a conservative disk lower bound before creating parameters, verifies prepared parameters and keys, and calls actual `groth16.prove` on checked native witnesses. Each JOINT/ORDER/EXEC proof must verify and bind the expected two fields. The build gate compares strict reference and prepared verifiers, valid/invalid proofs and JSON/binary encodings. Native fixture publication returns to its previous state if the gate fails. Old header/square fixtures are retained.

Parameter, compiled-circuit, key and proof checkpoints are tied to exact hashes; completed matching stages are reused after interruption. Unfinished `.part` files are not completed outputs. The source archive excludes large reproducible build files. A one-author setup (`npm run prepare:joint -- --authors=1 --fixtures=1`) is a separate cryptographic smoke workload, labeled accordingly; it is not a four-author quorum result.

This environment cannot fetch crypto dependencies (HTTP 403) and has no user-generated lab manifest. Native Groth16 setup/proof/reference gates remain **not run here**, and browser modes stay disabled until those gates succeed on the installed host. Arithmetic checks must not be reported as a measured 40→20 phone improvement.

## Interpret the browser comparison

Native separate runs EXEC then ORDER for matching states: two proof checks arrive together every 50 ms. Native joint checks their conjunction once every 50 ms. Both offer 20 application batches/s and share a 50 ms batch deadline. Build-time projection checks confirm matching ORDER/EXEC public fields. Both use the universal circuit/key so key preparation and verifier implementation remain matched; the experiment measures frequency savings, not independently optimized standalone proving cost.

The main native metric is scheduled arrival to last proof completion per batch. Per-proof mean/p50/p95/p99, all samples, check count, batch samples, queue growth, missed deadlines and summed verifier ms/s are exported separately. Per-proof mean can remain near 10 ms while batch work changes from about 20 ms to about 10 ms; those are illustrative numbers, not a measurement. Run order, thermal state and earlier large control variation matter. Repeat interleaved runs and retain controls before attributing savings.

Binary input and event-driven scheduling reduce framing/timer overhead; they do not lower pairing count. Expected effect is smaller when pairing dominates. Match diagnostic telemetry across comparisons. Existing phone traces remain historical evidence about the old fixed-base/header workload only.
