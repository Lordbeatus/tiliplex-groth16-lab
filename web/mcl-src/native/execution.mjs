// Browser-compatible deterministic execution component for the phone-local
// path. Its caller MUST authenticate the transaction/context, establish its
// finalized ordered position, and bind/persist the resulting state and receipt.
// This reducer does not implement consensus, authentication or a complete node.
export const U64=(1n<<64n)-1n;
export const NATIVE_STATUS=Object.freeze({SUCCESS:0,DUPLICATE_TICKET:1,SELF_TRANSFER:2,ZERO_AMOUNT:3,FEE_CAP:4,INSUFFICIENT_FUNDS:5,RECIPIENT_OVERFLOW:6});
const check=(ok,message)=>{if(!ok)throw Error(message);};
const uint64=x=>typeof x==='bigint'&&x>=0n&&x<=U64;
const profiles=new WeakSet();
export function nativeExecutionProfile({accounts,initialBalances,fee=1n,maxPositions=4096}){
  check(Array.isArray(accounts)&&accounts.length>0&&accounts.length<=512,'Execution account bound');
  check(Array.isArray(initialBalances)&&initialBalances.length===accounts.length&&initialBalances.every(uint64),'Initial balances/ranges');
  check(uint64(fee)&&Number.isSafeInteger(maxPositions)&&maxPositions>0&&maxPositions<=65536,'Execution fee/position bound');
  let tickets=0;const allocation=accounts.map(a=>{
    const base=BigInt(a.nonceBase);check(uint64(base)&&Number.isSafeInteger(a.quota)&&a.quota>=0&&a.quota<=65536&&base+BigInt(a.quota)<=(1n<<64n),'Ticket allocation/range');
    const first=tickets;tickets+=a.quota;check(tickets<=65536,'Execution ticket bound');return Object.freeze({nonceBase:base,quota:a.quota,first});
  });
  const profile=Object.freeze({accounts:Object.freeze(allocation),initialBalances:Object.freeze([...initialBalances]),fee,maxPositions,ticketCount:tickets,supply:initialBalances.reduce((sum,x)=>sum+x,0n)});profiles.add(profile);return profile;
}
function requireProfile(p){check(p&&profiles.has(p),'Use an authenticated local execution profile');}
export function initialNativeExecution(profile){
  requireProfile(profile);return {p:0n,balances:[...profile.initialBalances],burned:0n,spent:Array(profile.ticketCount).fill(0),receipts:[]};
}
function validateState(profile,state){
  check(state&&Array.isArray(state.balances)&&state.balances.length===profile.accounts.length&&state.balances.every(uint64),'Account-state ranges');
  check(typeof state.burned==='bigint'&&state.burned>=0n&&state.burned<=profile.supply&&state.balances.reduce((sum,x)=>sum+x,state.burned)===profile.supply,'Supply conservation');
  check(Array.isArray(state.spent)&&state.spent.length===profile.ticketCount&&state.spent.every(x=>x===0||x===1),'Ticket bitmap');
  check(Array.isArray(state.receipts)&&state.receipts.length<profile.maxPositions&&typeof state.p==='bigint'&&state.p===BigInt(state.receipts.length),'Execution position/retention bound');
  state.receipts.forEach((r,i)=>check(r&&r.position===BigInt(i)&&/^[0-9a-f]{64}$/.test(r.id)&&Number.isInteger(r.ticket)&&r.ticket>=0&&r.ticket<profile.ticketCount&&Number.isInteger(r.status)&&r.status>=0&&r.status<=6&&uint64(r.fee),'Receipt structure'));
}
export function executeAuthenticatedTransfer(profile,parent,tx){
  requireProfile(profile);validateState(profile,parent);
  check(tx&&tx.opcode===1&&Number.isInteger(tx.sender)&&tx.sender>=0&&tx.sender<profile.accounts.length&&Number.isInteger(tx.recipient)&&tx.recipient>=0&&tx.recipient<profile.accounts.length,'Native transfer structure');
  check(uint64(tx.nonce)&&uint64(tx.amount)&&uint64(tx.maxFee)&&typeof tx.id==='string'&&/^[0-9a-f]{64}$/.test(tx.id),'Native transfer integer/identifier range');
  const owner=profile.accounts[tx.sender];check(tx.nonce>=owner.nonceBase&&tx.nonce<owner.nonceBase+BigInt(owner.quota),'Allocated ticket ownership');
  const ticket=owner.first+Number(tx.nonce-owner.nonceBase),balances=[...parent.balances],spent=[...parent.spent];let burned=parent.burned,status=NATIVE_STATUS.SUCCESS;
  if(spent[ticket])status=NATIVE_STATUS.DUPLICATE_TICKET;
  else{
    spent[ticket]=1;
    if(tx.sender===tx.recipient)status=NATIVE_STATUS.SELF_TRANSFER;
    else if(tx.amount===0n)status=NATIVE_STATUS.ZERO_AMOUNT;
    else if(tx.maxFee<profile.fee)status=NATIVE_STATUS.FEE_CAP;
    else if(balances[tx.sender]<tx.amount+profile.fee)status=NATIVE_STATUS.INSUFFICIENT_FUNDS;
    else if(balances[tx.recipient]+tx.amount>U64)status=NATIVE_STATUS.RECIPIENT_OVERFLOW;
    else{balances[tx.sender]-=tx.amount+profile.fee;balances[tx.recipient]+=tx.amount;burned+=profile.fee;}
  }
  const receipt={position:parent.p,id:tx.id,ticket,status,fee:status===NATIVE_STATUS.SUCCESS?profile.fee:0n};
  const state={p:parent.p+1n,balances,burned,spent,receipts:[...parent.receipts.map(r=>({...r})),receipt]};
  return {state,receipt};
}
