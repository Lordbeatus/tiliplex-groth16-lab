// Expensive real-constraint preflight, separate from the fast logic test suite.
import {R1CS} from '../src/joint/r1cs.mjs';
import {fixtureKey} from '../src/joint/ed25519.mjs';
import {verifySignatureCircuit} from '../src/joint/ed25519-r1cs.mjs';
import {performance} from 'node:perf_hooks';
const key=fixtureKey('constraint-preflight'),message=Buffer.alloc(32,29),signature=key.sign(message),b=new R1CS({publicValues:[]});
const at=performance.now();
verifySignatureCircuit(b,{publicKeys:[key.publicKey],keyIndex:b.c(0),message:b.inputBytes(message,'message'),signature:b.inputBytes(signature,'signature')});
const report=b.finish();console.log(JSON.stringify({...report,elapsedMs:performance.now()-at,scope:'Actual arithmetic constraints on a genuine OpenSSL Ed25519 signature; not a Groth16 proof'},null,2));
if(report.failed.length)process.exitCode=1;
