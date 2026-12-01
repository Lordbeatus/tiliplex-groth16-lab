// Serial bounded queue: header hashing may yield, but proof verification must
// not overlap because the verifier reuses scratch objects.
export function createProofQueue({verify,onResult,maxPending=64,now=()=>performance.now()}) {
 const queue=[];let active=false,failed=null,received=0,completed=0,maxDepth=0,drainWaiters=[];
 const settle=()=>{if(!active&&!queue.length){for(const w of drainWaiters.splice(0))failed?w.reject(failed):w.resolve();}};
 const pump=async()=>{
  if(active||failed)return;active=true;
  try{while(queue.length){const job=queue.shift(),start=now();
   const accepted=await verify(job.packet);const end=now();
   if(!accepted)throw Error('Cryptographic verification rejected job '+job.id);
   completed++;onResult({id:job.id,serviceMs:end-start,queueMs:start-job.enqueuedMs});
  }}catch(e){failed=e;queue.length=0;}finally{active=false;settle();}
 };
 return {push(jobs){
  if(failed)throw failed;
  if(!Array.isArray(jobs)||!jobs.length||jobs.length>2)throw Error('Invalid arrival batch');
  if(queue.length+(active?1:0)+jobs.length>maxPending)throw Error('Verifier queue capacity exceeded');
  for(let i=0;i<jobs.length;i++)if(jobs[i].id!==received+i)throw Error('Out-of-order or duplicate job');
  const enqueuedMs=now();received+=jobs.length;queue.push(...jobs.map(j=>({...j,enqueuedMs})));
  maxDepth=Math.max(maxDepth,queue.length+(active?1:0));void pump();
 },async drain(){if(failed)throw failed;if(!active&&!queue.length)return;await new Promise((resolve,reject)=>drainWaiters.push({resolve,reject}));},
 metrics(){return {received,completed,maxDepth,capacity:maxPending};}};
}
