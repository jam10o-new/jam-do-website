import { archetypeFighter, randomFighter } from '../core/balance/fighters.js';
import { Rng } from '../core/rng.js';
import { COLORS, availability, botTurn, framesOf, handAvailability, handOverToBot, handQuickAvailability, livePlayableOptionsStep, namedFighter, nearbyPlayable, replayFromRecord, settleRevision, spectateFinish, spectateTurn, startBattleBetween, startTutorialSession, stateOf, stepOf, stepsOf, } from './session.js';
import { actMatch, advanceMatch, matchStateOf, startMatchSession, } from './match-session.js';
function safe(run) {
    try {
        return run();
    }
    catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
}
export function createEngineHost() {
    const sessions = new Map();
    const matches = new Map();
    let nextSession = 1;
    let nextMatch = 1;
    const sessionFor = (id) => sessions.get(typeof id === 'string' ? id : '') ?? null;
    const matchFor = (id) => matches.get(typeof id === 'string' ? id : '') ?? null;
    /** Keep the live human-duel Session addressable through the normal battle methods. */
    const trackMatchBattle = (ms, previousId) => {
        const current = ms.activeDuel?.battleId ?? null;
        if (previousId !== null && previousId !== current)
            sessions.delete(previousId);
        if (current !== null && ms.humanBattle !== null)
            sessions.set(current, ms.humanBattle);
    };
    const afterAction = (session) => {
        botTurn(session);
        settleRevision(session);
        return { state: stateOf(session) };
    };
    const host = {
        newBattle(request = {}) {
            return safe(() => {
                const seed = request.seed ?? Date.now() % 1_000_000;
                // The random fighter is drawn from the match seed, so the same seed always gives the same duel.
                const draws = new Rng(seed);
                const drawRandom = (side) => {
                    const drawn = randomFighter(draws, 100 + (side === 'player' ? 0 : 1), 'varied');
                    return { ...drawn, character: { ...drawn.character, id: `random:${side}`, title: 'Uncoloured', colorless: true } };
                };
                let player;
                if (request.character !== undefined) {
                    const found = namedFighter(request.character);
                    if (!found)
                        return { error: `unknown character: ${request.character}` };
                    player = found;
                }
                else if (request.random === true) {
                    player = drawRandom('player');
                }
                else {
                    player = archetypeFighter(request.color ?? 'red');
                }
                let bot;
                if (request.opponentCharacter !== undefined) {
                    const found = namedFighter(request.opponentCharacter);
                    if (!found)
                        return { error: `unknown character: ${request.opponentCharacter}` };
                    bot = found;
                }
                else if (request.opponentRandom === true) {
                    bot = drawRandom('opponent');
                }
                else {
                    const playerColor = player.character.primary;
                    const botColor = request.opponent ?? COLORS[(COLORS.indexOf(playerColor) + 1) % COLORS.length];
                    bot = archetypeFighter(botColor);
                }
                const session = startBattleBetween(player, bot, seed, request.spectate === true);
                const id = `s${nextSession++}`;
                sessions.set(id, session);
                return { session: id, state: stateOf(session, true) };
            });
        },
        newTutorial(request = {}) {
            return safe(() => {
                const characterId = typeof request.character === 'string' ? request.character : '';
                const session = startTutorialSession(characterId);
                if (session === null)
                    return { error: `no tutorial for character: ${characterId}` };
                const id = `s${nextSession++}`;
                sessions.set(id, session);
                return { session: id, state: stateOf(session, true) };
            });
        },
        state(sessionId, tick = null) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                return {
                    state: tick === null || tick === undefined ? stateOf(session, true) : stateOf(session, false, Number(tick)),
                };
            });
        },
        legal(sessionId, cardId, tick = null) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                if (tick !== null && tick !== undefined && !Number.isInteger(tick))
                    return { error: 'tick must be an integer' };
                // One tick only: never search the timeline for a playable step. The
                // user-facing path disables scanning and drives statuses from cached
                // per-step state instead.
                const found = availability(session, String(cardId), tick === undefined ? null : tick);
                return { tick: found.tick, error: found.playable ? null : found.reason };
            });
        },
        nearbyPlayable(sessionId, cardId, fromTick, span) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                if (!Number.isInteger(fromTick))
                    return { error: 'tick must be an integer' };
                const reach = span === undefined ? undefined : Math.max(1, Math.floor(Number(span) || 1));
                return { ...nearbyPlayable(session, String(cardId), Number(fromTick), reach) };
            });
        },
        liveOptions(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                const battle = session.battle;
                const lastPlaced = battle.timeline[battle.timeline.length - 1];
                const step = livePlayableOptionsStep(session, 12);
                return {
                    options: step.options,
                    complete: step.complete,
                    timelineVersion: lastPlaced ? lastPlaced.seq : 0,
                    now: battle.now,
                    phase: battle.phase,
                    inCheck: battle.inCheck(session.playerSide),
                    over: battle.over,
                };
            });
        },
        playable(sessionId, tick = null) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                if (tick !== null && tick !== undefined && !Number.isInteger(tick))
                    return { error: 'tick must be an integer' };
                const t = tick === undefined || tick === null ? session.battle.now : tick;
                return {
                    cards: handAvailability(session, t),
                    tick: t,
                    resources: session.battle.resourceAt(t),
                    provisional: false,
                };
            });
        },
        /**
         * Cheap per-card prechecks at one tick, read from cached step state with
         * no placement trial. The player notices here the moment a card might have
         * become playable; the exact answer still comes from `playable`.
         */
        mayPlay(sessionId, tick = null) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                if (tick !== null && tick !== undefined && !Number.isInteger(tick))
                    return { error: 'tick must be an integer' };
                const t = tick === undefined || tick === null ? session.battle.now : tick;
                return { cards: handQuickAvailability(session, t), tick: t, provisional: true };
            });
        },
        step(sessionId, tick) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                if (!Number.isInteger(tick))
                    return { error: 'tick must be an integer' };
                return stepOf(session, tick);
            });
        },
        steps(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                return stepsOf(session);
            });
        },
        frames(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                // Frames and the cached per-step resource states are produced from
                // the same timeline snapshot, so scrubbing needs no further engine
                // calls for the resources shown on each step.
                return { frames: framesOf(session), resources: session.battle.resourceSteps };
            });
        },
        place(sessionId, cardId, tick) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                const error = session.battle.place(session.playerSide, String(cardId), Number(tick));
                if (error !== null)
                    return { error };
                return afterAction(session);
            });
        },
        advance(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                return afterAction(session);
            });
        },
        spectateTurn(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                spectateTurn(session);
                return { state: stateOf(session) };
            });
        },
        spectateFinish(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                spectateFinish(session);
                return { state: stateOf(session, true) };
            });
        },
        pass(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                const error = session.battle.pass();
                if (error !== null)
                    return { error };
                return afterAction(session);
            });
        },
        handover(sessionId, locked) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                const reserved = locked === undefined ? undefined : Array.isArray(locked) ? locked.map(String) : [];
                handOverToBot(session, reserved);
                return { state: stateOf(session) };
            });
        },
        replay(record) {
            return safe(() => {
                const replay = replayFromRecord(record);
                return replay ?? { error: 'invalid replay record' };
            });
        },
        newMatch(request = {}) {
            return safe(() => {
                const ms = startMatchSession(request);
                const id = `m${nextMatch++}`;
                matches.set(id, ms);
                return { match: id, state: matchStateOf(ms) };
            });
        },
        matchState(matchId) {
            return safe(() => {
                const ms = matchFor(matchId);
                if (!ms)
                    return { error: 'unknown match' };
                return { state: matchStateOf(ms) };
            });
        },
        matchAct(matchId, action) {
            return safe(() => {
                const ms = matchFor(matchId);
                if (!ms)
                    return { error: 'unknown match' };
                const problem = actMatch(ms, action);
                if (problem !== null)
                    return { error: problem };
                return { state: matchStateOf(ms) };
            });
        },
        matchAdvance(matchId, ticks = 1) {
            return safe(() => {
                const ms = matchFor(matchId);
                if (!ms)
                    return { error: 'unknown match' };
                const count = Number.isInteger(ticks) ? Math.max(1, Math.min(Number(ticks), 10000)) : 1;
                let previousId = ms.activeDuel?.battleId ?? null;
                let state = matchStateOf(ms);
                for (let i = 0; i < count; i++) {
                    const before = ms.match.round;
                    const wasAuction = ms.match.phase === 'auction' && ms.match.auctionOpen;
                    state = advanceMatch(ms);
                    trackMatchBattle(ms, previousId);
                    previousId = ms.activeDuel?.battleId ?? null;
                    if (ms.activeDuel !== null)
                        break;
                    if (!wasAuction)
                        break;
                    if (ms.match.round !== before)
                        break;
                    if (!(ms.match.phase === 'auction' && ms.match.auctionOpen))
                        break;
                }
                return { state, ...(ms.activeDuel === null ? {} : { duelBattle: ms.activeDuel.battleId }) };
            });
        },
    };
    return host;
}
