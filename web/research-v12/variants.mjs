export const BUILD_ID="pairing-v12-20261126-01";
export const PARENT="v10-reuse-control";
export const VARIANTS=Object.freeze({
  "v8-control": {
    "label": "Exact v8 anchor"
  },
  "v10-reuse-control": {
    "label": "Exact v10 G2-reuse parent"
  },
  "fe-compact": {
    "label": "FE copies + norm batch",
    "kernel": "fe-compact",
    "normalizedFixedLines": false,
    "configuration": {
      "tower": "none",
      "lines": "original",
      "finalexp": {
        "directOutput": true,
        "normBatch": true,
        "snapshots": 3
      }
    },
    "rationale": "Conservative FE-only ablation against the exact original-parent algorithm; removes compressed-square copies and batches inversions through Fp norms. No new Miller or global lazy tower."
  },
  "field-memory": {
    "label": "Lazy field + memory changes",
    "kernel": "field-memory",
    "normalizedFixedLines": false,
    "configuration": {
      "tower": "fp12",
      "lines": "original",
      "field": {
        "redc": "stream",
        "halfCorrection": true
      },
      "runtime": {
        "pairedWideLoads": true,
        "fusedWideNonresidue": true
      }
    },
    "rationale": "Against v11 lazy-fp12: stream standalone REDC through locals, correct only high qR limbs, pair wide input loads and fuse nonresidue memory passes. Same original Miller schedule."
  },
  "combined": {
    "label": "Normalized lines + field + FE",
    "kernel": "combined",
    "normalizedFixedLines": true,
    "configuration": {
      "tower": "fp12",
      "lines": "lazy-normalized",
      "field": {
        "redc": "stream",
        "halfCorrection": true
      },
      "runtime": {
        "pairedWideLoads": true,
        "fusedWideNonresidue": true
      },
      "finalexp": {
        "directOutput": true,
        "normBatch": true,
        "snapshots": 3
      }
    },
    "rationale": "Against field-memory: combine lazy normalized fixed lines with the direct-output/norm-batch FE changes. Individual and joint effects are separately validated in the host correctness matrix; all validation and fixed-base tables remain enabled."
  },
  "extended-combined": {
    "label": "Complete arithmetic combination",
    "kernel": "extended-combined",
    "normalizedFixedLines": true,
    "configuration": {
      "tower": "fp12",
      "lines": "lazy-normalized",
      "field": {
        "redc": "stream",
        "halfCorrection": true
      },
      "runtime": {
        "pairedWideLoads": true,
        "fusedWideNonresidue": true
      },
      "finalexp": {
        "directOutput": true,
        "normBatch": true,
        "snapshots": 4
      },
      "inverse": true,
      "layout": true,
      "fe": true
    },
    "rationale": "Against combined: add existing binary inverse, cached multiplier layout, fused easy projection, Frobenius specialization and a fourth norm snapshot as one bundle. Minimum measured digit-product work in this matrix; no prediction of phone speed."
  }
});
export const CANDIDATES=["fe-compact","field-memory","combined","extended-combined"];
