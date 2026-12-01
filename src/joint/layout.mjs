import {createHash} from 'node:crypto';
import {ZERO,TX_BYTES,PENDING_BYTES,RECEIPT_BYTES,CHUNK_BYTES,uintBytes,rootBytes,hash,hexHash,transactionBytes,signedHeaderBytes,orderBytes,executionBytes,orderRoot,executionRoot,sequenceRoot,receiptRoot,outputRoot} from './model.mjs';
export const MODE=Object.freeze({ORDER:0,EXEC:1,JOINT:2});
export const orderSize=c=>8+8+64+1+c.core.pendingCapacity*PENDING_BYTES+c.core.historyCapacity*TX_BYTES+c.core.authors.length*(57+c.core.seenCapacity*32);
export const executionSize=c=>8+32+c.core.accounts.length*8+16+c.ticketCount+c.core.historyCapacity*RECEIPT_BYTES;
export const requestSize=c=>c.core.authors.length*(1+CHUNK_BYTES+64)+1+TX_BYTES+c.core.authors.length*65+c.core.authors.length*(1+CHUNK_BYTES+64)+1+8+96+c.core.authors.length*65;
export function requestBytes(c,r){
  if(!r)return Buffer.alloc(requestSize(c));
  const chunk=x=>x?.advanced?Buffer.concat([Buffer.from([1]),signedHeaderBytes(x.header),Buffer.from(x.signature,'hex')]):Buffer.alloc(1+CHUNK_BYTES+64);
  const cert=v=>v?.selected?Buffer.concat([Buffer.from([1]),Buffer.from(v.signature,'hex')]):Buffer.alloc(65);
  const receipts=r.fresh?.receipts??[];
  const parts=[...r.chunks.map(chunk),Buffer.from([r.fresh?1:0]),r.fresh?transactionBytes(r.fresh.tx):Buffer.alloc(TX_BYTES),...c.core.authors.map((_,i)=>cert(r.fresh?.admission[i])),...c.core.authors.map((_,i)=>receipts[i]?.selected?Buffer.concat([Buffer.from([1]),signedHeaderBytes(receipts[i].header),Buffer.from(receipts[i].signature,'hex')]):Buffer.alloc(1+CHUNK_BYTES+64))];
  const x=r.checkpoint;parts.push(Buffer.from([x?1:0]),x?Buffer.concat([uintBytes(x.position,8),rootBytes(x.sequenceRoot),rootBytes(x.stateRoot),rootBytes(x.receiptRoot)]):Buffer.alloc(104),...c.core.authors.map((_,i)=>cert(x?.certificate[i])));
  const result=Buffer.concat(parts);if(result.length!==requestSize(c))throw Error('Request layout mismatch');return result;
}
export function normalizeWitness(c,w,mode=w.mode??'JOINT'){
  if(!(mode in MODE))throw Error('Unknown proof kind');const order=mode!=='EXEC',execution=mode!=='ORDER';
  const history=execution?(w.history??w.orderBefore.history):[];
  return {...w,mode,orderBefore:order?w.orderBefore:null,orderAfter:order?w.orderAfter:null,request:order?w.request:null,executionBefore:execution?w.executionBefore:null,executionAfter:execution?w.executionAfter:null,history,finalizedThrough:BigInt(w.finalizedThrough??w.request?.finalizedThrough??history.length)};
}
export function privateParts(c,w){
  return {
    orderBefore:w.orderBefore?orderBytes(c,w.orderBefore):Buffer.alloc(orderSize(c)),
    orderAfter:w.orderAfter?orderBytes(c,w.orderAfter):Buffer.alloc(orderSize(c)),
    executionBefore:w.executionBefore?executionBytes(c,w.executionBefore):Buffer.alloc(executionSize(c)),
    executionAfter:w.executionAfter?executionBytes(c,w.executionAfter):Buffer.alloc(executionSize(c)),
    request:requestBytes(c,w.request),
    history:Buffer.concat([uintBytes(w.history.length,8),...Array.from({length:c.core.historyCapacity},(_,i)=>w.history[i]?transactionBytes(w.history[i]):Buffer.alloc(TX_BYTES))]),
  };
}
export function nativeHeader(c,raw,mode=raw.mode??'JOINT'){
  const w=normalizeWitness(c,raw,mode),p=privateParts(c,w),o=w.orderBefore,after=w.orderAfter,e=w.executionBefore,next=w.executionAfter;
  const oldHistory=o?.history??w.history,finalRoot=sequenceRoot(c,oldHistory.slice(0,Number(w.finalizedThrough)));
  const oldOrderRoot=o?orderRoot(c,o):ZERO,oldExecRoot=e?executionRoot(c,e):ZERO;
  // Acyclic typed references to complete objects already committed by their
  // canonical hashes. Do not hash all predecessor/successor state bytes twice.
  const requestRoot=hexHash('REQUEST',p.request);
  const inputRoot=hexHash('INPUTS',rootBytes(c.digest),rootBytes(oldOrderRoot),rootBytes(oldExecRoot),rootBytes(requestRoot),rootBytes(finalRoot),uintBytes(w.finalizedThrough,8));
  const custody=hexHash('CUSTODY',rootBytes(c.digest),rootBytes(oldOrderRoot),rootBytes(oldExecRoot),rootBytes(inputRoot));
  const fields=[
    Buffer.from('TLPJ0001'),rootBytes(c.digest),rootBytes(c.core.programId),Buffer.from([MODE[w.mode]]),
    rootBytes(oldOrderRoot),rootBytes(after?orderRoot(c,after):ZERO),
    rootBytes(o?sequenceRoot(c,o.history):ZERO),rootBytes(after?sequenceRoot(c,after.history):ZERO),
    uintBytes(o?.history.length??0,8),uintBytes(after?.history.length??0,8),uintBytes(after?.z??0n,8),
    rootBytes(after?.creditStateRoot??ZERO),rootBytes(after?.creditReceiptRoot??ZERO),
    rootBytes(oldExecRoot),rootBytes(next?executionRoot(c,next):ZERO),
    rootBytes(e?.sequenceRoot??ZERO),rootBytes(next?.sequenceRoot??ZERO),uintBytes(e?.p??0n,8),uintBytes(next?.p??0n,8),
    rootBytes(e?receiptRoot(c,e):ZERO),rootBytes(next?receiptRoot(c,next):ZERO),
    rootBytes(finalRoot),uintBytes(w.finalizedThrough,8),rootBytes(inputRoot),rootBytes(custody),
    rootBytes(o?outputRoot(c,w.orderOutput??after.history.slice(o.history.length)):ZERO),
  ];
  const header=Buffer.concat(fields);return {header,witness:w,parts:p,custodyRoot:custody,inputRoot};
}
export function publicSignals(header){
  const digest=createHash('sha256').update('TILIPLEX-PUBLIC-v18').update(uintBytes(header.length,4)).update(header).digest();
  return [BigInt('0x'+digest.subarray(0,16).toString('hex')),BigInt('0x'+digest.subarray(16).toString('hex'))];
}
