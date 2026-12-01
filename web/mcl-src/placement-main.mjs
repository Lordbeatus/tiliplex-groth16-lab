import {createPlacementSession} from './placement-session.mjs?v=7';

// Matches the worker message interface without moving verification off the page.
export class MainThreadVerifier {
 constructor(options={}) {
  this.stopped=false;
  this.session=createPlacementSession({...options,send:data=>{if(!this.stopped)queueMicrotask(()=>{if(!this.stopped)this.onmessage?.({data});});}});
 }
 postMessage(data){if(this.stopped)throw Error('Page verifier stopped');void this.session.dispatch(data);}
 terminate(){this.stopped=true;this.session.stop();}
}
