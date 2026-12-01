export const BUILD_ID='pairing-v10-20261126-01';
export const VARIANTS=Object.freeze({
 'v8-control':{label:'V8 control'},
 lines:{label:'Fixed lines only',kernel:'lines'},
 reuse:{label:'G2 reuse only',kernel:'reuse'},
 pairing:{label:'V9 measured combination'},
 compact:{label:'V9 + compact Miller loop',kernel:'compact'},
 cached:{label:'V9 + multiplier layout',kernel:'cached'},
 inverse:{label:'V9 + binary inversion',kernel:'inverse'},
 combined:{label:'V9 + all three prototypes',kernel:'combined'}
});
export const CANDIDATES=Object.keys(VARIANTS).filter(x=>x!=='v8-control');
