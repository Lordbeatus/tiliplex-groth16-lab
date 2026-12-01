export const VARIANTS=Object.freeze({
  control:{label:'Old fixed-base control'},
  resident:{label:'Private engine + resident buffers',kernel:'original',shared:false,pointChecks:'noble'},
  miller:{label:'Buffers + shared Miller loop',kernel:'original',shared:true,pointChecks:'noble'},
  compressed:{label:'Buffers + compressed exponentiation',kernel:'compressed',shared:false,pointChecks:'noble'},
  combined:{label:'Both arithmetic changes',kernel:'compressed',shared:true,pointChecks:'noble'},
  'combined-wasm':{label:'Both + WASM point checks',kernel:'compressed',shared:true,pointChecks:'wasm'},
  reduced30:{label:'Combined + 30-bit multiplication',kernel:'reduced30',shared:true,pointChecks:'wasm'},
  reduced29:{label:'Combined + 29-bit multiplication',kernel:'reduced29',shared:true,pointChecks:'wasm'}
});
export const CANDIDATES=Object.keys(VARIANTS).filter(x=>x!=='control');
