export const BUILD_ID="pairing-v13-20261127-01";
export const PARENT="v10-reuse-control";
export const VARIANTS=Object.freeze({
  "v8-control": {
    "label": "Exact v8 anchor"
  },
  "v10-reuse-control": {
    "label": "Exact v10 G2-reuse parent"
  },
  "arithmetic": {
    "label": "Arithmetic changes",
    "kernel": "arithmetic",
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
      "fe": true,
      "new": {
        "fp2Square": true,
        "norm": true,
        "nonresidue": true,
        "linear": true,
        "inverse6": true,
        "aliasConjugate": true,
        "snapshotPointers": true,
        "denominatorScale": true,
        "streamSeed": true,
        "borrowSnapshot": true,
        "psi": true,
        "directPhi": true,
        "mulXCopies": true,
        "readdition": true
      }
    },
    "rationale": "New v13 arithmetic implementation; full validation and fixed-base tables retained; phone performance unmeasured."
  },
  "runtime": {
    "label": "Resident verification",
    "kernel": "runtime",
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
      "fe": true,
      "new": {
        "residentMsm": true,
        "affineTables": true,
        "seedIc": true,
        "residentPrep": true,
        "binaryCodec": true,
        "syncCheck": true,
        "dedupCurveChecks": true
      }
    },
    "rationale": "New v13 runtime implementation; full validation and fixed-base tables retained; phone performance unmeasured."
  },
  "combined": {
    "label": "Arithmetic + resident verification",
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
        "snapshots": 4
      },
      "inverse": true,
      "layout": true,
      "fe": true,
      "new": {
        "fp2Square": true,
        "norm": true,
        "nonresidue": true,
        "linear": true,
        "inverse6": true,
        "aliasConjugate": true,
        "snapshotPointers": true,
        "denominatorScale": true,
        "streamSeed": true,
        "borrowSnapshot": true,
        "psi": true,
        "directPhi": true,
        "mulXCopies": true,
        "readdition": true,
        "residentMsm": true,
        "affineTables": true,
        "seedIc": true,
        "residentPrep": true,
        "binaryCodec": true,
        "syncCheck": true,
        "dedupCurveChecks": true
      }
    },
    "rationale": "New v13 combined implementation; full validation and fixed-base tables retained; phone performance unmeasured."
  }
});
export const CANDIDATES=["arithmetic","runtime","combined"];
