# Release notes — 0.6.0 (binary packets, event-driven scheduling, joint integration boundary)

This update adds canonical binary proof packets and fixture downloads, event-driven scheduled work, optional event-driven UI telemetry, and a joint ORDER + older EXEC orchestration contract. Existing JSON proofs, verification keys, development setup and dependency versions are preserved.

**Binary/event-driven verification is implemented. Joint cryptographic verification is not activated:** this checkout has no complete ORDER or EXEC transition circuit. The existing SHA-256 header circuit cannot prove their conjunction. The new joint adapter and fallback planner are tested separately with an explicitly injected stub verifier. They do not make the lab a validator or halve its normal proof frequency.

Read [the current implementation and upgrade guide](BINARY_PIPELINE.md) for the wire grammar, integration boundary, tests and matched comparisons. The 0.7.0 native relation supersedes the "no complete circuit" note above — see [NATIVE_JOINT.md](NATIVE_JOINT.md).

## Upgrade the existing prepared installation

Stop its server, extract this archive separately, then run from the extracted package:

```sh
node tools/upgrade-verifier.mjs "PATH_TO_EXISTING_LAB"
```

The updater preserves the existing proof/key files, package lock and installed dependencies, and runs actual cryptographic checks before building. It derives binary fixtures from the original proofs. **Do not run `prepare:lab`, `prepare:digest`, or the historical recovery launcher for this upgrade.** If the gate fails, stop before serving the new candidate.

After it passes, run `npm run serve` in the existing installation and reuse the existing HTTPS tunnel. The footer must say Lab 0.6.0.

## First comparison

Use fixed-base verification, 2 public inputs, **40 checks/s**, and the same duration and telemetry setting. Compare JSON/polling against binary/event-driven. Reverse order and repeat; the previous controls varied by about 26%. Change only one setting at a time when isolating its effect. A 20 checks/s test remains a synthetic rate scenario until an actual joint transition circuit and its protocol adapters are available.

Exports include all workload flags, original/derivative fixture identities, packet lengths, scheduler timer requests, deadlines, backlog and separate stage diagnostics. Event-driven telemetry collects progress-message delivery lag rather than a periodic heartbeat. Neither timing mode establishes CPU usage, battery life, production bandwidth, proving capacity or full-validator performance.

## Validation

```sh
npm run check:local
npm run build:verifier
```

Local tests require no crypto dependencies and use explicit scheduler/UI doubles. The expanded build gate runs actual BLS12-381 proof and binary/reference agreement checks in the prepared installation. This authoring environment has no generated proof fixtures and npm package download returns HTTP 403; it cannot run that gate here. Current qualification is recorded in `results/qualification-status.json`.

## Implementation map

| File | Responsibility |
| --- | --- |
| `src/binary.mjs` | Strict binary packet and fixture codecs |
| `src/crypto.mjs` | JSON/binary prepared verification with unchanged cryptographic checks |
| `src/load.mjs` | Absolute-deadline polling/event-driven load scheduler |
| `src/events.mjs` | Single deadline timer and buffer ownership transfer |
| `src/pipeline.mjs` | Canonical joint header, gated receiver and bounded fallback planner |
| `tools/binary-checks.mjs` | Actual-crypto binary/reference checks |
| `tools/build-binary-fixtures.mjs` | Derive binary fixtures without regenerating proofs |
| `web/` | Workload controls, worker, lifecycle handling and exports |
| `producer/` | Existing authenticated pending-index prototype |

[Historical setup and implementation notes](HISTORY_PRE_0_6.md) are retained for reference; their version-specific upgrade and measurement instructions are superseded by the current guide. The existing mathematical notes and index prototype describe component results rather than complete ORDER/EXEC circuits.

snarkjs is GPL-3.0. Built bundles retain linked legal comments and dependency licenses.
