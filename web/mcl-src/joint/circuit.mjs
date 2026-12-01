// The actual universal ORDER / EXEC / JOINT R1CS. Kind selects legal typed
// transitions; it never selects a hash-only stand-in. All arrays are complete,
// bounded canonical vectors. Authentication jobs use the Ed25519 constraints.
import {R1CS} from './r1cs.mjs';
import {sha256,digestBytes} from './sha2.mjs';
import {verifySignatureCircuit} from './ed25519-r1cs.mjs';
import {fixtureKey} from './ed25519.mjs';
import {MODE,normalizeWitness,privateParts,nativeHeader,publicSignals} from './layout.mjs';
import {ZERO,U64,TX_BYTES,PENDING_BYTES,RECEIPT_BYTES,uintBytes,rootBytes,hash,configurationFromCore} from './model.mjs';
class Reader{
  constructor(b,bytes){this.b=b;this.bytes=bytes;this.at=0;}
  take(n){const out=this.bytes.slice(this.at,this.at+n);this.at+=n;if(out.length!==n)throw Error('Circuit layout truncated');return out;}
  n(n){return this.b.pack(this.take(n).reverse().flat());}
  end(){if(this.at!==this.bytes.length)throw Error('Circuit layout has trailing bytes');}
}
export function buildNativeCircuit(raw,{constraintFile=null,check=true,authentication=true,witnessHints={},progress=()=>{}}={}){
  const c=configurationFromCore(raw.configuration),info=nativeHeader(c,raw),w=info.witness,parts=info.parts;
  const suppliedHeader=raw.publicHeader?Buffer.from(raw.publicHeader,'hex'):info.header;
  const b=new R1CS({publicValues:publicSignals(suppliedHeader),constraintFile,check});
  const N=c.core.authors.length,P=c.core.pendingCapacity,H=c.core.historyCapacity,S=c.core.seenCapacity,A=c.core.accounts.length;
  const constant=bytes=>b.byteConstants(bytes),zero=n=>constant(Buffer.alloc(n));
  const number=(x,width)=>b.bytes(x,width),pack=bytes=>b.pack([...bytes].reverse().flat());
  const req=(a,z,enabled=b.c(1),label='native transition')=>b.constrain(b.sub(a,z),enabled,b.c(0),label);
  const chunks=bytes=>Array.from({length:Math.ceil(bytes.length/31)},(_,i)=>pack(bytes.slice(i*31,(i+1)*31)));
  const eqBytes=(a,z,enabled=b.c(1),label='byte equality')=>{if(a.length!==z.length)throw Error('Mismatched circuit byte vectors');const x=chunks(a),y=chunks(z);for(let i=0;i<x.length;i++)req(x[i],y[i],enabled,label);};
  const equalBytes=(a,z)=>{const x=chunks(a),y=chunks(z);return x.reduce((all,v,i)=>b.mul(all,b.equal(v,y[i])),b.c(1));};
  const selectBytes=(flag,yes,no)=>yes.map((byte,i)=>byte.map((bit,j)=>b.select(flag,bit,no[i][j])));
  const pad=(bytes,active)=>eqBytes(bytes,zero(bytes.length),b.not(active),'canonical inactive padding');
  const bool=x=>b.bit(x),any=xs=>xs.reduce((x,y)=>b.or(x,y),b.c(0));
  const active=(i,count)=>b.lt(i,count,64);
  const bound=(value,max,enable=b.c(1))=>req(b.lt(value,BigInt(max)+1n,64),1,enable,'bounded count');
  const hashBytes=(domain,...vectors)=>{
    const tag=Buffer.from('TILIPLEX-NATIVE-JOINT-v1/'+domain);
    return sha256(b,[...constant(uintBytes(tag.length,2)),...constant(tag),...vectors.flatMap(v=>[...constant(uintBytes(v.length,4)),...v])]);
  };
  const cfg=constant(rootBytes(c.digest)),program=constant(rootBytes(c.core.programId));
  const kind=b.uint(MODE[w.mode],2,'kind');req(b.lt(kind,3,2),1);
  const orderEnabled=b.not(b.equal(kind,MODE.EXEC)),execEnabled=b.not(b.equal(kind,MODE.ORDER)),joint=b.mul(orderEnabled,execEnabled);
  const inputs={};for(const [name,bytes] of Object.entries(parts))inputs[name]=b.inputBytes(bytes,name);
  pad(inputs.orderBefore,orderEnabled);pad(inputs.orderAfter,orderEnabled);pad(inputs.request,orderEnabled);pad(inputs.executionBefore,execEnabled);pad(inputs.executionAfter,execEnabled);pad(inputs.history,execEnabled);
  const finalizedThrough=b.uint(w.finalizedThrough,64,'finalizedThrough');bound(finalizedThrough,H);
  const tx=r=>{const all=r.take(TX_BYTES),v=new Reader(b,all),id=v.take(32),body=v.take(29),q=new Reader(b,body);const value={all,id,body,opcode:q.n(1),sender:q.n(2),recipient:q.n(2),nonce:q.n(8),amount:q.n(8),maxFee:q.n(8),signature:v.take(64)};q.end();v.end();return value;};
  const pending=r=>{const all=r.take(PENDING_BYTES),p=new Reader(b,all),t=tx(p),timestamp=p.n(8),certificate=p.take(32);p.end();return {all,tx:t,timestamp,certificate};};
  const receipt=r=>{const all=r.take(RECEIPT_BYTES),p=new Reader(b,all),value={all,position:p.n(8),id:p.take(32),ticket:p.n(4),status:p.n(1),fee:p.n(8)};p.end();return value;};
  const order=bytes=>{
    const r=new Reader(b,bytes),value={bytes,m:r.n(8),z:r.n(8),creditStateRoot:r.take(32),creditReceiptRoot:r.take(32),pendingCount:r.n(1)};
    value.pending=Array.from({length:P},()=>pending(r));value.history=Array.from({length:H},()=>tx(r));
    value.frontier=Array.from({length:N},()=>({head:r.take(32),counter:r.n(8),records:r.n(8),watermark:r.n(8),seenCount:r.n(1),seen:Array.from({length:S},()=>r.take(32))}));r.end();return value;
  };
  const execution=bytes=>{const r=new Reader(b,bytes),value={bytes,p:r.n(8),sequenceRoot:r.take(32),balances:Array.from({length:A},()=>r.n(8)),burned:r.n(16),spent:Array.from({length:c.ticketCount},()=>bool(r.n(1))),receipts:Array.from({length:H},()=>receipt(r))};r.end();return value;};
  const before=order(inputs.orderBefore),after=order(inputs.orderAfter),oldExec=execution(inputs.executionBefore),nextExec=execution(inputs.executionAfter);
  const hr=new Reader(b,inputs.history),historyCount=hr.n(8),history=Array.from({length:H},()=>tx(hr));hr.end();bound(historyCount,H);
  const header=r=>{const all=r.take(97),p=new Reader(b,all),value={all,counter:p.n(8),previous:p.take(32),first:p.n(8),count:p.n(1),id:p.take(32),timestamp:p.n(8),watermark:p.n(8)};p.end();return value;};
  const rr=new Reader(b,inputs.request);
  const imports=Array.from({length:N},()=>({enabled:bool(rr.n(1)),header:header(rr),signature:rr.take(64)}));
  const fresh={enabled:bool(rr.n(1)),tx:tx(rr),admission:Array.from({length:N},()=>({selected:bool(rr.n(1)),signature:rr.take(64)})),receipts:Array.from({length:N},()=>({selected:bool(rr.n(1)),header:header(rr),signature:rr.take(64)}))};
  const checkpoint={enabled:bool(rr.n(1)),position:rr.n(8),sequenceRoot:rr.take(32),stateRoot:rr.take(32),receiptRoot:rr.take(32),certificate:Array.from({length:N},()=>({selected:bool(rr.n(1)),signature:rr.take(64)}))};rr.end();
  req(b.mul(fresh.enabled,b.not(orderEnabled)),0);req(b.mul(checkpoint.enabled,b.not(orderEnabled)),0);
  const jobs=[],dummy=fixtureKey('public-padding-only'),dummyMessage=Buffer.alloc(32),dummySignature=dummy.sign(dummyMessage);
  const authorKeys=c.core.authors.map(x=>rootBytes(x.publicKey)),accountKeys=c.core.accounts.map(x=>rootBytes(x.publicKey));
  const authenticate=(enabled,keys,index,message,signature,label)=>{
    const job={publicKeys:[...keys,dummy.publicKey],keyIndex:b.select(enabled,index,b.c(keys.length)),message:selectBytes(enabled,message,constant(dummyMessage)),signature:selectBytes(enabled,signature,constant(dummySignature)),enabled};
    jobs.push({label,...job});
  };
  const certificate=(rows,message,enabled,label)=>{
    let total=b.c(0);rows.forEach((v,i)=>{req(b.mul(v.selected,b.not(enabled)),0,1,'disabled certificate signer');pad(v.signature,v.selected);total=b.add(total,b.scale(v.selected,c.weights[i]));authenticate(v.selected,authorKeys,b.c(i),message,v.signature,label+'.'+i);});
    req(b.lt(total,c.quorum,8),0,enabled,'certificate quorum');return total;
  };
  const structure=(t,enabled,authenticateClient=false)=>{
    req(t.opcode,1,enabled,'native transfer opcode');req(b.lt(t.sender,A,16),1,enabled,'registered sender');req(b.lt(t.recipient,A,16),1,enabled,'registered recipient');req(b.lt(t.nonce,2,64),1,enabled,'allocated ticket range');
    if(authenticateClient){
      const message=hashBytes('CLIENT',cfg,t.body);authenticate(enabled,accountKeys,t.sender,message,t.signature,'client');
      eqBytes(t.id,hashBytes('TX',cfg,t.body,t.signature),enabled,'signed body identity');
    }
  };
  const idLess=(x,y)=>b.or(b.lt(pack(x.slice(0,16)),pack(y.slice(0,16)),128),b.mul(b.equal(pack(x.slice(0,16)),pack(y.slice(0,16))),b.lt(pack(x.slice(16)),pack(y.slice(16)),128)));
  const orderCanonical=(o,enabled)=>{
    bound(o.m,H);bound(o.pendingCount,P);req(b.lt(o.z,b.add(o.m,1),64),1,enabled,'checkpoint not beyond emitted positions');req(b.lt(b.sub(o.m,o.z),c.core.creditCap+1,64),1,enabled,'outstanding execution credit');
    o.pending.forEach((p,i)=>{p.active=active(i,o.pendingCount);pad(p.all,p.active);structure(p.tx,p.active);if(i)req(idLess(o.pending[i-1].tx.id,p.tx.id),1,p.active,'canonical pending order');});
    o.history.forEach((t,i)=>{t.active=active(i,o.m);pad(t.all,t.active);structure(t,t.active);});
    for(let i=0;i<H;i++)for(let j=0;j<i;j++)req(b.mul(b.mul(o.history[i].active,o.history[j].active),equalBytes(o.history[i].id,o.history[j].id)),0,enabled,'unique emitted identifiers');
    for(const p of o.pending)for(const t of o.history)req(b.mul(b.mul(p.active,t.active),equalBytes(p.tx.id,t.id)),0,enabled,'pending/emitted disjointness');
    o.frontier.forEach((f,i)=>{bound(f.counter,c.core.maxAuthorChunks);bound(f.seenCount,S);req(f.records,f.seenCount,enabled,'exact author identifier count');for(let j=0;j<S;j++){const on=active(j,f.seenCount);pad(f.seen[j],on);for(let k=0;k<j;k++)req(b.mul(b.mul(on,active(k,f.seenCount)),equalBytes(f.seen[j],f.seen[k])),0,enabled,'unique author observations');}
      const initial=b.mul(enabled,b.isZero(f.counter));eqBytes(f.head,constant(hash('GENESIS-AUTHOR',rootBytes(c.digest),uintBytes(i,2))),initial,'genesis author head');req(f.records,0,initial);req(f.watermark,0,initial);
    });
  };
  orderCanonical(before,orderEnabled);orderCanonical(after,orderEnabled);
  history.forEach((t,i)=>{t.active=active(i,historyCount);pad(t.all,t.active);});
  req(historyCount,before.m,joint,'same parent sequence length');for(let i=0;i<H;i++)eqBytes(history[i].all,before.history[i].all,joint,'same parent sequence bodies');
  const sequence=(list,count)=>hashBytes('SEQUENCE',cfg,number(count,8),list.flatMap((t,i)=>selectBytes(active(i,count),t.id,zero(32))));
  const hashOrder=o=>hashBytes('ORDER-STATE',cfg,o.bytes),hashExec=e=>hashBytes('EXEC-STATE',cfg,e.bytes);
  const beforeRoot=hashOrder(before),afterRoot=hashOrder(after),oldExecRoot=hashExec(oldExec),newExecRoot=hashExec(nextExec);
  const oldSequence=sequence(before.history,before.m),newSequence=sequence(after.history,after.m);
  const sourceCount=b.select(execEnabled,historyCount,before.m),source=history.map((t,i)=>({id:selectBytes(execEnabled,t.id,before.history[i].id)}));
  req(b.lt(finalizedThrough,b.add(sourceCount,1),64),1,1,'finality endpoint within parent sequence');const finalSequence=sequence(source,finalizedThrough);
  const records=[];let anyAdvanced=b.c(0);
  imports.forEach((v,i)=>{
    req(b.mul(v.enabled,b.not(orderEnabled)),0);pad(v.header.all,v.enabled);pad(v.signature,v.enabled);const h=v.header,old=before.frontier[i],next=after.frontier[i];bool(h.count);
    req(h.counter,b.add(old.counter,1),v.enabled,'consecutive chunk counter');req(h.first,old.records,v.enabled,'complete record prefix');eqBytes(h.previous,old.head,v.enabled,'linked predecessor head');req(b.lt(h.watermark,old.watermark,64),0,v.enabled,'monotone watermark');
    const record=b.mul(v.enabled,h.count);records.push(record);anyAdvanced=b.or(anyAdvanced,v.enabled);req(b.lt(h.timestamp,old.watermark,64),0,record,'record after predecessor watermark');req(b.lt(h.timestamp,h.watermark,64),1,record,'strict chunk watermark');
    pad(h.id,h.count);req(h.timestamp,0,b.not(h.count),'empty observation timestamp');
    const message=hashBytes('CHUNK',cfg,constant(uintBytes(i,2)),h.all);authenticate(v.enabled,authorKeys,b.c(i),message,v.signature,'chunk.'+i);
    const head=hashBytes('HEAD',message,v.signature);eqBytes(next.head,selectBytes(v.enabled,head,old.head),orderEnabled);
    req(next.counter,b.select(v.enabled,h.counter,old.counter),orderEnabled);req(next.records,b.add(old.records,record),orderEnabled);req(next.watermark,b.select(v.enabled,h.watermark,old.watermark),orderEnabled);req(next.seenCount,b.add(old.seenCount,record),orderEnabled);
    old.seen.forEach((id,j)=>req(b.mul(b.mul(record,active(j,old.seenCount)),equalBytes(id,h.id)),0,orderEnabled,'no repeated author/identifier'));
    for(let j=0;j<S;j++)eqBytes(next.seen[j],selectBytes(active(j,old.seenCount),old.seen[j],selectBytes(b.mul(record,b.equal(old.seenCount,j)),h.id,zero(32))),orderEnabled,'exact successor author set');
  });
  pad(fresh.tx.all,fresh.enabled);structure(fresh.tx,fresh.enabled,true);
  const admission=hashBytes('ADMISSION',cfg,constant(uintBytes(1,4)),constant(uintBytes(TX_BYTES,8)),fresh.tx.id);certificate(fresh.admission,admission,fresh.enabled,'admission');
  let receiptWeight=b.c(0);const receiptBytes=[];
  fresh.receipts.forEach((v,i)=>{
    req(b.mul(v.selected,b.not(fresh.enabled)),0);pad(v.header.all,v.selected);pad(v.signature,v.selected);const h=v.header;
    req(h.count,1,v.selected,'receipt contains one leaf');eqBytes(h.id,fresh.tx.id,v.selected,'receipt body binding');req(b.lt(h.timestamp,h.watermark,64),1,v.selected,'receipt timestamp range');
    authenticate(v.selected,authorKeys,b.c(i),hashBytes('CHUNK',cfg,constant(uintBytes(i,2)),h.all),v.signature,'receipt.'+i);
    receiptWeight=b.add(receiptWeight,b.scale(v.selected,c.weights[i]));receiptBytes.push(...number(v.selected,1),...h.all,...v.signature);
  });req(b.lt(receiptWeight,c.quorum,8),0,fresh.enabled,'receipt quorum');
  const times=fresh.receipts.map((v,i)=>({time:v.header.timestamp.value,selected:v.selected.value===1n,weight:c.weights[i]})).filter(x=>x.selected).sort((a,z)=>a.time<z.time?-1:a.time>z.time?1:0);let acc=0,hintMedian=0n;const total=times.reduce((n,x)=>n+x.weight,0);for(const t of times){acc+=t.weight;if(2*acc>=total){hintMedian=t.time;break;}}
  const median=b.uint(witnessHints.median??hintMedian,64,'derived.median');let lower=b.c(0),inclusive=b.c(0);
  fresh.receipts.forEach((v,i)=>{lower=b.add(lower,b.scale(b.mul(v.selected,b.lt(v.header.timestamp,median,64)),c.weights[i]));inclusive=b.add(inclusive,b.scale(b.mul(v.selected,b.not(b.lt(median,v.header.timestamp,64))),c.weights[i]));});
  req(b.lt(b.scale(lower,2),receiptWeight,8),1,fresh.enabled,'lower weighted median strict rank');req(b.lt(b.scale(inclusive,2),receiptWeight,8),0,fresh.enabled,'lower weighted median inclusive rank');
  const installedCertificate=hashBytes('TIMESTAMP-CERT',cfg,receiptBytes);
  let needed=b.c(0);const oldKnown=id=>any([...before.pending.map(p=>b.mul(p.active,equalBytes(p.tx.id,id))),...before.history.map(t=>b.mul(t.active,equalBytes(t.id,id)))]);
  req(b.mul(fresh.enabled,oldKnown(fresh.tx.id)),0,orderEnabled,'fresh identifier is absent from parent');
  imports.forEach((v,i)=>{const isNew=b.mul(records[i],b.not(oldKnown(v.header.id)));needed=b.or(needed,isNew);req(fresh.enabled,1,isNew,'no skipped imported body');eqBytes(v.header.id,fresh.tx.id,isNew,'all fresh imports accounted');});req(fresh.enabled,needed,orderEnabled,'exact new-input census');
  const checkpointMessage=hashBytes('CHECKPOINT',cfg,number(checkpoint.position,8),checkpoint.sequenceRoot,checkpoint.stateRoot,checkpoint.receiptRoot);certificate(checkpoint.certificate,checkpointMessage,checkpoint.enabled,'checkpoint');
  pad([...number(checkpoint.position,8),...checkpoint.sequenceRoot,...checkpoint.stateRoot,...checkpoint.receiptRoot],checkpoint.enabled);
  req(b.lt(before.z,checkpoint.position,64),1,checkpoint.enabled,'checkpoint advances credit');req(b.lt(checkpoint.position,b.add(before.m,1),64),1,checkpoint.enabled,'checkpoint before current proposal');req(b.lt(checkpoint.position,b.add(finalizedThrough,1),64),1,checkpoint.enabled,'checkpoint already finalized');
  eqBytes(checkpoint.sequenceRoot,sequence(before.history,checkpoint.position),checkpoint.enabled,'checkpoint exact parent prefix');
  req(after.z,b.select(checkpoint.enabled,checkpoint.position,before.z),orderEnabled);eqBytes(after.creditStateRoot,selectBytes(checkpoint.enabled,checkpoint.stateRoot,before.creditStateRoot),orderEnabled);eqBytes(after.creditReceiptRoot,selectBytes(checkpoint.enabled,checkpoint.receiptRoot,before.creditReceiptRoot),orderEnabled);
  const front=after.frontier.map((f,i)=>({time:f.watermark.value,weight:c.weights[i]})).sort((a,z)=>a.time>z.time?-1:a.time<z.time?1:0);let hintCutoff=0n;acc=0;for(const x of front){acc+=x.weight;if(acc>=c.quorum){hintCutoff=x.time;break;}}
  const cutoff=b.uint(witnessHints.cutoff??hintCutoff,64,'derived.cutoff');let atOrAbove=b.c(0),above=b.c(0);after.frontier.forEach((f,i)=>{atOrAbove=b.add(atOrAbove,b.scale(b.not(b.lt(f.watermark,cutoff,64)),c.weights[i]));above=b.add(above,b.scale(b.lt(cutoff,f.watermark,64),c.weights[i]));});
  req(b.lt(atOrAbove,c.quorum,8),0,orderEnabled,'maximum quorum cutoff');req(b.lt(above,c.quorum,8),1,orderEnabled,'no larger quorum cutoff');
  const freshTuple=[...fresh.tx.all,...number(median,8),...installedCertificate];
  const pool=[...before.pending.map(p=>({active:p.active,tx:p.tx,timestamp:p.timestamp,all:p.all})),{active:fresh.enabled,tx:fresh.tx,timestamp:median,all:freshTuple}];
  const ready=pool.map(p=>b.mul(p.active,b.lt(p.timestamp,cutoff,64))),credit=b.sub(c.core.creditCap,b.sub(before.m,after.z));req(b.lt(b.sub(before.m,after.z),c.core.creditCap+1,64),1,orderEnabled,'nonnegative available credit');
  const emit=b.mul(any(ready),b.not(b.isZero(credit)));const eligible=pool.map((p,i)=>({i,t:p.timestamp.value,id:digestBytes(p.tx.id).toString('hex'),on:ready[i].value===1n})).filter(p=>p.on).sort((a,z)=>a.t<z.t?-1:a.t>z.t?1:a.id.localeCompare(z.id));
  const hintSelected=witnessHints.selectedIndex??(emit.value===1n?eligible[0]?.i:-1),selected=pool.map((_,i)=>bool(b.wire(i===hintSelected?1n:0n)));req(b.add(...selected),emit,orderEnabled,'exact output length');
  for(let i=0;i<pool.length;i++){
    req(b.mul(selected[i],b.not(ready[i])),0,orderEnabled,'selected entry ready');
    for(let j=0;j<pool.length;j++)if(i!==j){const smaller=b.or(b.lt(pool[j].timestamp,pool[i].timestamp,64),b.mul(b.equal(pool[j].timestamp,pool[i].timestamp),idLess(pool[j].tx.id,pool[i].tx.id)));req(b.mul(b.mul(selected[i],ready[j]),smaller),0,orderEnabled,'exact earliest-ready selection');}
  }
  const selectedBody=Array.from({length:TX_BYTES},(_,i)=>Array.from({length:8},(_,j)=>b.add(...pool.map((p,k)=>b.mul(selected[k],p.tx.all[i][j])))));
  req(after.m,b.add(before.m,emit),orderEnabled);req(any([emit,anyAdvanced,checkpoint.enabled]),1,orderEnabled,'nonempty protocol progress');
  const matches=after.pending.map(p=>pool.map((v,i)=>b.mul(b.sub(v.active,selected[i]),equalBytes(p.all,v.all))));
  after.pending.forEach((p,j)=>req(b.add(...matches[j]),p.active,orderEnabled,'successor pending membership'));
  pool.forEach((p,i)=>req(b.add(...matches.map(row=>row[i])),b.sub(p.active,selected[i]),orderEnabled,'complete pending preservation'));
  for(let i=0;i<H;i++)eqBytes(after.history[i].all,selectBytes(active(i,before.m),before.history[i].all,selectBytes(b.mul(emit,b.equal(before.m,i)),selectedBody,zero(TX_BYTES))),orderEnabled,'exact ordered append');
  const output=hashBytes('OUTPUT',cfg,number(emit,1),selectedBody);
  // EXEC: same finalized history, one complete old output window, exact native
  // priority of duplicate/self/zero/fee/funds/overflow failures.
  bound(oldExec.p,H);bound(nextExec.p,H);req(b.lt(oldExec.p,finalizedThrough,64),1,execEnabled,'older finalized execution only');req(nextExec.p,b.add(oldExec.p,1),execEnabled,'contiguous execution window');
  const selection=history.map((t,i)=>b.mul(t.active,b.equal(oldExec.p,i)));req(b.add(...selection),1,execEnabled,'exact execution body');
  const execTxBytes=Array.from({length:TX_BYTES},(_,i)=>Array.from({length:8},(_,j)=>b.add(...history.map((t,k)=>b.mul(selection[k],t.all[i][j])))));
  const execTx=tx(new Reader(b,execTxBytes));structure(execTx,execEnabled,true);
  const oldPrefix=sequence(history,oldExec.p),nextPrefix=sequence(history,nextExec.p);eqBytes(oldExec.sequenceRoot,oldPrefix,execEnabled,'accepted execution prefix');eqBytes(nextExec.sequenceRoot,nextPrefix,execEnabled,'successor execution prefix');
  const ticket=b.add(b.scale(execTx.sender,2),execTx.nonce);req(b.lt(ticket,c.ticketCount,64),1,execEnabled,'ticket bitmap index');
  const ticketSelectors=oldExec.spent.map((_,i)=>b.equal(ticket,i)),spent=b.add(...oldExec.spent.map((v,i)=>b.mul(ticketSelectors[i],v)));
  const senderBalance=b.add(...oldExec.balances.map((v,i)=>b.mul(b.equal(execTx.sender,i),v))),recipientBalance=b.add(...oldExec.balances.map((v,i)=>b.mul(b.equal(execTx.recipient,i),v)));
  const predicates=[spent,b.equal(execTx.sender,execTx.recipient),b.isZero(execTx.amount),b.lt(execTx.maxFee,c.fee,64),b.lt(senderBalance,b.add(execTx.amount,c.fee),65),b.not(b.lt(b.add(recipientBalance,execTx.amount),1n<<64n,65))];
  let live=execEnabled;const failures=predicates.map(p=>{const flag=b.mul(live,p);live=b.sub(live,flag);return flag;});const success=live,status=b.add(...failures.map((flag,i)=>b.scale(flag,i+1))),fee=b.scale(success,c.fee);
  oldExec.balances.forEach((value,i)=>req(nextExec.balances[i],b.add(value,b.scale(b.mul(b.mul(success,b.equal(execTx.sender,i)),b.add(execTx.amount,c.fee)),-1n),b.mul(b.mul(success,b.equal(execTx.recipient,i)),execTx.amount)),execEnabled,'exact native account update'));
  req(nextExec.burned,b.add(oldExec.burned,fee),execEnabled,'burned fee accounting');
  for(let i=0;i<c.ticketCount;i++)req(nextExec.spent[i],b.or(oldExec.spent[i],b.mul(execEnabled,ticketSelectors[i])),execEnabled,'consume first ticket even on failure');
  req(b.add(...oldExec.balances,oldExec.burned),c.supply,execEnabled,'input supply conservation');req(b.add(...nextExec.balances,nextExec.burned),c.supply,execEnabled,'output supply conservation');
  const newReceipt=[...number(oldExec.p,8),...execTx.id,...number(ticket,4),...number(status,1),...number(fee,8)];
  for(let i=0;i<H;i++){
    const oldOn=active(i,oldExec.p),newOn=active(i,nextExec.p);pad(oldExec.receipts[i].all,oldOn);pad(nextExec.receipts[i].all,newOn);
    req(oldExec.receipts[i].position,i,b.mul(execEnabled,oldOn));req(b.lt(oldExec.receipts[i].status,7,8),1,b.mul(execEnabled,oldOn));req(b.lt(oldExec.receipts[i].ticket,c.ticketCount,32),1,b.mul(execEnabled,oldOn));
    eqBytes(oldExec.receipts[i].id,history[i].id,b.mul(execEnabled,oldOn),'old receipt position binding');
    eqBytes(nextExec.receipts[i].all,selectBytes(oldOn,oldExec.receipts[i].all,selectBytes(b.equal(oldExec.p,i),newReceipt,zero(RECEIPT_BYTES))),execEnabled,'exact receipt append');
  }
  const receipts=e=>hashBytes('RECEIPTS',cfg,number(e.p,8),e.receipts.flatMap(x=>x.all));const oldReceipts=receipts(oldExec),newReceipts=receipts(nextExec);
  for(const [pos,root,rec] of [[oldExec.p,oldExecRoot,oldReceipts],[nextExec.p,newExecRoot,newReceipts]]){const shared=b.mul(b.mul(joint,checkpoint.enabled),b.equal(checkpoint.position,pos));eqBytes(checkpoint.stateRoot,root,shared,'shared execution root at identical position');eqBytes(checkpoint.receiptRoot,rec,shared,'shared receipt root at identical position');}
  const publicOldOrder=selectBytes(orderEnabled,beforeRoot,zero(32)),publicOldExec=selectBytes(execEnabled,oldExecRoot,zero(32));
  const requestRoot=hashBytes('REQUEST',inputs.request),inputRoot=hashBytes('INPUTS',cfg,publicOldOrder,publicOldExec,requestRoot,finalSequence,number(finalizedThrough,8));
  const custody=hashBytes('CUSTODY',cfg,publicOldOrder,publicOldExec,inputRoot);
  const headerBytes=[...constant(Buffer.from('TLPJ0001')),...cfg,...program,...number(kind,1),
    ...publicOldOrder,...selectBytes(orderEnabled,afterRoot,zero(32)),...selectBytes(orderEnabled,oldSequence,zero(32)),...selectBytes(orderEnabled,newSequence,zero(32)),
    ...number(b.select(orderEnabled,before.m,b.c(0)),8),...number(b.select(orderEnabled,after.m,b.c(0)),8),...number(b.select(orderEnabled,after.z,b.c(0)),8),...selectBytes(orderEnabled,after.creditStateRoot,zero(32)),...selectBytes(orderEnabled,after.creditReceiptRoot,zero(32)),
    ...publicOldExec,...selectBytes(execEnabled,newExecRoot,zero(32)),...selectBytes(execEnabled,oldExec.sequenceRoot,zero(32)),...selectBytes(execEnabled,nextExec.sequenceRoot,zero(32)),...number(b.select(execEnabled,oldExec.p,b.c(0)),8),...number(b.select(execEnabled,nextExec.p,b.c(0)),8),...selectBytes(execEnabled,oldReceipts,zero(32)),...selectBytes(execEnabled,newReceipts,zero(32)),
    ...finalSequence,...number(finalizedThrough,8),...inputRoot,...custody,...selectBytes(orderEnabled,output,zero(32))];
  const publicDigest=sha256(b,[...constant(Buffer.from('TILIPLEX-PUBLIC-v18')),...constant(uintBytes(headerBytes.length,4)),...headerBytes]);
  req(b.public[0],pack(publicDigest.slice(0,16)),1,'complete public statement digest limb 0');req(b.public[1],pack(publicDigest.slice(16)),1,'complete public statement digest limb 1');
  progress({stage:'semantic-constraints',constraints:b.constraints,wires:b.values.length,failures:b.failures});
  if(authentication)for(let i=0;i<jobs.length;i++){verifySignatureCircuit(b,jobs[i]);progress({stage:'authentication',job:i+1,total:jobs.length,label:jobs[i].label,constraints:b.constraints,wires:b.values.length,failures:b.failures});}
  const summary=b.finish();return {builder:b,summary:{...summary,authenticationJobs:jobs.length,authenticationConstrained:authentication,profile:c.core.schema,authors:N,scope:authentication?'Actual bounded authenticated native ORDER/EXEC/JOINT arithmetic relation':'TEST-ONLY semantic constraints with authentication OMITTED; MUST NOT be used for proving'},header:digestBytes(headerBytes),configuration:c,witness:w};
}
