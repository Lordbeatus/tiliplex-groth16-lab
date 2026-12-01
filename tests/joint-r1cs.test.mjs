import test from 'node:test';import assert from 'node:assert/strict';
import {createHash,verify,createPublicKey} from 'node:crypto';
import {R1CS,PRIME} from '../src/joint/r1cs.mjs';
import {sha256,sha512,digestBytes} from '../src/joint/sha2.mjs';
import {ED_P,ED_G,ED_I,ED_L,edEqual,edMul,fixtureKey,verifyEdSignature} from '../src/joint/ed25519.mjs';
import {EdField} from '../src/joint/ed25519-r1cs.mjs';
test('SHA-256 and SHA-512 constraints agree with native hashing across padding boundaries',()=>{
  for(const length of [0,3,55,56,111,112])for(const [name,gadget] of [['sha256',sha256],['sha512',sha512]]){
    const message=Buffer.from(Array.from({length},(_,i)=>(i*31+7)&255)),b=new R1CS({publicValues:[]});
    const result=gadget(b,b.inputBytes(message,'message'));
    assert.equal(digestBytes(result).toString('hex'),createHash(name).update(message).digest('hex'),name+' '+length);
    assert.deepEqual(b.finish().failed,[]);
  }
});
test('native Ed25519 reference matches OpenSSL on valid and changed messages',()=>{
  assert.equal(edEqual(edMul(ED_G,ED_L),ED_I),true);
  const key=fixtureKey('reference'),message=Buffer.from('Tiliplex complete constrained relation'),signature=key.sign(message);
  assert.equal(verifyEdSignature(key.publicKey,message,signature),true);
  const publicKey=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),key.publicKey]),type:'spki',format:'der'});
  assert.equal(verify(null,message,publicKey,signature),true);
  assert.equal(verifyEdSignature(key.publicKey,Buffer.from('changed'),signature),false);
  const malformed=Buffer.from(signature);malformed.fill(255,32);assert.equal(verifyEdSignature(key.publicKey,message,malformed),false);
});
test('non-native field multiplication/addition carries constrain exact integer arithmetic',()=>{
  for(const [a,c] of [[0n,0n],[1n,ED_P-1n],[ED_P-1n,ED_P-1n],[(1n<<170n)+5n,(1n<<254n)+17n]]){
    const b=new R1CS({publicValues:[]}),f=new EdField(b),x=f.allocate(a),y=f.allocate(c);
    assert.equal(f.mul(x,y).v,a*c%ED_P);assert.equal(f.add(x,y).v,(a+c)%ED_P);assert.equal(f.sub(x,y).v,(a-c+ED_P)%ED_P);
    assert.deepEqual(b.finish().failed,[]);
  }
  assert.ok((1n<<177n)<PRIME);
});
