// Three-term Groth16 pairing equation using ffjavascript's public WASM API.
// The caller validates the key and proof points; X is locally computed and may
// legitimately be the identity. This module never accepts a supplied GT target.
export function prepareThreeTermPairing(curve, {alpha, beta, gamma, delta}) {
  for (const name of ['pairing', 'prepareG1', 'prepareG2', 'millerLoop', 'finalExponentiation']) {
    if (typeof curve[name] !== 'function') throw Error('Unsupported curve API: ' + name);
  }
  const {G1, G2, Gt} = curve;
  if (!G1 || !G2 || !Gt || typeof G1.isZero !== 'function' || typeof G2.neg !== 'function' || typeof G1.toAffine !== 'function' || typeof G2.toAffine !== 'function' || typeof G1.toJacobian !== 'function' || typeof G2.toJacobian !== 'function' || typeof Gt.mul !== 'function' || typeof Gt.eq !== 'function') {
    throw Error('Unsupported curve target-field API');
  }
  // Raw preparation consumes Jacobian point buffers. fromObject/neg can return
  // affine buffers, unlike the high-level pairing wrapper's normalized inputs.
  // Never let an affine buffer's missing Z coordinate reach the raw WASM call.
  // Normalize first: MSM/add can produce a non-unit projective Z. The native
  // preparation now always sees explicit (x,y,1), regardless of input format.
  const prepareG1 = p => curve.prepareG1(G1.toJacobian(G1.toAffine(p)));
  const prepareG2 = p => curve.prepareG2(G2.toJacobian(G2.toAffine(p)));
  // These values depend exclusively on the cloned, validated verification key.
  const alphaBeta = curve.pairing(alpha, beta);
  const negativeGamma = prepareG2(G2.neg(gamma));
  const negativeDelta = prepareG2(G2.neg(delta));
  if([alphaBeta,negativeGamma,negativeDelta].some(x=>!Number.isInteger(x?.byteLength)||x.byteLength<=0)) {
    throw Error('Unsupported prepared-pairing API: synchronous field/preparation buffers required');
  }
  // This is initialization work. Check the raw API path against the high-level
  // library pairing BEFORE accepting this adapter or timing any proof calls.
  const preparedTarget = curve.finalExponentiation(curve.millerLoop(prepareG1(alpha), prepareG2(beta)));
  if(!Gt.eq(preparedTarget,alphaBeta)) {
    throw Error('Prepared pairing API mismatch: Jacobian prepare/Miller/final-exponentiation differs from curve.pairing');
  }
  function loop(p, preparedQ) {
    // In particular, X = IC_0 + sum(s_i IC_i) is allowed to be zero.
    if (G1.isZero(p)) return Gt.one;
    return curve.millerLoop(prepareG1(p), preparedQ);
  }
  return {
    check(a, b, x, c) {
      // Three Miller terms and ONE final exponentiation, not three complete
      // pairings. Prepared G2 values are retained; proof data are never cached.
      const ab = loop(a, prepareG2(b));
      const xGamma = loop(x, negativeGamma);
      const cDelta = loop(c, negativeDelta);
      const product = Gt.mul(Gt.mul(ab, xGamma), cDelta);
      return Gt.eq(curve.finalExponentiation(product), alphaBeta);
    },
    preparation: {
      fixedTargetPairing: true,
      negativeGammaPrepared: true,
      negativeDeltaPrepared: true,
      pointPreparationFormat: 'jacobian',
      rawPairingApiCrossChecked: true,
      preparedPairingBytes: alphaBeta.byteLength + negativeGamma.byteLength + negativeDelta.byteLength,
      millerLoopSchedule: 'sequential public WASM API; MSM uses the selected engine',
    },
  };
}
