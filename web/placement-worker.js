let session;
const ready=import('./mcl-src/placement-session.mjs?v=7').then(({createPlacementSession})=>session=createPlacementSession({send:data=>postMessage(data)}));
onmessage=async({data})=>{try{await ready;await session.dispatch(data);}catch(error){postMessage({type:'error',message:String(error.stack??error)});}};
