// Fixed-key setup only. Never change original coefficient buffers on failure.
export function normalizeFixedQ(curve,original,{forceZeroForTesting=false}={}){
 const {tm}=curve,e=tm.instance.exports;
 if(tm.oldPFree!==0)throw Error('Fixed-line setup needs exclusive initialization');
 const start=tm.u32[0],copy=tm.allocBuff(tm.getBuff(original,20448)),inverse=tm.alloc(96);
 if(inverse+96>tm.memory.buffer.byteLength)throw Error('Insufficient fixed-line normalization memory');
 if(forceZeroForTesting)e.f2m_zero(copy+288+192);
 // Scan BEFORE changes, and return no pointer for the exceptional key.
 for(let j=0;j<68;j++)if(e.f2m_isZero(copy+288+j*288+192)){tm.u32[0]=start;return null;}
 for(let j=0;j<68;j++){
  const p=copy+288+j*288;e.f2m_inverse(p+192,inverse);e.f2m_mul(p,inverse,p);e.f2m_mul(p+96,inverse,p+96);e.f2m_one(p+192);
 }
 return copy;
}
