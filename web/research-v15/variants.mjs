export const BUILD_ID="pairing-v15-20261130-01";
export const PARENT="v14-fe-control";
export const VARIANTS=Object.freeze({
  "v8-control": {
    "label": "Exact v8 anchor"
  },
  "v14-fe-control": {
    "label": "Exact v14 adapter parent"
  },
  "standalone": {
    "label": "Separate residue check",
    "kernel": "standalone",
    "normalizedFixedLines": false,
    "configuration": {
      "arithmeticBase": "v12-fe-compact",
      "residueMode": "standalone",
      "groups": false,
      "hintBytes": 864,
      "lazyTowerInstalled": false
    },
    "rationale": "Experimental checked witness adds 864 bytes and producer work; unchanged original proof checks, fixed-base tables and 40 checks/s. Phone speed unmeasured."
  },
  "embedded": {
    "label": "Residue embedded in Miller loop",
    "kernel": "embedded",
    "normalizedFixedLines": false,
    "configuration": {
      "arithmeticBase": "v12-fe-compact",
      "residueMode": "embedded",
      "groups": false,
      "hintBytes": 864,
      "lazyTowerInstalled": false
    },
    "rationale": "Experimental checked witness adds 864 bytes and producer work; unchanged original proof checks, fixed-base tables and 40 checks/s. Phone speed unmeasured."
  },
  "embedded-groups": {
    "label": "Embedded residue + subgroup refinements",
    "kernel": "embedded-groups",
    "normalizedFixedLines": false,
    "configuration": {
      "arithmeticBase": "v12-fe-compact",
      "residueMode": "embedded",
      "groups": true,
      "hintBytes": 864,
      "lazyTowerInstalled": false
    },
    "rationale": "Experimental checked witness adds 864 bytes and producer work; unchanged original proof checks, fixed-base tables and 40 checks/s. Phone speed unmeasured."
  }
});
export const CANDIDATES=["standalone","embedded","embedded-groups"];
