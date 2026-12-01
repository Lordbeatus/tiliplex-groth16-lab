export const BUILD_ID='pairing-v9-20261126-01';
export const VARIANTS=Object.freeze({
  'v8-control':{label:'V8 measured control'},
  pairing:{label:'V9 · fixed lines + G2 reuse',kernel:'pairing',shared:true,pointChecks:'wasm'},
  chain:{label:'V9 · plus shorter final exponent',kernel:'chain',shared:true,pointChecks:'wasm'},
  tower:{label:'V9 · plus tower arithmetic',kernel:'tower',shared:true,pointChecks:'wasm'},
  literal:{label:'V9 · plus modulus constants',kernel:'literal',shared:true,pointChecks:'wasm'}
});
export const CANDIDATES=Object.keys(VARIANTS).filter(x=>x!=='v8-control');
