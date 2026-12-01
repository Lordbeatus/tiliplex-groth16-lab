// At most one deadline timer. Abort/ingress can wake a sleeping worker without
// a polling interval. This owns neither a network transport nor verification.
export function createDeadlineWaiter({set=setTimeout,clear=clearTimeout}={}){
  let pending=null;
  const wake=()=>{if(pending){const {id,resolve}=pending;pending=null;clear(id);resolve();}};
  return {
    sleep(ms){
      if(pending)throw Error('Concurrent deadline waits');
      if(!Number.isFinite(ms)||ms<0)throw Error('Invalid deadline wait');
      return new Promise(resolve=>{
        const entry={id:null,resolve};pending=entry;
        entry.id=set(()=>{if(pending===entry){pending=null;resolve();}},ms);
      });
    },
    wake,close:wake,
  };
}

// Real ingress uses ownership transfer, not structured-clone copies. The
// receiver must still validate byte lengths, format, context and proof.
export function transferPacket(target,buffer,metadata={}){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength===0)throw Error('Expected a nonempty transferable ArrayBuffer');
  if(!target||typeof target.postMessage!=='function')throw Error('Missing message target');
  target.postMessage({type:'proof-packet',metadata,buffer},[buffer]);
}
