/**
 * Netcode seams for the pure-browser client.
 *
 * The deterministic engine runs on every client. Views dispatch semantic
 * actions through a ViewNetHandle; attaching a NetLink forwards those actions
 * (and optional state snapshots) to peers. The default single-player path has
 * no link attached. WebRtcLink provides a browser-to-browser RTCDataChannel
 * link with manual offer/answer exchange, so a lobby or signalling server is
 * optional rather than required.
 *
 * This module uses no Node built-ins and has no game-rule dependencies.
 */
function isEnvelope(value) {
    if (!value || typeof value !== 'object')
        return false;
    const envelope = value;
    return (envelope.protocol === 1 &&
        (envelope.scope === 'match' || envelope.scope === 'battle' || envelope.scope === 'lobby') &&
        typeof envelope.kind === 'string' &&
        typeof envelope.from === 'string' &&
        typeof envelope.seq === 'number' &&
        envelope.payload !== null &&
        typeof envelope.payload === 'object');
}
/** Two in-memory endpoints wired together, for local tests and same-page demos. */
export function createLoopbackLinks(localId = 'local', remoteId = 'peer') {
    let seqA = 1;
    let seqB = 1;
    let open = true;
    const handlersA = [];
    const handlersB = [];
    const connectionA = [];
    const connectionB = [];
    const deliver = (handlers) => (envelope) => {
        if (!open)
            return;
        for (const handler of [...handlers])
            handler(envelope);
    };
    const linkA = {
        get localId() {
            return localId;
        },
        get remoteId() {
            return remoteId;
        },
        get connected() {
            return open;
        },
        send(scope, kind, payload = {}) {
            if (!open)
                return false;
            const envelope = { protocol: 1, scope, kind, from: localId, seq: seqA++, payload };
            deliver(handlersB)(envelope);
            return true;
        },
        subscribe(handler) {
            handlersA.push(handler);
            return () => {
                const index = handlersA.indexOf(handler);
                if (index >= 0)
                    handlersA.splice(index, 1);
            };
        },
        onConnection(handler) {
            connectionA.push(handler);
            return () => {
                const index = connectionA.indexOf(handler);
                if (index >= 0)
                    connectionA.splice(index, 1);
            };
        },
        close() {
            if (!open)
                return;
            open = false;
            for (const handler of [...connectionA, ...connectionB])
                handler(false);
        },
    };
    const linkB = {
        get localId() {
            return remoteId;
        },
        get remoteId() {
            return localId;
        },
        get connected() {
            return open;
        },
        send(scope, kind, payload = {}) {
            if (!open)
                return false;
            const envelope = { protocol: 1, scope, kind, from: remoteId, seq: seqB++, payload };
            deliver(handlersA)(envelope);
            return true;
        },
        subscribe(handler) {
            handlersB.push(handler);
            return () => {
                const index = handlersB.indexOf(handler);
                if (index >= 0)
                    handlersB.splice(index, 1);
            };
        },
        onConnection(handler) {
            connectionB.push(handler);
            return () => {
                const index = connectionB.indexOf(handler);
                if (index >= 0)
                    connectionB.splice(index, 1);
            };
        },
        close() {
            linkA.close();
        },
    };
    return [linkA, linkB];
}
/** One view's transport-facing handle. Works standalone or with any NetLink. */
export function createViewHandle(scope, localId = 'local') {
    const actionHandlers = [];
    const snapshotHandlers = [];
    let snapshotProvider = null;
    let attached = null;
    let unsubscribe = null;
    const receive = (envelope) => {
        if (envelope.scope !== scope)
            return;
        if (envelope.kind === 'snapshot') {
            const snapshot = envelope.payload.snapshot;
            for (const handler of [...snapshotHandlers])
                handler(snapshot, envelope.from);
            return;
        }
        const action = { kind: envelope.kind, payload: envelope.payload };
        for (const handler of [...actionHandlers]) {
            try {
                const result = handler(action, { origin: 'remote', from: envelope.from });
                if (result && typeof result.catch === 'function') {
                    void result.catch(() => { });
                }
            }
            catch (error) {
                /* A view handler may reject a remote action; keep the link alive. */
            }
        }
    };
    return {
        scope,
        localId,
        get connected() {
            return attached?.connected === true;
        },
        get link() {
            return attached;
        },
        attach(link) {
            if (unsubscribe)
                unsubscribe();
            attached = link;
            unsubscribe = link.subscribe(receive);
        },
        detach() {
            if (unsubscribe)
                unsubscribe();
            unsubscribe = null;
            attached = null;
        },
        onAction(handler) {
            actionHandlers.push(handler);
            return () => {
                const index = actionHandlers.indexOf(handler);
                if (index >= 0)
                    actionHandlers.splice(index, 1);
            };
        },
        async dispatch(kind, payload = {}) {
            const action = { kind, payload };
            if (attached)
                attached.send(scope, kind, payload);
            let result;
            for (const handler of [...actionHandlers]) {
                result = await handler(action, { origin: 'local', from: localId });
            }
            return result;
        },
        snapshot() {
            return snapshotProvider ? snapshotProvider() : null;
        },
        setSnapshotProvider(provider) {
            snapshotProvider = provider;
        },
        sendSnapshot() {
            if (!attached || !snapshotProvider)
                return false;
            let snapshot;
            try {
                snapshot = snapshotProvider();
            }
            catch (error) {
                return false;
            }
            return attached.send(scope, 'snapshot', { snapshot });
        },
        onSnapshot(handler) {
            snapshotHandlers.push(handler);
            return () => {
                const index = snapshotHandlers.indexOf(handler);
                if (index >= 0)
                    snapshotHandlers.splice(index, 1);
            };
        },
    };
}
function rtcConstructor() {
    const scope = globalThis;
    return typeof scope.RTCPeerConnection === 'function' ? scope.RTCPeerConnection : null;
}
function parseDescription(text) {
    const value = JSON.parse(text);
    if (!value || typeof value.sdp !== 'string' || typeof value.type !== 'string') {
        throw new Error('invalid WebRTC signal');
    }
    return { type: value.type, sdp: value.sdp };
}
function encodeDescription(description) {
    if (!description)
        throw new Error('the peer has no local description');
    return JSON.stringify({ type: description.type, sdp: description.sdp });
}
/**
 * Browser-to-browser data-channel link.
 *
 * Initiator: `const offer = await link.createOffer();` send the string to the
 * other browser, then `await link.acceptAnswer(answer)`.
 * Answerer: `const answer = await link.acceptOffer(offer);` return it.
 * ICE candidates are gathered into the local SDP, so the two signal strings
 * are all a manual (serverless) lobby needs. A signalling server can carry
 * the same strings and add trickle ICE later without changing NetLink.
 */
export class WebRtcLink {
    localId;
    #pc;
    #channelName;
    #remoteId;
    #channel = null;
    #seq = 1;
    #queue = [];
    #closed = false;
    #subscribers = [];
    #connectionSubscribers = [];
    #notified = false;
    constructor(options) {
        const Ctor = rtcConstructor();
        if (!Ctor)
            throw new Error('RTCPeerConnection is not available in this environment');
        this.localId = options.localId;
        this.#remoteId = options.remoteId ?? null;
        this.#channelName = options.channelName ?? 'synthesis';
        this.#pc = new Ctor({ iceServers: [...(options.iceServers ?? [])] });
        this.#pc.addEventListener('datachannel', (event) => {
            const channel = event.channel;
            if (channel)
                this.#bindChannel(channel);
        });
        this.#pc.addEventListener('connectionstatechange', () => {
            if (this.#pc.connectionState === 'failed' || this.#pc.connectionState === 'closed' || this.#pc.connectionState === 'disconnected') {
                this.#notifyConnection();
            }
        });
    }
    get remoteId() {
        return this.#remoteId;
    }
    get connected() {
        return this.#channel?.readyState === 'open';
    }
    async createOffer() {
        const channel = this.#pc.createDataChannel(this.#channelName, { ordered: true });
        this.#bindChannel(channel);
        const offer = await this.#pc.createOffer();
        await this.#pc.setLocalDescription(offer);
        await this.#gatherIce();
        return encodeDescription(this.#pc.localDescription);
    }
    async acceptOffer(offerText) {
        await this.#pc.setRemoteDescription(parseDescription(offerText));
        const answer = await this.#pc.createAnswer();
        await this.#pc.setLocalDescription(answer);
        await this.#gatherIce();
        return encodeDescription(this.#pc.localDescription);
    }
    async acceptAnswer(answerText) {
        await this.#pc.setRemoteDescription(parseDescription(answerText));
    }
    send(scope, kind, payload = {}) {
        if (this.#closed)
            return false;
        const envelope = { protocol: 1, scope, kind, from: this.localId, seq: this.#seq++, payload };
        const text = JSON.stringify(envelope);
        if (this.#channel && this.#channel.readyState === 'open') {
            try {
                this.#channel.send(text);
                return true;
            }
            catch (error) {
                return false;
            }
        }
        if (this.#queue.length >= 256)
            return false;
        this.#queue.push(text);
        return true;
    }
    subscribe(handler) {
        this.#subscribers.push(handler);
        return () => {
            const index = this.#subscribers.indexOf(handler);
            if (index >= 0)
                this.#subscribers.splice(index, 1);
        };
    }
    onConnection(handler) {
        this.#connectionSubscribers.push(handler);
        return () => {
            const index = this.#connectionSubscribers.indexOf(handler);
            if (index >= 0)
                this.#connectionSubscribers.splice(index, 1);
        };
    }
    close() {
        if (this.#closed)
            return;
        this.#closed = true;
        try {
            this.#channel?.close();
        }
        catch (error) {
            /* ignore */
        }
        try {
            this.#pc.close();
        }
        catch (error) {
            /* ignore */
        }
        this.#notifyConnection();
    }
    #bindChannel(channel) {
        this.#channel = channel;
        channel.addEventListener('open', () => {
            this.#notifyConnection();
            const queued = this.#queue;
            this.#queue = [];
            for (const text of queued) {
                try {
                    channel.send(text);
                }
                catch (error) {
                    this.#queue.push(text);
                }
            }
        });
        channel.addEventListener('close', () => this.#notifyConnection());
        channel.addEventListener('message', (event) => {
            const data = event.data;
            if (typeof data !== 'string')
                return;
            let parsed;
            try {
                parsed = JSON.parse(data);
            }
            catch (error) {
                return;
            }
            if (!isEnvelope(parsed))
                return;
            if (this.#remoteId === null)
                this.#remoteId = parsed.from;
            for (const handler of [...this.#subscribers])
                handler(parsed);
        });
    }
    #notifyConnection() {
        const connected = this.connected;
        if (connected === this.#notified)
            return;
        this.#notified = connected;
        for (const handler of [...this.#connectionSubscribers])
            handler(connected);
    }
    #gatherIce() {
        if (this.#pc.iceGatheringState === 'complete')
            return Promise.resolve();
        return new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done)
                    return;
                done = true;
                resolve();
            };
            this.#pc.addEventListener('icegatheringstatechange', () => {
                if (this.#pc.iceGatheringState === 'complete')
                    finish();
            });
            const timer = setTimeout(finish, 2500);
            this.#pc.addEventListener('icegatheringstatechange', () => {
                if (done)
                    clearTimeout(timer);
            });
        });
    }
}
/** Whether the current browser exposes WebRTC data channels. */
export function webRtcAvailable() {
    return rtcConstructor() !== null;
}
/**
 * A serverless peer mesh builder.
 *
 * Add one or more existing NetLink signalling connections with `addSignal`
 * (for example a manually exchanged WebRtcLink, or a loopback pair in a
 * test). Nodes announce their known peers and their ids; a deterministic
 * lower-id dials a higher-id with a real RTC offer. Offers and answers are
 * routed as `lobby` envelopes through whichever peers are already connected,
 * adding the resulting data links as signal links too. Once two nodes have
 * connected, any further known peer is dialled automatically, so a lobby
 * converges without a central server.
 */
export class LobbyMesh {
    localId;
    #iceServers;
    #links = new Set();
    #unsubscribers = new Map();
    #peers = new Map();
    #connecting = new Set();
    #pending = new Map();
    #pendingRemote = new Map();
    #known = new Set();
    #seen = new Set();
    #peerHandlers = [];
    #seq = 1;
    constructor(options) {
        this.localId = options.localId;
        this.#iceServers = options.iceServers ?? [];
    }
    /** Attach a signalling link. The returned function removes it. */
    addSignal(link) {
        if (this.#links.has(link))
            return () => this.removeSignal(link);
        this.#links.add(link);
        const unsubscribe = link.subscribe((envelope) => {
            if (envelope.scope === 'lobby')
                void this.#receive(envelope, link);
        });
        this.#unsubscribers.set(link, unsubscribe);
        this.announce();
        return () => this.removeSignal(link);
    }
    removeSignal(link) {
        if (!this.#links.delete(link))
            return;
        const unsubscribe = this.#unsubscribers.get(link);
        if (unsubscribe)
            unsubscribe();
        this.#unsubscribers.delete(link);
    }
    onPeer(handler) {
        this.#peerHandlers.push(handler);
        return () => {
            const index = this.#peerHandlers.indexOf(handler);
            if (index >= 0)
                this.#peerHandlers.splice(index, 1);
        };
    }
    getPeer(peerId) {
        return this.#peers.get(peerId) ?? null;
    }
    peerIds() {
        return [...this.#peers.keys()];
    }
    /** Broadcast the known peer list so new connections can fill the mesh. */
    announce() {
        this.#send(undefined, 'announce', { peers: [...this.#known, this.localId] }, 5);
    }
    /** Begin an automatic offer/answer handshake with a known peer. */
    dial(peerId) {
        if (peerId === this.localId || this.#peers.has(peerId) || this.#connecting.has(peerId))
            return;
        this.#connecting.add(peerId);
        const link = new WebRtcLink({
            localId: this.localId,
            remoteId: peerId,
            iceServers: this.#iceServers,
        });
        const sessionId = `${this.localId}:${this.#seq++}`;
        this.#pending.set(sessionId, link);
        this.#pendingRemote.set(sessionId, peerId);
        void link
            .createOffer()
            .then((sdp) => {
            this.#send(peerId, 'offer', { sessionId, sdp }, 5);
        })
            .catch(() => {
            this.#connecting.delete(peerId);
            this.#pending.delete(sessionId);
            this.#pendingRemote.delete(sessionId);
        });
    }
    close() {
        for (const link of [...this.#links])
            this.removeSignal(link);
        for (const link of this.#peers.values())
            link.close();
        for (const link of this.#pending.values())
            link.close();
        this.#peers.clear();
        this.#pending.clear();
        this.#connecting.clear();
    }
    #send(to, action, data, ttl, exclude) {
        const messageId = `${this.localId}:${this.#seq++}`;
        this.#seen.add(messageId);
        const payload = {
            messageId,
            from: this.localId,
            ...(to === undefined ? {} : { to }),
            action,
            ttl,
            data,
        };
        for (const link of this.#links) {
            if (link === exclude)
                continue;
            link.send('lobby', 'mesh', payload);
        }
    }
    #forward(payload, exclude) {
        const ttl = Number(payload.ttl ?? 0);
        if (ttl <= 0)
            return;
        for (const link of this.#links) {
            if (link === exclude)
                continue;
            link.send('lobby', 'mesh', { ...payload, ttl: ttl - 1 });
        }
    }
    async #receive(envelope, source) {
        if (envelope.scope !== 'lobby' || envelope.kind !== 'mesh')
            return;
        const payload = envelope.payload;
        const messageId = String(payload.messageId ?? '');
        if (messageId === '' || this.#seen.has(messageId))
            return;
        this.#seen.add(messageId);
        if (this.#seen.size > 2048) {
            const first = this.#seen.values().next().value;
            if (first !== undefined)
                this.#seen.delete(first);
        }
        const action = String(payload.action ?? '');
        const from = String(payload.from ?? '');
        const to = payload.to === undefined || payload.to === null ? undefined : String(payload.to);
        if (from === '' || from === this.localId)
            return;
        const data = (payload.data ?? {});
        if (to === this.localId) {
            await this.#handleAction(action, from, data);
            return;
        }
        this.#forward(payload, source);
        if (to === undefined)
            await this.#handleAction(action, from, data);
    }
    async #handleAction(action, from, data) {
        if (action === 'announce') {
            const peers = Array.isArray(data.peers) ? data.peers.map(String) : [from];
            for (const peer of peers) {
                if (peer === this.localId)
                    continue;
                this.#known.add(peer);
            }
            this.#known.add(from);
            if (this.localId < from)
                this.dial(from);
            return;
        }
        if (action === 'offer') {
            const sessionId = String(data.sessionId ?? '');
            const sdp = String(data.sdp ?? '');
            if (sessionId === '' || sdp === '')
                return;
            const link = new WebRtcLink({ localId: this.localId, remoteId: from, iceServers: this.#iceServers });
            try {
                const answer = await link.acceptOffer(sdp);
                this.#seen.add(sessionId);
                this.#send(from, 'answer', { sessionId, sdp: answer }, 5);
                this.#bindPeer(from, link);
            }
            catch (error) {
                link.close();
            }
            return;
        }
        if (action === 'answer') {
            const sessionId = String(data.sessionId ?? '');
            const sdp = String(data.sdp ?? '');
            const link = this.#pending.get(sessionId);
            const peerId = this.#pendingRemote.get(sessionId) ?? from;
            if (!link || sdp === '')
                return;
            this.#pending.delete(sessionId);
            this.#pendingRemote.delete(sessionId);
            try {
                await link.acceptAnswer(sdp);
                this.#bindPeer(peerId, link);
            }
            catch (error) {
                this.#connecting.delete(peerId);
                link.close();
            }
        }
    }
    #bindPeer(peerId, link) {
        if (this.#peers.has(peerId)) {
            link.close();
            return;
        }
        this.#peers.set(peerId, link);
        this.#connecting.delete(peerId);
        this.#known.add(peerId);
        this.addSignal(link);
        const notify = () => {
            if (!link.connected)
                return;
            for (const handler of [...this.#peerHandlers])
                handler({ peerId, link });
        };
        link.onConnection((connected) => {
            if (connected)
                notify();
        });
        if (link.connected)
            notify();
    }
}
