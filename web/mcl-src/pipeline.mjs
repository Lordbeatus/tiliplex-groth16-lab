// Joint-proof orchestration contract, NOT the ORDER/EXEC circuit. The trusted
// activation must supply a verifier for their actual constrained conjunction.
// This module does not register any lab verifier as a joint transition relation.
const U64=1n<<64n,MAX_STATEMENT=8192;
const HEX=/^[0-9a-f]{64}$/;
function exact(o,keys){if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).sort().join()!==[...keys].sort().join())throw Error('Wrong pipeline object shape');}
function uint(n){if(typeof n!=='bigint'||n<0n||n>=U64)throw Error('Invalid logical cursor');return n;}
function root(s){if(typeof s!=='string'||!HEX.test(s))throw Error('Noncanonical commitment');return Uint8Array.from(s.match(/../g),x=>parseInt(x,16));}
function boundedBytes(b){if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length>MAX_STATEMENT)throw Error('Statement bytes outside bounds');return b;}
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const orderKeys=['parent','from','to','creditPosition','creditRoot','orderRoot','bodyRoot','statement'];
const execKeys=['finalized','from','to','inputRoot','outputRoot','orderedRoot','statement'];
function shape(h){
  exact(h,['network','configuration','circuit','custodyRoot','order','exec','counts']);
  exact(h.order,orderKeys);exact(h.counts,['orderTransactions','execTransactions','custodyBytes']);
  for(const v of Object.values(h.counts))if(!Number.isSafeInteger(v)||v<0||v>0xffffffff)throw Error('Invalid resource count');
  const o=h.order;uint(o.from);uint(o.to);uint(o.creditPosition);
  if(o.to<o.from||o.creditPosition>o.from||o.to-o.from!==BigInt(h.counts.orderTransactions))throw Error('Invalid ORDER positions/count');
  boundedBytes(o.statement);
  if(h.exec!==null){
    exact(h.exec,execKeys);const e=h.exec;uint(e.from);uint(e.to);boundedBytes(e.statement);
    if(e.to<=e.from||e.to>o.from||e.to-e.from!==BigInt(h.counts.execTransactions))throw Error('EXEC must cover an older window, not the new order');
  }else if(h.counts.execTransactions!==0)throw Error('Null EXEC has a nonzero count');
  if(h.exec){
    if(h.exec.from===o.creditPosition&&h.exec.inputRoot!==o.creditRoot||h.exec.to===o.creditPosition&&h.exec.outputRoot!==o.creditRoot)throw Error('Different execution roots at an identical logical position');
  }
}
export function encodePipelineHeader(h){
  shape(h);const chunks=[];
  const bytes=b=>chunks.push(b),u8=n=>bytes(Uint8Array.of(n));
  const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);bytes(b);};
  const u64=n=>{const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,uint(n));bytes(b);};
  const digest=s=>bytes(root(s)),blob=b=>{boundedBytes(b);u32(b.length);bytes(b);};
  bytes(Uint8Array.of(84,76,80,74,1));u8(h.exec===null?0:1);bytes(new Uint8Array(2));
  for(const k of ['network','configuration','circuit','custodyRoot'])digest(h[k]);
  const o=h.order;digest(o.parent);for(const k of ['from','to','creditPosition'])u64(o[k]);
  for(const k of ['creditRoot','orderRoot','bodyRoot'])digest(o[k]);blob(o.statement);
  if(h.exec!==null){const e=h.exec;digest(e.finalized);u64(e.from);u64(e.to);for(const k of ['inputRoot','outputRoot','orderedRoot'])digest(e[k]);blob(e.statement);}
  // Disabled execution has exactly one encoding: no execution fields at all.
  for(const k of ['orderTransactions','execTransactions','custodyBytes'])u32(h.counts[k]);
  const out=new Uint8Array(chunks.reduce((n,b)=>n+b.length,0));let at=0;
  for(const b of chunks){out.set(b,at);at+=b.length;}return out;
}
export function decodePipelineHeader(input){
  if(!(input instanceof Uint8Array)||!(input.buffer instanceof ArrayBuffer)||input.length>17000)throw Error('Invalid pipeline header');
  let at=0;const take=n=>{if(at+n>input.length)throw Error('Truncated pipeline header');const b=input.subarray(at,at+n);at+=n;return b;};
  const number=n=>{const b=take(n),v=new DataView(b.buffer,b.byteOffset,b.byteLength);return n===8?v.getBigUint64(0):v.getUint32(0);};
  const digest=()=>hex(take(32)),blob=()=>{const n=number(4);if(n>MAX_STATEMENT)throw Error('Oversized statement');return new Uint8Array(take(n));};
  if(hex(take(5))!=='544c504a01')throw Error('Wrong pipeline domain/version');
  const enabled=take(1)[0];if(enabled>1||hex(take(2))!=='0000')throw Error('Wrong enable flag/reserved bytes');
  const h={};for(const k of ['network','configuration','circuit','custodyRoot'])h[k]=digest();
  h.order={parent:digest(),from:number(8),to:number(8),creditPosition:number(8),creditRoot:digest(),orderRoot:digest(),bodyRoot:digest(),statement:blob()};
  h.exec=enabled?{finalized:digest(),from:number(8),to:number(8),inputRoot:digest(),outputRoot:digest(),orderedRoot:digest(),statement:blob()}:null;
  h.counts={orderTransactions:number(4),execTransactions:number(4),custodyBytes:number(4)};
  if(at!==input.length)throw Error('Trailing bytes/noncanonical null EXEC');shape(h);return h;
}
export async function pipelinePublicSignals(header){
  decodePipelineHeader(header);
  const domain=new TextEncoder().encode('TILIPLEX-PUBLIC-v18');
  const input=new Uint8Array(domain.length+4+header.length);input.set(domain);
  new DataView(input.buffer).setUint32(domain.length,header.length);input.set(header,domain.length+4);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',input));
  let a=0n,b=0n;for(let i=0;i<16;i++){a=(a<<8n)|BigInt(digest[i]);b=(b<<8n)|BigInt(digest[i+16]);}
  return [String(a),String(b)];
}
async function executionId(e){
  if(!e)return null;
  const h={network:'00'.repeat(32),configuration:'00'.repeat(32),circuit:'00'.repeat(32),custodyRoot:'00'.repeat(32),order:{parent:'00'.repeat(32),from:e.to,to:e.to,creditPosition:0n,creditRoot:'00'.repeat(32),orderRoot:'00'.repeat(32),bodyRoot:'00'.repeat(32),statement:new Uint8Array()},exec:e,counts:{orderTransactions:0,execTransactions:Number(e.to-e.from),custodyBytes:0}};
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encodePipelineHeader(h))));
}

export function createPipelineReceiver({activation,state,verifyJoint,authenticateExecution,authenticateCustody,authenticateCheckpoint,orderVoteGates}){
  // Activation is local, authenticated configuration, never a packet field.
  // The hash-only lab is intentionally refused even if an untrusted packet
  // asserts that it contains a joint proof.
  if(!activation||activation.relation!=='tiliplex.ORDER+older-EXEC.v1'||activation.protocolCircuit!==true||activation.enabled!==true)throw Error('Actual joint transition circuit is not activated');
  const a={...activation};for(const k of ['network','configuration','circuit'])root(a[k]);
  if(typeof a.creditCap!=='bigint'||a.creditCap<0n||a.creditCap>=U64||!Number.isSafeInteger(a.maxReplayRecords)||a.maxReplayRecords<1||a.maxReplayRecords>1024||!Number.isSafeInteger(a.maxCustodyBytes)||a.maxCustodyBytes<0||a.maxCustodyBytes>0xffffffff)throw Error('Unbounded pipeline profile');
  for(const fn of [verifyJoint,authenticateExecution,authenticateCustody,authenticateCheckpoint,orderVoteGates])if(typeof fn!=='function')throw Error('Missing mandatory joint verification/certificate gate');
  let local=structuredClone(state),busy=false;const replay=new Map();
  for(const k of ['parent','executionRoot','creditRoot'])root(local[k]);
  for(const k of ['orderedPosition','executionCursor','creditPosition'])uint(local[k]);
  if(local.creditPosition>local.executionCursor||local.executionCursor>local.orderedPosition)throw Error('Invalid initial execution/credit state');
  return {
    snapshot:()=>structuredClone(local),
    async receive({header,proof}){
      if(busy)throw Error('Pipeline receiver requires sequential admission');busy=true;
      try{
        // Freeze both statements and the proof before the first async check.
        if(!(header instanceof Uint8Array)||header.length>17000||!(proof instanceof Uint8Array)||proof.length===0||proof.length>65536)throw Error('Joint envelope outside bounds');
        const bytes=new Uint8Array(header),frozenProof=new Uint8Array(proof),h=decodePipelineHeader(bytes);
        for(const k of ['network','configuration','circuit'])if(h[k]!==a[k])throw Error('Wrong activated pipeline context/key');
        if(h.order.parent!==local.parent||h.order.from!==local.orderedPosition)throw Error('Wrong ORDER parent');
        if(h.order.creditPosition<local.creditPosition||h.order.to-h.order.creditPosition>a.creditCap||h.counts.custodyBytes>a.maxCustodyBytes)throw Error('Credit/resource cap exceeded');
        if(h.order.creditPosition===local.creditPosition&&h.order.creditRoot!==local.creditRoot)throw Error('Conflicting credited root');
        if(await authenticateCheckpoint(h,structuredClone(local))!==true||await authenticateCustody(h,bytes)!==true)throw Error('Unauthenticated parent checkpoint or union custody');
        const e=h.exec,id=await executionId(e);let advance=false;
        if(e){
          if(await authenticateExecution(h,structuredClone(local))!==true)throw Error('Execution prefix is not an authenticated finalized ancestor');
          if(e.from===local.executionCursor&&e.inputRoot===local.executionRoot)advance=true;
          else if(!(e.to<=local.executionCursor&&replay.has(id)))throw Error('Missing contiguous execution link or unrecorded replay');
        }
        const publicSignals=Object.freeze(await pipelinePublicSignals(bytes));
        if(await verifyJoint(bytes,frozenProof,publicSignals)!==true)throw Error('Joint proof rejected');
        if(advance){
          local={...local,executionCursor:e.to,executionRoot:e.outputRoot};
          replay.set(id,true);while(replay.size>a.maxReplayRecords)replay.delete(replay.keys().next().value);
        }
        // EXEC advances local p only. It does NOT manufacture a checkpoint or
        // advance global credit z, nor finalize/apply the proposed ORDER.
        const voteEligible=local.executionCursor>=h.order.creditPosition&&await orderVoteGates(h,structuredClone(local))===true;
        return {executionAdvanced:advance,voteEligible,proofChecks:1,state:structuredClone(local),scope:'Proposal verification; finalization and durable signing remain external'};
      }finally{busy=false;}
    },
  };
}

// Producer route selection occurs before publication/custody. Deadlines are
// fixed at first local eligibility; subsequent arrivals cannot reset them.
export function createPipelinePlanner({joinWaitMs,execFlushMs,maxPending=64}){
  if(!Number.isFinite(joinWaitMs)||joinWaitMs<0||joinWaitMs>Number.MAX_SAFE_INTEGER||!Number.isFinite(execFlushMs)||execFlushMs<=0||execFlushMs>Number.MAX_SAFE_INTEGER||!Number.isSafeInteger(maxPending)||maxPending<1||maxPending>4096)throw Error('Unbounded pipeline planning policy');
  const orders=new Map(),executions=new Map();let last=-Infinity;
  const time=now=>{if(!Number.isFinite(now)||now<0||now<last||now>Number.MAX_SAFE_INTEGER)throw Error('Nonmonotone planner clock');last=now;};
  const deadline=(now,delay)=>{const n=now+delay;if(n>Number.MAX_SAFE_INTEGER)throw Error('Planner deadline overflow');return n;};
  return {
    offerOrder(id,now){time(now);if(typeof id!=='string'||!id||id.length>128)throw Error('Invalid candidate identity');if(!orders.has(id)){if(orders.size>=maxPending)throw Error('ORDER queue full');orders.set(id,{deadline:deadline(now,joinWaitMs),route:null,published:null});}},
    offerFinalizedExecution(id,now){time(now);if(typeof id!=='string'||!id||id.length>128)throw Error('Invalid execution identity');if(!executions.has(id)){if(executions.size>=maxPending)throw Error('EXEC queue full');executions.set(id,{flushAt:deadline(now,execFlushMs)});}},
    select(id,now,{jointReady=false,standaloneOrderReady=false,creditAvailable=false}={}){
      time(now);const o=orders.get(id);if(!o)throw Error('Unknown ORDER');if(o.route)return {...o.route};
      // Oldest eligible EXEC is selected by authenticated cursor outside this
      // policy object, then offered in that order. Never infer it from slot-d.
      const [execId,exec]=executions.entries().next().value??[];
      if(exec&&exec.flushAt<=now)return {kind:'EXEC',execId};
      if(jointReady&&execId&&now<=o.deadline){o.route={kind:'JOINT',orderId:id,execId};return {...o.route};}
      if(now<o.deadline)return {kind:'WAIT',wakeAt:Math.min(o.deadline,exec?.flushAt??Infinity)};
      if(standaloneOrderReady&&creditAvailable){o.route={kind:'ORDER',orderId:id};return {...o.route};}
      return execId?{kind:'EXEC',execId}:{kind:'CONTROL_OR_RECOVERY'};
    },
    dueExecution(now){time(now);const [execId,e]=executions.entries().next().value??[];return e&&now>=e.flushAt?{kind:'EXEC',execId}:null;},
    publish(id,manifest){const o=orders.get(id);root(manifest);if(!o?.route)throw Error('Route must be fixed before custody publication');if(o.published&&o.published!==manifest)throw Error('Candidate already has a different custody manifest');o.published=manifest;return {...o.route};},
    completeExecution(id){executions.delete(id);},
    releaseOrder(id){orders.delete(id);},
    // Expired obligations are serviced via select/dueExecution; repeatedly
    // arming a timer for an expired deadline would create a busy loop.
    nextDeadline(){return Math.min(...[...[...orders.values()].filter(o=>!o.route).map(o=>o.deadline),...[...executions.values()].map(e=>e.flushAt)].filter(t=>t>last));},
  };
}
