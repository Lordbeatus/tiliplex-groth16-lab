export const BUILD_ID="pairing-v16-20261130-01";
export const PARENT="v15-control";
export const VARIANTS={
  "v8-control": {
    "label": "Exact v8 anchor",
    "batch": 1
  },
  "v15-control": {
    "label": "Exact v15 standalone",
    "batch": 1
  },
  "quotient-unrolled": {
    "label": "Smaller witness · unrolled",
    "kernel": "quotient-unrolled",
    "batch": 1,
    "configuration": {
      "schedule": "unrolled"
    },
    "fixture": "quotient"
  },
  "quotient-runs": {
    "label": "Smaller witness · compact",
    "kernel": "quotient-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs"
    },
    "fixture": "quotient"
  },
  "quotient-tile4": {
    "label": "Smaller witness · partial unroll",
    "kernel": "quotient-tile4",
    "batch": 1,
    "configuration": {
      "schedule": "tile4"
    },
    "fixture": "quotient"
  },
  "resident30-runs": {
    "label": "Resident 30-bit · scalar",
    "kernel": "resident30-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "bits": 30
    },
    "fixture": "quotient"
  },
  "resident30-simd-runs": {
    "label": "Resident 30-bit · SIMD",
    "kernel": "resident30-simd-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "bits": 30,
      "simd": true
    },
    "fixture": "quotient"
  },
  "resident29-runs": {
    "label": "Resident 29-bit · scalar",
    "kernel": "resident29-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "bits": 29
    },
    "fixture": "quotient"
  },
  "resident29-simd-runs": {
    "label": "Resident 29-bit · SIMD",
    "kernel": "resident29-simd-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "bits": 29,
      "simd": true
    },
    "fixture": "quotient"
  },
  "gt-quotient-runs": {
    "label": "GT tables + compact witness",
    "kernel": "gt-quotient-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "gt": 8
    },
    "fixture": "gt"
  },
  "gt-resident30-runs": {
    "label": "GT + resident scalar",
    "kernel": "gt-resident30-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "gt": 8,
      "bits": 30
    },
    "fixture": "gt"
  },
  "gt-resident30-simd-runs": {
    "label": "GT + resident SIMD",
    "kernel": "gt-resident30-simd-runs",
    "batch": 1,
    "configuration": {
      "schedule": "runs",
      "gt": 8,
      "bits": 30,
      "simd": true
    },
    "fixture": "gt"
  },
  "batch2": {
    "label": "Randomized groups of two",
    "kernel": "batch2",
    "batch": 2,
    "configuration": {
      "batch": 2
    },
    "fixture": "plain"
  },
  "batch4": {
    "label": "Randomized groups of four",
    "kernel": "batch4",
    "batch": 4,
    "configuration": {
      "batch": 4
    },
    "fixture": "plain"
  },
  "gt-full": {
    "label": "GT tables · full exponent",
    "kernel": "gt-full",
    "batch": 1,
    "configuration": {
      "gt": 8,
      "full": true
    },
    "fixture": "plain"
  }
};
export const CANDIDATES=["quotient-unrolled","quotient-runs","quotient-tile4","resident30-runs","resident30-simd-runs","resident29-runs","resident29-simd-runs","gt-quotient-runs","gt-resident30-runs","gt-resident30-simd-runs","batch2","batch4","gt-full"];
