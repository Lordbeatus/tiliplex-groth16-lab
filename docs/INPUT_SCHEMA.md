# Public inputs are still a protocol decision

Revision 17 describes a public header with domain/context fields, counters and kind, epoch/generation/slot/bucket identifiers, progress values, roots, prefix counters, typed descriptors and a resource vector. It does not freeze every byte width, the resource-vector length or the complete field-element packing. Therefore none of this lab's input counts is advertised as the exact production schema.

The proposed baseline is Groth16 over BLS12-381. Its scalar field is about 255 bits. A generic 256-bit commitment must **not** be silently reduced modulo that field: two different commitments could obtain the same public value. A simple injective encoding is two 128-bit limbs. The circuit must constrain their ranges and reconstruct the same bytes that the host commits to.

| Candidate field | Candidate encoding | Circuit/host requirement |
| --- | --- | --- |
| 256-bit hash/root | Two 128-bit limbs | Range checks and fixed byte order |
| At-most-64-bit counter | One scalar field element | Actual semantic range check |
| Kind/type tag | One element | Enumerated valid values |
| Descriptor containing root, type, count, expanded-byte length | Five elements if the latter three fit their agreed scalar ranges | No unbound descriptor fields |
| Variable resource vector | Fixed-length schema with bounded entries | Agree length, order, units and overflow rules |

This is a candidate encoding, not a schema change. A reviewed serializer, inverse parser and corresponding circuit constraints must be committed together. Protocol domain, network identity, proof kind and version must be bound to prevent cross-context reuse. A verifier-key identity must select the correct relation.

The original Squares workload sweep is 1 (minimal control), 16, 32, 64 and 128 public values. A separate digest-v2 lab circuit exposes exactly two 128-bit fields for the SHA-256 of a complete 64-byte synthetic header; it is not the final protocol schema. The default is 64. Small toy proofs can measure verification cost for a given curve, implementation and public-input size because circuit size is not directly replayed by the Groth16 verifier. They cannot establish the cost of proving the real circuit, and matching the count alone does not guarantee identical implementation/cache behavior.

The backend receives JSON decimal field elements and uncompressed affine point coordinates. This lab does not implement the proposed compressed network format. Its bytes on disk and fixture-download size must not be confused with the nominal 192-byte compressed BLS12-381 Groth16 proof body. Public statements, verification keys, framing and network overhead are additional.
