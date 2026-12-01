export const BUILD_ID='pairing-v11-20261126-01';
export const PARENT='v10-reuse-control';
export const VARIANTS=Object.freeze({
 'v8-control':{label:'Exact v8 anchor'},
 'v10-reuse-control':{label:'Exact v10 G2-reuse parent'},
 'lazy-fp2':{label:'Delayed reduction · Fp2',kernel:'lazy-fp2'},
 'lazy-fp12':{label:'Delayed reduction · Fp12',kernel:'lazy-fp12'},
 'lazy-sparse':{label:'Delayed reduction · sparse lines',kernel:'lazy-sparse'}
});
export const CANDIDATES=Object.keys(VARIANTS).filter(x=>x!=='v8-control'&&x!==PARENT);
