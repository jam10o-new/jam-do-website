/**
 * Web Worker entry for the client-only engine.
 *
 * Keeping cached step lookups, frame rebuilds and bot turns here means the
 * render loop and gesture handling never wait for the rules.
 */
import { createEngineHost } from './api.js';
const host = createEngineHost();
const scope = globalThis;
scope.onmessage = (event) => {
    const request = event.data;
    if (!request || typeof request !== 'object')
        return;
    const { id, method, args } = request;
    try {
        const fn = host[method];
        if (typeof fn !== 'function') {
            scope.postMessage({ id, error: `unknown engine method: ${String(method)}` });
            return;
        }
        const result = fn.apply(host, Array.isArray(args) ? args : []);
        scope.postMessage({ id, result });
    }
    catch (error) {
        scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
