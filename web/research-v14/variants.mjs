export const BUILD_ID="pairing-v14-20261127-01";
export const PARENT="v12-fe-control";
export const VARIANTS=Object.freeze({
  "v8-control": {
    "label": "Exact v8 anchor"
  },
  "v12-fe-control": {
    "label": "Exact v12 fast FE parent"
  },
  "fe-adapter": {
    "label": "Fast FE + adapter only",
    "kernel": "fe-adapter",
    "normalizedFixedLines": false,
    "configuration": {
      "arithmeticBase": "v12-fe-compact",
      "flags": {},
      "lazyTowerInstalled": false
    },
    "rationale": "Controlled rebase onto the measured v12 FE arithmetic, with the original field and Miller functions retained. Full validation and fixed-base tables remain enabled. Phone performance unmeasured."
  },
  "fe-runtime": {
    "label": "Fast FE + resident runtime",
    "kernel": "fe-runtime",
    "normalizedFixedLines": false,
    "configuration": {
      "arithmeticBase": "v12-fe-compact",
      "flags": {
        "residentMsm": true,
        "affineTables": true,
        "seedIc": true,
        "residentPrep": true,
        "binaryCodec": true,
        "syncCheck": true,
        "dedupCurveChecks": true
      },
      "lazyTowerInstalled": false
    },
    "rationale": "Controlled rebase onto the measured v12 FE arithmetic, with the original field and Miller functions retained. Full validation and fixed-base tables remain enabled. Phone performance unmeasured."
  },
  "fe-runtime-groups": {
    "label": "Fast FE + runtime + subgroup scheduling",
    "kernel": "fe-runtime-groups",
    "normalizedFixedLines": false,
    "configuration": {
      "arithmeticBase": "v12-fe-compact",
      "flags": {
        "residentMsm": true,
        "affineTables": true,
        "seedIc": true,
        "residentPrep": true,
        "binaryCodec": true,
        "syncCheck": true,
        "dedupCurveChecks": true,
        "psi": true,
        "directPhi": true,
        "mulXCopies": true,
        "readdition": true
      },
      "lazyTowerInstalled": false
    },
    "rationale": "Controlled rebase onto the measured v12 FE arithmetic, with the original field and Miller functions retained. Full validation and fixed-base tables remain enabled. Phone performance unmeasured."
  }
});
export const CANDIDATES=["fe-adapter","fe-runtime","fe-runtime-groups"];
