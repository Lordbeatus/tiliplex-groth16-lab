import test from 'node:test';import assert from 'node:assert/strict';
import {createDeadlineWaiter,transferPacket} from '../src/events.mjs';
test('deadline waiter uses one timer and abort wakes it without polling',async()=>{
  const timers=new Map();let id=0;
  const w=createDeadlineWaiter({set:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clear:id=>timers.delete(id)});
  const p=w.sleep(50);assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,50);
  assert.throws(()=>w.sleep(10));w.wake();await p;assert.equal(timers.size,0);
  const next=w.sleep(25);const callback=[...timers.values()][0].fn;callback();await next;
  w.close();assert.throws(()=>w.sleep(-1));
});
test('proof packet ownership is transferred and sender cannot retain a mutable byte alias',()=>{
  let received;const buffer=new Uint8Array([1,2,3]).buffer;
  transferPacket({postMessage:(m,transfer)=>{received=structuredClone(m,{transfer});}},buffer,{id:'fixture'});
  assert.equal(buffer.byteLength,0);assert.deepEqual([...new Uint8Array(received.buffer)],[1,2,3]);assert.equal(received.metadata.id,'fixture');
  assert.throws(()=>transferPacket({},new ArrayBuffer(1)));
  assert.throws(()=>transferPacket({postMessage(){}},new SharedArrayBuffer(1)));
});
