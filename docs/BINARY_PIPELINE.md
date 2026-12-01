# Binary/event-driven update and joint-proof integration — 0.6.0

## Delivered behavior

The existing prepared verifier modes now accept canonical binary packets as well as JSON. They retain the same proof-point, subgroup, identity, header-digest and pairing checks. Binary input is decoded into integer coordinates directly. The header is hashed from its byte view. Neither binary input nor JSON input in the prepared adapter is reparsed as JSON for header binding. The original snarkjs control remains JSON-only; selecting binary with that mode is rejected explicitly.

The build derives binary fixture files from the existing JSON fixtures without recompiling a circuit, regenerating a key, or producing a new proof. Its real-crypto gate compares JSON/reference and binary/candidate acceptance for valid and encodable invalid cases and rejects malformed binary frames. Encoding rejection and actual cryptographic checks are counted separately. The binary fixture download contains the existing verification key once and 16 fixed-width packet views into a single buffer. Reconstructing JSON is limited to setup/preflight agreement tests. No proof result, input-dependent accumulator, or changing public value is cached.

The event-driven load scheduler waits until the next absolute scheduled arrival. It retains the same offered rate, per-proof deadlines, backlog accounting and overload/cancellation behavior. It yields for message handling when backlog exists and has one pending deadline timer at most. Abort wakes that wait directly. The old polling scheduler remains selectable. `scheduling.timerWaits` counts harness timer requests, not all operating-system wakeups. Real arrivals would wake the worker via messages; the lab still models arrivals locally.

The event-driven telemetry option removes the 100 ms interface heartbeat and the long-task observer. Progress is emitted only as work advances, at most about twice per second, plus status/result events. Progress-message delivery lag is reported separately from diagnostic heartbeat lag. Neither is CPU usage. The diagnostic telemetry option remains available for matched comparisons.

`events.mjs` additionally exports an ownership-transfer helper using `postMessage(message, [buffer])`. The receiver still must bound and validate incoming packets. The local fixture benchmark does not exercise a live transport or claim a measured reduction in network traffic or transfer copies.

## Binary packet grammar

All integers are unsigned, fixed-width and big-endian. Coordinates are **uncompressed**; this release makes no 192-byte compressed-proof claim.

| Offset | Bytes | Meaning |
| --- | ---: | --- |
| 0 | 4 | ASCII `TLPB` |
| 4 | 1 | Version 1 |
| 5 | 1 | Reserved flags, exactly zero |
| 6 | 1 | Kind: 0 generic synthetic proof; 1 SHA-256 lab-header proof |
| 7 | 1 | Scalar width: 32 for generic; 16 for two-limb header proof |
| 8 | 2 | Public input count |
| 10 | 2 | Complete header length: 0 or 64 |
| 12 | 4 | Exact packet byte length |
| 16 | 384 | Eight 48-byte affine coordinates: A.x, A.y, B.x.c0, B.x.c1, B.y.c0, B.y.c1, C.x, C.y |
| 400 | count × scalar width | Canonical scalar values |
| following scalars | 0 or 64 | Complete lab header |

Wrong versions, flags, kinds, counts, widths, lengths, noncanonical field values, SharedArrayBuffers, truncated frames and trailing bytes are rejected. Affine projective coordinates are implicit and finite. Curve/subgroup/nonidentity checks remain in the verifier. The two-input packet is exactly **496 bytes**. Its meaning remains the original 64-byte synthetic header-hash relation.

Binary fixture framing is `TLF1`, public count (u16), packet count 16 (u16), metadata length (u32), packet length (u32), bounded UTF-8 key metadata, then exactly 16 packets. File bytes and hash are recorded in the build manifest. This metadata is fixture setup data, not per-proof JSON parsing. The original fixture files and their identities remain intact; the transmitted derivative has its own hash.

## Joint ORDER + older EXEC: implemented integration boundary

`src/pipeline.mjs` implements a canonical binary composite header, a sequential consumer contract, and a bounded producer route planner corresponding to the paper's older-finalized-execution design. Its orchestration tests inject a stub verifier and therefore establish **no cryptographic transition validity**.

The header binds network, configuration, circuit, union-custody root, complete original ORDER/EXEC statement bytes, their distinct logical positions and roots, and bounded counts. EXEC can cover only an older window, ending no later than the ORDER parent position. Shared execution positions require matching roots; roots at different positions remain independent. Null execution has one encoding, with no hidden EXEC fields and zero execution count. Original statement byte arrays are capped at 8 KiB each. Canonical headers are capped at 17,000 bytes.

`pipelinePublicSignals` hashes ASCII `TILIPLEX-PUBLIC-v18`, the exact header byte length as a big-endian u32, and the entire canonical binary header. It returns two exact big-endian 128-bit digest limbs without modular reduction. This is the specified new joint interface, not the existing lab's bare 64-byte hash circuit.

`createPipelineReceiver` takes a **locally authenticated activation**, initial state, an actual `verifyJoint(header, proof, recomputedPublicSignals)` implementation, and mandatory external gates for finalized EXEC ancestry, union custody, the parent's already-valid checkpoint, and ORDER vote eligibility. The actual circuit must prove the complete conjunction and all duplicated-field/statement linkage and enforce the same domain/length/header digest. Merely hashing this header is insufficient. Peer-provided activation/keys are not accepted through a packet.

On receive, the adapter snapshots the complete header and proof before asynchronous work; checks context, parent, credit/resource limits, custody and finalized ancestry; requires a contiguous execution input root/cursor or a bounded record of an exact previously accepted execution; and calls the activated joint verifier once. It applies a valid EXEC advance to local cursor p, then evaluates ORDER vote gates. It neither finalizes the proposed ORDER nor advances global checkpoint credit z. A closed local ORDER vote gate can retain a valid old execution advance. It never rolls execution backward. Previously evicted replay records require a separately verified recovery path rather than unrecorded reuse.

This is a pure integration adapter. Authenticated parent updates, standalone proof verification, durable execution journaling, custody storage/union construction, checkpoint/finality certificate verification, the signing journal and network admission remain responsibilities of the surrounding protocol. Its callbacks must perform real verification and persistence before signing. The adapter's in-memory replay records are not crash-recovery state.

The producer planner fixes a join deadline at first ORDER eligibility and a non-resettable EXEC flush deadline at first authenticated finalized-window eligibility. Repeated offers do not reset deadlines. It selects joint or standalone ORDER before custody publication, preserves the selected route, and rejects a different manifest for an already published candidate. Due execution remains eligible without new orders or credit. Clock values are local monotonic milliseconds, not consensus slot numbers. `offerFinalizedExecution` and completion/release methods are trusted protocol hooks, never direct peer commands. The caller must authenticate the contiguous execution cursor and finality, reserve standalone proving/distribution/checkpoint service, and supply durable one-proposal state across restarts. The planner does not create any of those guarantees by itself.

## Why joint mode is not activated yet

The checkout contains **no complete ORDER or EXEC Circom transition relation**. The pending-index prototype covers only one ORDER subrelation, and the existing two-input circuit only hashes a header. Consequently no genuine joint circuit, witness generator, setup, key or proof exists here to activate. This release does not fabricate such a proof, concatenate two proofs, batch-check them under another label, or claim the joint proof-frequency saving.

The browser worker rejects joint workload selection from these fixtures and exports `protocolCapabilities.jointOrderExec: false`. Build metadata also records `jointOrderExec: false`. To activate the normal 40 → 20 checks/s path requires the actual constrained ORDER and EXEC relations, their exact binary header/digest linkage, a new authenticated joint circuit/key, valid/invalid proof fixtures, and working standalone/certificate/custody/recovery adapters. Existing lab fixtures are preserved for verifier comparison.

At 20 order batches/s, one actual joint proof per healthy envelope would give 20 proof checks/s instead of 40 standalone ORDER/EXEC checks/s. Fallback, recovery and other checks add work. This is a conditional count, not measured joint proving capacity or a latency/battery claim. A 20 checks/s run in this release remains a synthetic workload test.

## Upgrade

Stop the existing server. Extract this archive into a separate directory. From the extracted package run:

```sh
node tools/upgrade-verifier.mjs "PATH_TO_EXISTING_LAB"
```

The updater preserves the existing `.build`, JSON fixtures, keys, proofs, installed dependencies and package lock. No dependency versions changed. It copies updated source and invokes the expanded actual-crypto build gate. The gate derives new binary fixture files from the original bytes. If it fails, do not serve the new candidate. **Do not run `prepare:lab` or `prepare:digest` for this update.** After it passes, run `npm run serve` in the existing installation and reuse the existing HTTPS tunnel. The footer must say Lab 0.6.0.

## Compare with the observed variability

Both modes should first use fixed-base verification, 2 public inputs, **40 checks/s**, the same duration, and the same telemetry setting. Compare JSON/polling against binary/event-driven, then reverse order and repeat. For a scheduler-only or codec-only effect, change only that setting. Compare telemetry modes separately. Do not combine a rate change with a transport change and attribute the entire difference to either.

The previous controls averaged 11.1549 ms and 14.0234 ms, a 25.7% shift; the fixed-base run averaged 10.4573 ms with two missed deadlines. The latter's new-control comparison showed 25.4% lower mean latency, with a public-input diagnostic of 0.245 versus 3.820 ms, but two back-to-back runs do not isolate a causal percentage. Preserve all completed runs. Summarize between-run spread, per-run percentiles, deadlines, timer requests and byte counts. Samples within one run are not independent repeat runs. Record charging/power state, initial temperature conditions and background activity. No universal safety margin follows from two controls.

No new iPhone result, installed-library binary proof check, energy reduction, or joint proof has been measured in the authoring environment. Its npm installation attempt returned HTTP 403, and the original generated fixtures are available only in the user's prepared installation. Local results are in `results/local-checks.json`; the host gate writes `results/verifier-build-checks.json` after actual proof testing.

## Primary platform references

- [HTML structured data and transfer](https://html.spec.whatwg.org/multipage/structured-data.html): transfer ownership with a transfer list; it does not eliminate all browser allocations.
- [Circom main component](https://docs.circom.io/circom-language/the-main-component/): the circuit's constrained relation determines what the public proof establishes.

The joint behavior follows the project's revision-18 paper, section 13.18, rather than treating two header fields as two validated transitions.
