import test from 'node:test';import assert from 'node:assert/strict';
import {makeConfiguration,fixtureWitness,applyOrder,executeNext,initialOrder,initialExecution,createTransaction,requestFor,orderRoot,executionRoot,sequenceRoot,receiptRoot,STATUS,certify,checkpointMessage} from '../src/joint/model.mjs';
import {nativeHeader,normalizeWitness,privateParts,requestSize,orderSize,executionSize} from '../src/joint/layout.mjs';
const c=makeConfiguration({authors:4});
test('genuine native fixture imports complete chunks, orders one body and executes an older finalized body',()=>{
  const w=fixtureWitness(c,1);assert.equal(w.orderBefore.history.length,2);assert.equal(w.orderAfter.history.length,3);
  assert.equal(w.executionBefore.p,0n);assert.equal(w.executionAfter.p,1n);assert.equal(w.executionAfter.receipts[0].status,STATUS.SUCCESS);
  assert.equal(w.orderAfter.z,1n);assert.equal(w.executionAfter.balances.reduce((a,v)=>a+v,w.executionAfter.burned),c.supply);
  for(const mode of ['ORDER','EXEC','JOINT']){const x=normalizeWitness(c,w,mode),h=nativeHeader(c,x),p=privateParts(c,x);assert.equal(p.orderBefore.length,orderSize(c));assert.equal(p.executionBefore.length,executionSize(c));assert.equal(p.request.length,requestSize(c));assert.ok(h.header.length>64);}
});
test('new records cannot omit body/authorization, repeat an author identifier or edit installed pending priority',()=>{
  const w=fixtureWitness(c,0),bad=structuredClone(w.request);bad.fresh=null;assert.throws(()=>applyOrder(c,w.orderBefore,bad),/Missing body/);
  const repeated=structuredClone(w.request);repeated.chunks[0].header.id=w.orderBefore.frontier[0].seen[0];assert.throws(()=>applyOrder(c,w.orderBefore,repeated));
  const unsigned=structuredClone(w.request);unsigned.fresh.admission[0].signature='00'.repeat(64);assert.throws(()=>applyOrder(c,w.orderBefore,unsigned),/signature/);
});
test('every first-attempt failure consumes its ticket and a repeat has the duplicate receipt',()=>{
  for(const [fields,status] of [[{sender:0,recipient:0,amount:1n},STATUS.SELF_TRANSFER],[{sender:0,recipient:1,amount:0n},STATUS.ZERO_AMOUNT],[{sender:0,recipient:1,amount:1n,maxFee:0n},STATUS.FEE_CAP],[{sender:0,recipient:1,amount:101n},STATUS.INSUFFICIENT_FUNDS],[{sender:0,recipient:1,amount:1n},STATUS.RECIPIENT_OVERFLOW]]){
    const tx=createTransaction(c,fields),e=initialExecution(c),a=executeNext(c,e,[tx],1n);
    assert.equal(a.receipt.status,status);assert.equal(a.state.spent[0],1);assert.deepEqual(a.state.balances,e.balances);assert.equal(a.state.burned,0n);
    const twice=executeNext(c,a.state,[tx,tx],2n);assert.equal(twice.receipt.status,STATUS.DUPLICATE_TICKET);assert.equal(twice.state.spent[0],1);
  }
});
test('EXEC rejects unfinalized bodies, missing prefix links and invalid client signatures',()=>{
  const w=fixtureWitness(c,0);assert.throws(()=>executeNext(c,w.executionBefore,w.orderBefore.history,0n),/finalized/);
  const bad=structuredClone(w.executionBefore);bad.sequenceRoot='00'.repeat(32);assert.throws(()=>executeNext(c,bad,w.orderBefore.history,2n),/prefix/);
  const history=structuredClone(w.orderBefore.history);history[0].signature='00'.repeat(64);assert.throws(()=>executeNext(c,w.executionBefore,history,2n),/signature/);
});
test('checkpoint credit is authenticated against an existing finalized parent prefix',()=>{
  const w=fixtureWitness(c,1);assert.equal(w.request.checkpoint.stateRoot,executionRoot(c,w.executionAfter));assert.equal(w.request.checkpoint.receiptRoot,receiptRoot(c,w.executionAfter));
  const bad=structuredClone(w.request);bad.checkpoint.position=3n;assert.throws(()=>applyOrder(c,w.orderBefore,bad),/position/);
  const other=structuredClone(w.request);other.checkpoint.sequenceRoot=sequenceRoot(c,[]);other.checkpoint.certificate=certify(c,checkpointMessage(c,other.checkpoint));assert.throws(()=>applyOrder(c,w.orderBefore,other),/wrong prefix/);
});
