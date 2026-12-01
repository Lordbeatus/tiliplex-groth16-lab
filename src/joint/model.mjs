// Complete bounded OPEN-epoch native-transfer reference for the first actual
// transition circuit. It includes authentication, complete prefix imports,
// exact median/cutoff/selection, checkpoints, tickets, failures and receipts.
// Consensus finality, custody and private signing journals stay external.
import {createHash} from 'node:crypto';
import {fixtureKey,validateEdKey,verifyEdSignature} from './ed25519.mjs';
export const ZERO='00'.repeat(32),U64=(1n<<64n)-1n;
export const STATUS=Object.freeze({SUCCESS:0,DUPLICATE_TICKET:1,SELF_TRANSFER:2,ZERO_AMOUNT:3,FEE_CAP:4,INSUFFICIENT_FUNDS:5,RECIPIENT_OVERFLOW:6});
export function uintBytes(value,width){let n=BigInt(value);if(n<0n||n>=(1n<<BigInt(width*8)))throw Error('Unsigned integer outside encoding');const b=Buffer.alloc(width);for(let i=width-1;i>=0;i--){b[i]=Number(n&255n);n>>=8n;}return b;}
export function hash(domain,...parts){const h=createHash('sha256'),tag=Buffer.from('TILIPLEX-NATIVE-JOINT-v1/'+domain);h.update(uintBytes(tag.length,2)).update(tag);for(const p of parts){h.update(uintBytes(p.length,4)).update(p);}return h.digest();}
export const hexHash=(domain,...parts)=>hash(domain,...parts).toString('hex');
export const rootBytes=x=>{if(typeof x!=='string'||!/^[0-9a-f]{64}$/.test(x))throw Error('Noncanonical root');return Buffer.from(x,'hex');};
const canonical=x=>typeof x==='bigint'?x.toString():Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const demand=(c,m)=>{if(!c)throw Error(m);};
export function makeConfiguration({authors=4,programId=hexHash('PROGRAM',Buffer.from('native-reference-v1'))}={}){
  demand([1,4].includes(authors),'Unsupported first circuit roster');
  const authorKeys=Array.from({length:authors},(_,i)=>fixtureKey('author-'+i));
  const accountKeys=Array.from({length:2},(_,i)=>fixtureKey('account-'+i));
  const core={schema:'tiliplex.native-transition-profile.v1',network:hexHash('NETWORK',Buffer.from('development')),epoch:'1',programId,authors:authorKeys.map(k=>({publicKey:k.publicKey.toString('hex'),weight:1})),accounts:accountKeys.map(k=>({publicKey:k.publicKey.toString('hex'),nonceBase:'0',quota:2})),pendingCapacity:2,historyCapacity:4,seenCapacity:6,maxAuthorChunks:16,batchLimit:1,executionWindow:1,creditCap:4,fee:'1',initialBalances:['100',U64.toString()],signaturePredicate:'canonical-prime-order-key-Ed25519-strong-equation-on-SHA256-domain-message-v1',stateHash:'SHA-256',phase:'OPEN'};
  return configurationFromCore(core);
}
export function configurationFromCore(core){
  const c=structuredClone(core);demand(c.schema==='tiliplex.native-transition-profile.v1'&&c.phase==='OPEN','Unknown native transition profile');
  rootBytes(c.network);rootBytes(c.programId);demand([1,4].includes(c.authors?.length)&&c.accounts?.length===2,'Unsupported bounded roster');
  for(const row of [...c.authors,...c.accounts])validateEdKey(rootBytes(row.publicKey));
  demand(c.authors.every(a=>a.weight===1)&&c.accounts.every(a=>a.nonceBase==='0'&&a.quota===2),'Unsupported initial allocation');
  demand(c.pendingCapacity===2&&c.historyCapacity===4&&c.seenCapacity===6&&c.maxAuthorChunks===16&&c.batchLimit===1&&c.executionWindow===1&&c.creditCap===4&&c.fee==='1','Unsupported first-profile limits');
  demand(c.epoch==='1'&&c.signaturePredicate==='canonical-prime-order-key-Ed25519-strong-equation-on-SHA256-domain-message-v1'&&c.stateHash==='SHA-256','Unimplemented signature/hash/epoch predicate');
  demand(c.initialBalances.length===2&&c.initialBalances.every(x=>BigInt(x)>=0n&&BigInt(x)<=U64),'Invalid initial balances');
  const weights=c.authors.map(a=>a.weight),total=weights.reduce((a,b)=>a+b,0),quorum=Math.floor(2*total/3)+1;
  return {core:c,digest:hexHash('CONFIG',Buffer.from(JSON.stringify(canonical(c)))),weights,total,quorum,fee:BigInt(c.fee),supply:c.initialBalances.reduce((a,v)=>a+BigInt(v),0n),ticketCount:4};
}
export function bodyBytes(t){return Buffer.concat([uintBytes(t.opcode,1),uintBytes(t.sender,2),uintBytes(t.recipient,2),uintBytes(t.nonce,8),uintBytes(t.amount,8),uintBytes(t.maxFee,8)]);}
export function clientMessage(c,t){return hash('CLIENT',rootBytes(c.digest),bodyBytes(t));}
export function transactionId(c,t){return hexHash('TX',rootBytes(c.digest),bodyBytes(t),Buffer.from(t.signature,'hex'));}
export function transactionBytes(t){return Buffer.concat([rootBytes(t.id),bodyBytes(t),Buffer.from(t.signature,'hex')]);}
export const TX_BYTES=125,PENDING_BYTES=165,RECEIPT_BYTES=53;
export function createTransaction(c,{sender=0,recipient=1,nonce=0n,amount=1n,maxFee=1n}={}){
  const t={opcode:1,sender,recipient,nonce:BigInt(nonce),amount:BigInt(amount),maxFee:BigInt(maxFee),signature:''};
  t.signature=fixtureKey('account-'+sender).sign(clientMessage(c,t)).toString('hex');t.id=transactionId(c,t);return t;
}
export function validateTransaction(c,t){
  demand(t&&t.opcode===1&&Number.isInteger(t.sender)&&t.sender>=0&&t.sender<c.core.accounts.length&&Number.isInteger(t.recipient)&&t.recipient>=0&&t.recipient<c.core.accounts.length,'Ineligible transfer structure');
  for(const k of ['nonce','amount','maxFee'])demand(typeof t[k]==='bigint'&&t[k]>=0n&&t[k]<=U64,'Transfer integer range');
  const a=c.core.accounts[t.sender],base=BigInt(a.nonceBase);demand(t.nonce>=base&&t.nonce<base+BigInt(a.quota),'Ticket ownership/range');
  demand(typeof t.signature==='string'&&/^[0-9a-f]{128}$/.test(t.signature)&&verifyEdSignature(rootBytes(a.publicKey),clientMessage(c,t),Buffer.from(t.signature,'hex')),'Invalid client signature');
  demand(t.id===transactionId(c,t),'Wrong signed transaction identifier');return t;
}
export function signedHeaderBytes(h){return Buffer.concat([uintBytes(h.counter,8),rootBytes(h.previous),uintBytes(h.first,8),uintBytes(h.count,1),rootBytes(h.id),uintBytes(h.timestamp,8),uintBytes(h.watermark,8)]);}
export const CHUNK_BYTES=97;
export function chunkMessage(c,author,h){return hash('CHUNK',rootBytes(c.digest),uintBytes(author,2),signedHeaderBytes(h));}
export const chunkHead=(c,author,h,signature)=>hexHash('HEAD',chunkMessage(c,author,h),Buffer.from(signature,'hex'));
export function admissionMessage(c,id){return hash('ADMISSION',rootBytes(c.digest),uintBytes(1,4),uintBytes(TX_BYTES,8),rootBytes(id));}
export function checkpointMessage(c,x){return hash('CHECKPOINT',rootBytes(c.digest),uintBytes(x.position,8),rootBytes(x.sequenceRoot),rootBytes(x.stateRoot),rootBytes(x.receiptRoot));}
export function certify(c,message){return c.core.authors.map((_,i)=>({selected:true,signature:fixtureKey('author-'+i).sign(message).toString('hex')}));}
export function verifyCertificate(c,message,certificate){
  demand(Array.isArray(certificate)&&certificate.length===c.core.authors.length,'Wrong certificate vector');let weight=0;
  certificate.forEach((v,i)=>{demand(typeof v.selected==='boolean','Nonboolean signer selector');if(v.selected){demand(/^[0-9a-f]{128}$/.test(v.signature)&&verifyEdSignature(rootBytes(c.core.authors[i].publicKey),message,Buffer.from(v.signature,'hex')),'Invalid certificate signature');weight+=c.weights[i];}else demand(v.signature==='00'.repeat(64),'Noncanonical unused signature');});
  demand(weight>=c.quorum,'Insufficient distinct signer weight');return weight;
}
export function initialOrder(c){return {history:[],pending:[],z:0n,creditStateRoot:ZERO,creditReceiptRoot:ZERO,frontier:c.core.authors.map((_,i)=>({head:hexHash('GENESIS-AUTHOR',rootBytes(c.digest),uintBytes(i,2)),counter:0n,records:0n,watermark:0n,seen:[]}))};}
export function sequenceRoot(c,history){demand(history.length<=c.core.historyCapacity,'Sequence too large');return hexHash('SEQUENCE',rootBytes(c.digest),uintBytes(history.length,8),Buffer.concat(Array.from({length:c.core.historyCapacity},(_,i)=>history[i]?rootBytes(history[i].id):Buffer.alloc(32))));}
export function orderBytes(c,o){
  demand(o.history.length<=c.core.historyCapacity&&o.pending.length<=c.core.pendingCapacity&&o.frontier.length===c.core.authors.length,'Ordering state bounds');
  const p=Buffer.concat(Array.from({length:c.core.pendingCapacity},(_,i)=>o.pending[i]?Buffer.concat([transactionBytes(o.pending[i].tx),uintBytes(o.pending[i].timestamp,8),rootBytes(o.pending[i].certificate)]):Buffer.alloc(PENDING_BYTES)));
  const history=Buffer.concat(Array.from({length:c.core.historyCapacity},(_,i)=>o.history[i]?transactionBytes(o.history[i]):Buffer.alloc(TX_BYTES)));
  const frontier=o.frontier.map(f=>{demand(f.seen.length<=c.core.seenCapacity,'Seen-set capacity');return Buffer.concat([rootBytes(f.head),uintBytes(f.counter,8),uintBytes(f.records,8),uintBytes(f.watermark,8),uintBytes(f.seen.length,1),Buffer.concat(Array.from({length:c.core.seenCapacity},(_,i)=>f.seen[i]?rootBytes(f.seen[i]):Buffer.alloc(32)))]);});
  return Buffer.concat([uintBytes(o.history.length,8),uintBytes(o.z,8),rootBytes(o.creditStateRoot),rootBytes(o.creditReceiptRoot),uintBytes(o.pending.length,1),p,history,...frontier]);
}
export const orderRoot=(c,o)=>hexHash('ORDER-STATE',rootBytes(c.digest),orderBytes(c,o));
export const pendingKey=p=>[p.timestamp,p.tx.id];
const comparePending=(a,b)=>a.timestamp<b.timestamp?-1:a.timestamp>b.timestamp?1:a.tx.id.localeCompare(b.tx.id);
export function receiptBytes(r){return Buffer.concat([uintBytes(r.position,8),rootBytes(r.id),uintBytes(r.ticket,4),uintBytes(r.status,1),uintBytes(r.fee,8)]);}
export function receiptRoot(c,e){return hexHash('RECEIPTS',rootBytes(c.digest),uintBytes(e.p,8),Buffer.concat(Array.from({length:c.core.historyCapacity},(_,i)=>e.receipts[i]?receiptBytes(e.receipts[i]):Buffer.alloc(RECEIPT_BYTES))));}
export function executionBytes(c,e){return Buffer.concat([uintBytes(e.p,8),rootBytes(e.sequenceRoot),...e.balances.map(x=>uintBytes(x,8)),uintBytes(e.burned,16),Buffer.from(e.spent),Buffer.concat(Array.from({length:c.core.historyCapacity},(_,i)=>e.receipts[i]?receiptBytes(e.receipts[i]):Buffer.alloc(RECEIPT_BYTES)))]);}
export const executionRoot=(c,e)=>hexHash('EXEC-STATE',rootBytes(c.digest),executionBytes(c,e));
export function initialExecution(c){return {p:0n,sequenceRoot:sequenceRoot(c,[]),balances:c.core.initialBalances.map(BigInt),burned:0n,spent:Array(c.ticketCount).fill(0),receipts:[]};}
export function receiptCertificateDigest(c,receipts){return hexHash('TIMESTAMP-CERT',rootBytes(c.digest),Buffer.concat(receipts.map(r=>r.selected?Buffer.concat([Buffer.from([1]),signedHeaderBytes(r.header),Buffer.from(r.signature,'hex')]):Buffer.alloc(1+CHUNK_BYTES+64))));}
export function lowerMedian(c,receipts){
  let total=0;const rows=[];receipts.forEach((r,i)=>{if(r.selected){total+=c.weights[i];rows.push({time:r.header.timestamp,author:i,weight:c.weights[i]});}});demand(total>=c.quorum,'Insufficient receipt quorum');
  rows.sort((a,b)=>a.time<b.time?-1:a.time>b.time?1:a.author-b.author);let sum=0;for(const row of rows){sum+=row.weight;if(2*sum>=total)return row.time;}throw Error('No median');
}
export function requestFor(c,o,tx,{timestamp=100n,checkpoint=null,finalizedThrough=BigInt(o.history.length)}={}){
  const chunks=o.frontier.map((f,i)=>{
    const h={counter:f.counter+1n,previous:f.head,first:f.records,count:tx?1:0,id:tx?.id??ZERO,timestamp:tx?timestamp+BigInt(i):0n,watermark:timestamp+100n+BigInt(i)};
    return {advanced:true,header:h,signature:fixtureKey('author-'+i).sign(chunkMessage(c,i,h)).toString('hex')};
  });
  const fresh=tx?{tx,admission:certify(c,admissionMessage(c,tx.id)),receipts:chunks.map(x=>({selected:true,header:structuredClone(x.header),signature:x.signature}))}:null;
  return {chunks,fresh,checkpoint,finalizedThrough};
}
export function applyOrder(c,parent,request){
  const o=structuredClone(parent),m=BigInt(o.history.length);demand(o.z>=0n&&o.z<=m&&m-o.z<=BigInt(c.core.creditCap),'Invalid starting credit');
  demand(request.chunks.length===c.core.authors.length,'Incomplete chunk vector');
  const oldIds=new Set(o.pending.map(p=>p.tx.id)),emitted=new Set(o.history.map(t=>t.id));let advanced=false,freshUsed=false;
  if(request.fresh){const f=request.fresh;validateTransaction(c,f.tx);verifyCertificate(c,admissionMessage(c,f.tx.id),f.admission);demand(!oldIds.has(f.tx.id)&&!emitted.has(f.tx.id),'Fresh identifier is already installed');
    demand(f.receipts.length===c.core.authors.length,'Receipt-vector length');f.receipts.forEach((r,i)=>{if(r.selected){const h=r.header;demand(h.count===1&&h.id===f.tx.id&&h.timestamp>=0n&&h.timestamp<h.watermark&&h.watermark<=U64,'Receipt leaf mismatch/range');demand(verifyEdSignature(rootBytes(c.core.authors[i].publicKey),chunkMessage(c,i,h),Buffer.from(r.signature,'hex')),'Invalid receipt signature');}else demand(r.signature==='00'.repeat(64),'Unused receipt signature');});
  }
  request.chunks.forEach((chunk,i)=>{
    if(!chunk.advanced){demand(chunk.header===null&&chunk.signature==='00'.repeat(64),'Noncanonical unchanged head');return;}
    advanced=true;const f=o.frontier[i],h=chunk.header;
    demand(h.counter===f.counter+1n&&h.counter<=BigInt(c.core.maxAuthorChunks)&&h.first===f.records&&h.previous===f.head&&h.watermark>=f.watermark&&h.watermark<=U64&&[0,1].includes(h.count),'Invalid complete chunk extension');
    demand(verifyEdSignature(rootBytes(c.core.authors[i].publicKey),chunkMessage(c,i,h),Buffer.from(chunk.signature,'hex')),'Invalid chunk signature');
    if(h.count===1){
      demand(h.timestamp>=f.watermark&&h.timestamp<h.watermark&&!f.seen.includes(h.id),'Repeated or out-of-range observation');
      f.seen.push(h.id);demand(f.seen.length<=c.core.seenCapacity,'Seen-set capacity');
      if(!oldIds.has(h.id)&&!emitted.has(h.id)){
        demand(request.fresh&&h.id===request.fresh.tx.id,'Missing body or certificate for imported identifier');freshUsed=true;
        if(!o.pending.some(p=>p.tx.id===h.id))o.pending.push({tx:structuredClone(request.fresh.tx),timestamp:lowerMedian(c,request.fresh.receipts),certificate:receiptCertificateDigest(c,request.fresh.receipts)});
      }
    }else demand(h.id===ZERO&&h.timestamp===0n,'Noncanonical empty chunk');
    f.head=chunkHead(c,i,h,chunk.signature);f.counter=h.counter;f.records+=BigInt(h.count);f.watermark=h.watermark;
  });
  demand(Boolean(request.fresh)===freshUsed,'Unused or missing fresh transaction witness');
  if(request.checkpoint){const x=request.checkpoint;demand(x.position>o.z&&x.position<=m&&x.position<=request.finalizedThrough&&request.finalizedThrough<=m,'Invalid checkpoint position');demand(x.sequenceRoot===sequenceRoot(c,o.history.slice(0,Number(x.position))),'Checkpoint on wrong prefix');verifyCertificate(c,checkpointMessage(c,x),x.certificate);o.z=x.position;o.creditStateRoot=x.stateRoot;o.creditReceiptRoot=x.receiptRoot;}
  const front=o.frontier.map((f,i)=>({watermark:f.watermark,weight:c.weights[i],author:i})).sort((a,b)=>a.watermark>b.watermark?-1:a.watermark<b.watermark?1:a.author-b.author);
  let weight=0,cutoff=0n;for(const f of front){weight+=f.weight;if(weight>=c.quorum){cutoff=f.watermark;break;}}
  const ready=o.pending.filter(p=>p.timestamp<cutoff).sort(comparePending),available=BigInt(c.core.creditCap)-(m-o.z),output=available>0n?ready.slice(0,c.core.batchLimit):[];
  demand(output.length>0||advanced||o.z>parent.z,'No-op ordering transition');
  for(const entry of output){o.history.push(entry.tx);o.pending=o.pending.filter(p=>p.tx.id!==entry.tx.id);}
  o.pending.sort((a,b)=>a.tx.id.localeCompare(b.tx.id));demand(o.pending.length<=c.core.pendingCapacity&&o.history.length<=c.core.historyCapacity,'Successor capacity');
  return {state:o,output:output.map(p=>p.tx),cutoff};
}
export function executeNext(c,parent,history,finalizedThrough){
  const e=structuredClone(parent);demand(e.p===BigInt(e.receipts.length)&&e.p<BigInt(history.length)&&e.p<finalizedThrough&&finalizedThrough<=BigInt(history.length),'EXEC window not in finalized prefix');
  demand(e.sequenceRoot===sequenceRoot(c,history.slice(0,Number(e.p))),'EXEC input prefix mismatch');
  demand(e.balances.reduce((a,v)=>a+v,e.burned)===c.supply&&e.balances.every(v=>v>=0n&&v<=U64)&&e.burned>=0n&&e.burned<=c.supply&&e.spent.length===c.ticketCount&&e.spent.every(v=>v===0||v===1),'Invalid execution state');
  const t=validateTransaction(c,history[Number(e.p)]),ticket=t.sender*2+Number(t.nonce),f=c.fee;let status=STATUS.SUCCESS;
  if(e.spent[ticket])status=STATUS.DUPLICATE_TICKET;
  else{
    e.spent[ticket]=1;
    if(t.sender===t.recipient)status=STATUS.SELF_TRANSFER;
    else if(t.amount===0n)status=STATUS.ZERO_AMOUNT;
    else if(t.maxFee<f)status=STATUS.FEE_CAP;
    else if(e.balances[t.sender]<t.amount+f)status=STATUS.INSUFFICIENT_FUNDS;
    else if(e.balances[t.recipient]+t.amount>U64)status=STATUS.RECIPIENT_OVERFLOW;
    else{e.balances[t.sender]-=t.amount+f;e.balances[t.recipient]+=t.amount;e.burned+=f;}
  }
  const receipt={position:e.p,id:t.id,ticket,status,fee:status===STATUS.SUCCESS?f:0n};e.receipts.push(receipt);e.p++;
  e.sequenceRoot=sequenceRoot(c,history.slice(0,Number(e.p)));return {state:e,receipt};
}
export function outputRoot(c,output){return hexHash('OUTPUT',rootBytes(c.digest),uintBytes(output.length,1),output.length?transactionBytes(output[0]):Buffer.alloc(TX_BYTES));}
export function fixtureWitness(c,index=0){
  let o=initialOrder(c);const a=createTransaction(c,{sender:1,recipient:0,nonce:0n,amount:BigInt(index+1)});
  o=applyOrder(c,o,requestFor(c,o,a,{timestamp:100n})).state;
  const t=createTransaction(c,{sender:0,recipient:1,nonce:0n,amount:2n});o=applyOrder(c,o,requestFor(c,o,t,{timestamp:300n})).state;
  const e=initialExecution(c),executed=executeNext(c,e,o.history,2n),fresh=createTransaction(c,{sender:1,recipient:0,nonce:1n,amount:1n});
  let checkpoint=null;if(index%2){checkpoint={position:1n,sequenceRoot:sequenceRoot(c,o.history.slice(0,1)),stateRoot:executionRoot(c,executed.state),receiptRoot:receiptRoot(c,executed.state)};checkpoint.certificate=certify(c,checkpointMessage(c,checkpoint));}
  const request=requestFor(c,o,fresh,{timestamp:500n,checkpoint,finalizedThrough:2n}),ordered=applyOrder(c,o,request);
  return {configuration:c.core,mode:'JOINT',orderBefore:o,orderAfter:ordered.state,request,executionBefore:e,executionAfter:executed.state,orderOutput:ordered.output,cutoff:ordered.cutoff,custodyRoot:hexHash('CUSTODY-FIXTURE',uintBytes(index,4))};
}
