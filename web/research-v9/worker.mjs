import {createSession} from './session.mjs';
const session=createSession({send:message=>postMessage(message)});
globalThis.onmessage=event=>session.dispatch(event.data);
