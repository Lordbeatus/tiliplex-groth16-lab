pragma circom 2.1.6;
include "sha256.circom";

// Lab-only fixed header: previous root (32 bytes) || body root (32 bytes).
// header is private; d0,d1 are the only public field elements.
template HeaderDigest() {
    signal input header[64];
    signal output d0;
    signal output d1;
    signal byteBits[64][8];
    component sha = Sha256(512);
    for (var i = 0; i < 64; i++) {
        var decoded = 0;
        for (var j = 0; j < 8; j++) {
            byteBits[i][j] <-- (header[i] >> j) & 1;
            byteBits[i][j] * (byteBits[i][j]-1) === 0;
            decoded += byteBits[i][j] * (2 ** j);
            sha.in[i*8+7-j] <== byteBits[i][j];
        }
        header[i] === decoded;
    }
    // Sha256.out is already in digest reading order (most-significant bit
    // first). Do not reverse individual 32-bit words here.
    var lo = 0;
    var hi = 0;
    for (var k = 0; k < 128; k++) {
        lo += sha.out[k] * (2 ** (127-k));
        hi += sha.out[k+128] * (2 ** (127-k));
    }
    d0 <== lo;
    d1 <== hi;
}
component main = HeaderDigest();
