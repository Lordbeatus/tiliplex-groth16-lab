# Recorded measurements

These are actual local Node/SHA-256 measurements, not chain TPS, cryptographic prover timing, or iPhone results. The operation consumes already-pending records; new admissions, authorization, execution and networking are absent.

Host: AMD EPYC 9V74 80-Core Processor; v24.22.1; linux/x64. The runtime reported 9 logical CPUs. Three warm repetitions per case; table timings are medians. Shared-host noise is not controlled.

| Pending records | Selected records | Witness nodes | JSON witness bytes | Producer witness (ms) | Parse + replay verifier (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 1 | 41 | 9,876 | 0.112 | 0.290 |
| 1,000 | 64 | 520 | 123,781 | 4.302 | 6.098 |
| 1,000 | 1,000 | 2,000 | 569,033 | 56.115 | 66.503 |
| 10,000 | 1 | 49 | 11,752 | 0.097 | 0.335 |
| 10,000 | 64 | 946 | 220,345 | 5.604 | 9.165 |
| 10,000 | 1,024 | 6,855 | 1,644,213 | 91.451 | 121.208 |
| 100,000 | 1 | 66 | 15,794 | 0.115 | 0.362 |
| 100,000 | 64 | 1,380 | 319,072 | 7.724 | 12.656 |
| 100,000 | 1,024 | 13,440 | 3,131,739 | 143.230 | 193.744 |

For 100,000 records the full pair of indexes contains 200,000 nodes. A one-record consumption disclosed 66 witness nodes. This demonstrates that this operation does not transmit or replay the full pending state. The witness still grows with the number of changed records, and the producer still stores the full indexes. Raw witness JSON is substantially larger than a succinct proof.

Seeding 100,000 records took 15.359 seconds in this run. This implementation is not evidence of a million-TPS producer. It supplies a testable authenticated-state component whose cost can now be included in a complete producer profile.

Raw repetitions, CPU usage and measurement scope are in `results/producer-index.json`.


## Phone digest control, before fixed-base tables

The user supplied `tiliplex-groth16-2026-11-24T22-54-03-541Z.json` from the iPhone browser. Lab 0.4.6, circuit `tiliplex.lab.header-sha256-64.v2`, mode `three-term`, 2 public fields, 40 checks/s, 300 seconds. It completed 12,000/12,000 checks, zero deadline misses, ending backlog 0, mean 11.1549017 ms, p99 13.10 ms, and max 16.54 ms. All 45 correctness checks and 50 differential checks passed. Fixture SHA-256: `b2a251a20df6886b197ed3600a57f247b6a0d42e6061455d335f4f858b3d14ba`.

This establishes measured service at that offered load under that finite, cycling-fixture workload. It does not measure maximum device capacity, CPU/battery, producer throughput, consensus or transaction execution. The new 0.5.0 fixed-base candidate must be compared separately using the same fixture bytes and workload. No candidate phone result has been received.
