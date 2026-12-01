import {createSession} from './session.mjs';const session=createSession({send:x=>postMessage(x)});globalThis.onmessage=e=>session.dispatch(e.data);
