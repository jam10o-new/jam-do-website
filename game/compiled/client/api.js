import { archetypeFighter } from '../core/balance/fighters.js';
import { COLORS, availability, botTurn, framesOf, handAvailability, handOverToBot, namedFighter, replayFromRecord, settleRevision, startBattleBetween, stateOf, } from './session.js';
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
    let nextSession = 1;
    const sessionFor = (id) => sessions.get(typeof id === 'string' ? id : '') ?? null;
    const afterAction = (session) => {
        botTurn(session);
        settleRevision(session);
        return { state: stateOf(session) };
    };
    const host = {
        newBattle(request = {}) {
            return safe(() => {
                let player;
                if (request.character !== undefined) {
                    const found = namedFighter(request.character);
                    if (!found)
                        return { error: `unknown character: ${request.character}` };
                    player = found;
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
                else {
                    const playerColor = player.character.primary;
                    const botColor = request.opponent ?? COLORS[(COLORS.indexOf(playerColor) + 1) % COLORS.length];
                    bot = archetypeFighter(botColor);
                }
                const seed = request.seed ?? Date.now() % 1_000_000;
                const session = startBattleBetween(player, bot, seed);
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
        legal(sessionId, cardId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                // The earliest tick on which the card may actually be placed. A card
                // with lead needs its whole lead to be legal, so scanning is the
                // honest way to answer. Past ticks are legal too, so if none lies
                // ahead, the latest playable past tick is preferred.
                const found = availability(session, String(cardId));
                return { tick: found.tick, error: found.playable ? null : found.reason };
            });
        },
        playable(sessionId, tick = null) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                if (tick !== null && tick !== undefined && !Number.isInteger(tick))
                    return { error: 'tick must be an integer' };
                return { cards: handAvailability(session, tick === undefined ? null : tick) };
            });
        },
        frames(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                return { frames: framesOf(session) };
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
                if (session.battle.phase === 'live')
                    botTurn(session);
                return afterAction(session);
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
        handover(sessionId) {
            return safe(() => {
                const session = sessionFor(sessionId);
                if (!session)
                    return { error: 'unknown session' };
                handOverToBot(session);
                return { state: stateOf(session) };
            });
        },
        replay(record) {
            return safe(() => {
                const replay = replayFromRecord(record);
                return replay ?? { error: 'invalid replay record' };
            });
        },
    };
    return host;
}
