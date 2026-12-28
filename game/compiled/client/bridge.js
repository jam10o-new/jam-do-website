/**
 * Main-thread bridge to the client-side engine.
 *
 * The battle runs in a Web Worker when one is available (so cached step
 * lookups, frame rebuilds and bot turns never block the interface) and falls
 * back to the same engine on the main thread for Node tests or hosts without
 * module workers. Replays are
 * static files next to the compiled client; no API server is involved.
 */
import { createEngineHost, } from './api.js';
const pending = new Map();
let nextRequestId = 1;
let worker = null;
let fallback = null;
function documentBaseUri() {
    const doc = globalThis.document;
    return doc && typeof doc.baseURI === 'string' ? doc.baseURI : null;
}
function canUseWorker() {
    const ctor = globalThis.Worker;
    const base = documentBaseUri();
    return typeof ctor === 'function' && typeof base === 'string' && /^https?:/i.test(base);
}
if (canUseWorker()) {
    try {
        const WorkerCtor = globalThis.Worker;
        const instance = new WorkerCtor(new URL('./worker.js', import.meta.url), { type: 'module' });
        instance.onmessage = (event) => {
            const message = event.data;
            const slot = pending.get(message.id);
            if (!slot)
                return;
            pending.delete(message.id);
            if ('error' in message)
                slot.reject(new Error(message.error));
            else
                slot.resolve(message.result);
        };
        instance.onerror = (event) => {
            const reason = event && event.message ? event.message : 'engine worker failed';
            for (const [id, slot] of [...pending]) {
                pending.delete(id);
                slot.reject(new Error(reason));
            }
            // Drop the failed worker so later calls use the main-thread fallback.
            try {
                instance.terminate();
            }
            catch (error) {
                /* ignore */
            }
            if (worker === instance)
                worker = null;
        };
        worker = instance;
    }
    catch (error) {
        worker = null;
    }
}
function request(method, args) {
    if (worker) {
        const instance = worker;
        return new Promise((resolve, reject) => {
            const id = nextRequestId++;
            pending.set(id, { resolve, reject });
            try {
                const message = { id, method, args };
                instance.postMessage(message);
            }
            catch (error) {
                pending.delete(id);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }
    if (!fallback)
        fallback = createEngineHost();
    const host = fallback;
    try {
        const fn = host[method];
        const result = fn.apply(host, args);
        return Promise.resolve(result);
    }
    catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
}
export const engine = {
    newBattle(requestBody = {}) {
        return request('newBattle', [requestBody]);
    },
    newTutorial(requestBody = {}) {
        return request('newTutorial', [requestBody]);
    },
    state(session, tick = null) {
        return request('state', [session, tick]);
    },
    legal(session, cardId, tick = null) {
        return request('legal', [session, cardId, tick]);
    },
    playable(session, tick = null) {
        return request('playable', [session, tick]);
    },
    nearbyPlayable(session, cardId, fromTick, span) {
        return request('nearbyPlayable', span === undefined ? [session, cardId, fromTick] : [session, cardId, fromTick, span]);
    },
    liveOptions(session) {
        return request('liveOptions', [session]);
    },
    mayPlay(session, tick = null) {
        return request('mayPlay', [session, tick]);
    },
    step(session, tick) {
        return request('step', [session, tick]);
    },
    steps(session) {
        return request('steps', [session]);
    },
    frames(session) {
        return request('frames', [session]);
    },
    place(session, cardId, tick) {
        return request('place', [session, cardId, tick]);
    },
    advance(session) {
        return request('advance', [session]);
    },
    spectateTurn(session) {
        return request('spectateTurn', [session]);
    },
    spectateFinish(session) {
        return request('spectateFinish', [session]);
    },
    pass(session) {
        return request('pass', [session]);
    },
    handover(session, locked) {
        return request('handover', locked === undefined ? [session] : [session, locked]);
    },
    newMatch(requestBody = {}) {
        return request('newMatch', [requestBody]);
    },
    matchState(matchId) {
        return request('matchState', [matchId]);
    },
    matchAct(matchId, action) {
        return request('matchAct', [matchId, action]);
    },
    matchAdvance(matchId, ticks = 1) {
        return request('matchAdvance', [matchId, ticks]);
    },
};
function replayBaseUrl() {
    try {
        return new URL('../replays/', import.meta.url).href;
    }
    catch {
        const base = documentBaseUri();
        if (base && /^https?:/i.test(base))
            return new URL('./compiled/replays/', base).href;
        return './compiled/replays/';
    }
}
async function fetchJson(url) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok)
        throw new Error(`could not load ${url} (${response.status})`);
    return response.json();
}
let manifestPromise = null;
function replayManifest() {
    if (!manifestPromise) {
        manifestPromise = fetchJson(`${replayBaseUrl()}manifest.json`)
            .then((value) => {
            const files = value?.files;
            return { files: Array.isArray(files) ? files : [] };
        })
            .catch((error) => {
            manifestPromise = null;
            throw error;
        });
    }
    return manifestPromise;
}
export async function listReplays() {
    return replayManifest();
}
export async function loadReplayFile(file, index) {
    let manifest;
    try {
        manifest = await replayManifest();
    }
    catch (error) {
        return { error: `Could not load replays: ${error instanceof Error ? error.message : String(error)}` };
    }
    const entry = manifest.files.find((candidate) => candidate.path === file);
    if (!entry)
        return { error: 'no such replay' };
    const battle = entry.battles.find((candidate) => candidate.index === Number(index));
    if (!battle) {
        const available = entry.battles.map((candidate) => candidate.index).join(', ');
        return { error: `Battle ${index} is not in the bundled sample; available: ${available || 'none'}` };
    }
    try {
        const record = await fetchJson(`${replayBaseUrl()}${encodeURIComponent(battle.file)}`);
        return await request('replay', [record]);
    }
    catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
}
