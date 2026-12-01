import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {R1CS,writeR1CS,writeWitness} from '../src/joint/r1cs.mjs';
import {checkSerialized} from '../src/joint/serialized-check.mjs';
test('actual serialized R1CS and WTNS evaluate correctly and reject a changed witness',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'tiliplex-r1cs-'));try{
    const constraints=path.join(dir,'constraints.bin'),r1cs=path.join(dir,'circuit.r1cs'),wtns=path.join(dir,'witness.wtns');
    const b=new R1CS({publicValues:[35n,12n],constraintFile:constraints}),x=b.uint(5n,8,'x'),y=b.uint(7n,8,'y');b.eq(b.mul(x,y),b.public[0]);b.eq(b.add(x,y),b.public[1]);
    const summary=b.finish();assert.deepEqual(summary.failed,[]);writeR1CS(r1cs,constraints,summary);writeWitness(wtns,b.values);
    const good=checkSerialized(r1cs,wtns);assert.deepEqual(good.failed,[]);assert.deepEqual(good.publicValues,['35','12']);assert.equal(good.publicOutputs,2);
    const bytes=await readFile(wtns),offset=76+32*b.names.get('x');bytes[offset]^=1;await writeFile(wtns,bytes);
    assert.ok(checkSerialized(r1cs,wtns).failed.length>0);
  }finally{await rm(dir,{recursive:true,force:true});}
});
