/**
 * The single-player battle session, hosted in the browser.
 *
 * This is the same battle engine the Node tools and tests use, wrapped with
 * the player's seat, the archetype bot and the payloads the UI draws. Nothing
 * here touches the server or the DOM, so it runs in a Web Worker, on the main
 * thread as a fallback, and in Node tests.
 */
import { Rng } from '../core/rng.js';
import { Battle } from '../core/battle/engine.js';
import { BattleBots } from '../core/battle/bots.js';
import { SOUL_START, runTimeline, } from '../core/battle/sim.js';
import { specOf } from '../core/card/to-spec.js';
import { EXAMPLES, SIGNATURE_ACTIONS } from '../content/examples.js';
import { CHARACTERS } from '../content/characters.js';
import { archetypeFighter, namedFighters, standardBody } from '../core/balance/fighters.js';
import { prepareLoadout } from '../core/balance/direct.js';
import { ARCHETYPE_OF_COLOR } from '../core/wheel.js';
export const COLORS = ['red', 'yellow', 'blue', 'purple', 'green', 'orange'];
export const COLOR_LABEL = {
    red: 'Red',
    yellow: 'Yellow',
    blue: 'Blue',
    purple: 'Purple',
    green: 'Green',
    orange: 'Orange',
};
/** The named character with this id, as a battle fighter; null when unknown. */
export function namedFighter(id) {
    return namedFighters(CHARACTERS).find((fighter) => fighter.character.id === id) ?? null;
}
export function startBattle(playerColor, botColor, seed) {
    return startBattleBetween(archetypeFighter(playerColor), archetypeFighter(botColor), seed);
}
/** Start a battle between any two fighters: colour archetypes or named characters. */
export function startBattleBetween(player, bot, seed) {
    const playerColor = player.character.primary;
    const botColor = bot.character.primary;
    const rng = new Rng(seed);
    const options = { examples: EXAMPLES, towerLevel: 3, cardsPerFighter: 8, maxCardLevel: 5 };
    const playerLoadout = prepareLoadout(rng, player, options);
    const botLoadout = prepareLoadout(rng, bot, options);
    const cards = new Map();
    const compositions = new Map();
    const fighter = (balance, side, prepared) => {
        const loadout = [];
        const cardLevels = {};
        for (let i = 0; i < prepared.cards.length; i++) {
            const id = `b${side}:${i}`;
            const entry = prepared.cards[i];
            if (entry === undefined)
                continue;
            cards.set(id, specOf(id, entry.card, entry.level));
            compositions.set(id, entry.card);
            loadout.push(id);
            cardLevels[id] = entry.level;
        }
        const signature = SIGNATURE_ACTIONS[balance.character.id] ?? [];
        const signatureLevel = Math.max(1, ...Object.values(cardLevels));
        for (let j = 0; j < signature.length; j++) {
            const action = signature[j];
            if (action === undefined)
                continue;
            const id = `s${side}:${j}`;
            cards.set(id, specOf(id, action, signatureLevel));
            compositions.set(id, action);
            loadout.push(id);
            cardLevels[id] = signatureLevel;
        }
        const body = balance.character.body ?? standardBody();
        return {
            characterId: balance.character.id,
            level: 1,
            loadout,
            cardLevels,
            maxHealth: body.health ?? 300,
            maxEnergy: body.energy ?? 100,
            startingSoul: SOUL_START - 1,
            body,
        };
    };
    const setup = {
        durationTicks: 300,
        fighters: [fighter(player, 0, playerLoadout), fighter(bot, 1, botLoadout)],
        entry: [playerColor, botColor],
    };
    // The human chooses between multiple ways out of check; only a forced
    // single answer is played for them. The bot still answers its own checks.
    const battle = new Battle(setup, cards, { autoAnswerCheck: ['unique', 'auto'] });
    const bots = new BattleBots(cards, {
        styles: ['balanced', 'balanced'],
        archetypes: [ARCHETYPE_OF_COLOR[playerColor], ARCHETYPE_OF_COLOR[botColor]],
        rng,
    });
    const nameOf = (balance) => balance.population === 'named' ? balance.character.name : COLOR_LABEL[balance.character.primary];
    return {
        battle,
        bots,
        cards,
        compositions,
        playerSide: 0,
        playerColor,
        botColor,
        playerName: nameOf(player),
        botName: nameOf(bot),
    };
}
export function topsOf(terrain) {
    const tops = [];
    for (let z = 0; z < terrain.depth; z++) {
        for (let x = 0; x < terrain.width; x++)
            tops.push(terrain.topSolidY(x, z));
    }
    return tops;
}
export function terrainPayload(session) {
    const terrain = session.battle.state.terrain;
    return { width: terrain.width, depth: terrain.depth, height: terrain.height, tops: topsOf(terrain) };
}
function fieldView(field) {
    return {
        owner: field.owner,
        x: field.x,
        z: field.z,
        radius: field.radius,
        tag: field.tag,
        expires: field.expires,
        distortion: field.distortion,
    };
}
function constructView(construct) {
    return {
        owner: construct.owner,
        x: construct.x,
        z: construct.z,
        radius: construct.radius,
        health: construct.health,
        maxHealth: construct.maxHealth,
        tag: construct.tag,
        mode: construct.mode,
        expires: construct.expires,
    };
}
/** Cells whose top changed between two terrain snapshots: [index, top]. */
export function topsDiff(before, after) {
    const changed = [];
    for (let i = 0; i < after.length; i++)
        if (before[i] !== after[i])
            changed.push([i, after[i]]);
    return changed;
}
const FOE_TARGETED = new Set([
    'damage', 'destroy-terrain', 'sinkhole', 'drain-energy', 'drain-mass', 'push', 'mark',
    'regen-cut', 'slow', 'weaken', 'interrupt', 'anti-chroma-field', 'retarget', 'cripple',
    'max-health-cut', 'heal-cut', 'paradox-strike', 'vulnerability-strike', 'flaw-strike',
    'vulnerability-scan', 'add-marker', 'lockdown', 'speed-damage', 'prune-mark',
    'copy-passives', 'reality-patch', 'resistance-damage', 'max-cut-strike', 'analyze',
    'key-increment', 'key-halve',
]);
function effectKinds(spec) {
    if (!spec)
        return [];
    return [...new Set(spec.effects.map((effect) => effect.kind))];
}
function cardTargetsFoe(spec) {
    return spec !== undefined && spec.effects.some((effect) => FOE_TARGETED.has(effect.kind));
}
function normalTick(tick) {
    if (!Number.isFinite(tick))
        return null;
    const t = Math.floor(tick);
    return Number.isInteger(t) ? t : null;
}
/** Cheap availability from cached per-step state at one tick; never runs a timeline trial. */
export function quickAvailability(session, cardId, tick) {
    const battle = session.battle;
    const side = session.playerSide;
    const t = normalTick(tick);
    if (t === null)
        return { playable: false, reason: 'tick must be an integer', tick: null, provisional: true };
    const problem = battle.quickCanPlace(side, cardId, t);
    return {
        playable: problem === null,
        reason: problem,
        tick: problem === null ? t : null,
        provisional: true,
    };
}
/** Exact availability on one tick: one placement trial, never a scan across the timeline. */
export function availability(session, cardId, tick) {
    const battle = session.battle;
    const side = session.playerSide;
    const t = tick === undefined || tick === null ? battle.now : normalTick(tick);
    if (t === null)
        return { playable: false, reason: 'tick must be an integer', tick: null };
    const quick = battle.quickCanPlace(side, cardId, t);
    if (quick !== null)
        return { playable: false, reason: quick, tick: null };
    const problem = battle.canPlace(side, cardId, t);
    return { playable: problem === null, reason: problem, tick: problem === null ? t : null };
}
function cardIds(session) {
    return session.battle.setup.fighters[session.playerSide]?.loadout ?? [];
}
/** Cheap, cached per-card statuses at one timeline step. */
export function handQuickAvailability(session, tick) {
    const battle = session.battle;
    const t = tick === undefined || tick === null ? battle.now : normalTick(tick);
    const cards = {};
    if (t === null) {
        for (const id of cardIds(session))
            cards[id] = { playable: false, reason: 'tick must be an integer', tick: null, provisional: true };
        return cards;
    }
    // Warm the cached step projection once; quickAvailability below stays O(1)
    // per card and never rebuilds the timeline.
    battle.resourceAt(t);
    for (const id of cardIds(session))
        cards[id] = quickAvailability(session, id, t);
    return cards;
}
/** Exact per-card statuses at one tick (one trial per card; diagnostics only, not live play). */
export function handAvailability(session, tick) {
    const battle = session.battle;
    const t = tick === undefined || tick === null ? battle.now : normalTick(tick);
    const cards = {};
    for (const id of cardIds(session)) {
        cards[id] = t === null
            ? { playable: false, reason: 'tick must be an integer', tick: null }
            : availability(session, id, t);
    }
    return cards;
}
/** Cached per-step resources and cheap card statuses for one timeline step. */
export function stepOf(session, tick) {
    const battle = session.battle;
    const t = Math.max(0, Math.min(Math.floor(tick), battle.setup.durationTicks));
    return {
        tick: t,
        resources: battle.resourceAt(t),
        cards: handQuickAvailability(session, t),
        now: battle.now,
        phase: battle.phase,
        over: battle.over,
    };
}
/** All cached per-step resource states for the current timeline. */
export function stepsOf(session) {
    const battle = session.battle;
    const lastPlaced = battle.timeline[battle.timeline.length - 1];
    return {
        steps: battle.resourceSteps,
        now: battle.now,
        durationTicks: battle.setup.durationTicks,
        timelineVersion: lastPlaced ? lastPlaced.seq : 0,
        phase: battle.phase,
        over: battle.over,
    };
}
/**
 * In revision, a player with no playable placement passes automatically so
 * the endgame does not stall on a removed Pass button. Candidate ticks are
 * found with the cached quick check; only a candidate that passes it pays for
 * a single exact placement trial before deciding.
 */
export function settleRevision(session) {
    const battle = session.battle;
    const side = session.playerSide;
    const botSide = (1 - side);
    for (let guard = 0; guard < 16; guard++) {
        if (battle.over || battle.phase !== 'revision')
            return;
        if (battle.inCheck(side))
            return;
        if (battle.turn === botSide) {
            botTurn(session);
            continue;
        }
        let anyPlayable = false;
        outer: for (const id of cardIds(session)) {
            for (let tick = battle.setup.durationTicks - 1; tick >= 0; tick--) {
                if (battle.quickCanPlace(side, id, tick) !== null)
                    continue;
                if (battle.canPlace(side, id, tick) === null) {
                    anyPlayable = true;
                    break outer;
                }
            }
        }
        if (anyPlayable)
            return;
        if (battle.pass() !== null)
            return;
    }
}
/** Cards placed on the timeline but not resolved yet on this tick. */
function inFlightAt(tick, timeline, cardOf) {
    const list = [];
    for (const placed of timeline) {
        if (placed.cardId === null)
            continue;
        if (tick < placed.placedAt || tick > placed.tick)
            continue;
        const spec = cardOf(placed.cardId);
        const span = placed.tick - placed.placedAt;
        list.push({
            seq: placed.seq,
            owner: placed.owner,
            name: spec?.name ?? placed.cardId,
            color: spec?.color ?? null,
            kinds: effectKinds(spec),
            target: cardTargetsFoe(spec) ? 1 - placed.owner : placed.owner,
            fromTick: placed.placedAt,
            dueTick: placed.tick,
            progress: span <= 0 ? 1000 : Math.min(1000, Math.floor(((tick - placed.placedAt) * 1000) / span)),
        });
    }
    return list;
}
/** Outcomes grouped by the frame that shows them (resolution due at tick t is visible on frame t + 1). */
function resolvedFrames(outcomes, timeline, cardOf) {
    const bySeq = new Map(timeline.map((placed) => [placed.seq, placed]));
    const byFrame = new Map();
    for (const outcome of outcomes) {
        const placed = bySeq.get(outcome.seq);
        const spec = placed && placed.cardId !== null ? cardOf(placed.cardId) : undefined;
        const frameTick = outcome.tick + 1;
        const list = byFrame.get(frameTick) ?? [];
        list.push({
            seq: outcome.seq,
            owner: outcome.owner,
            color: spec?.color ?? null,
            name: spec?.name ?? 'burn',
            kinds: effectKinds(spec),
            target: cardTargetsFoe(spec) ? 1 - outcome.owner : outcome.owner,
            result: outcome.result,
            cause: outcome.cause,
            damage: outcome.damage,
            paradox: outcome.paradox,
        });
        byFrame.set(frameTick, list);
    }
    return byFrame;
}
export function stateOf(session, includeTerrain = false, viewTick) {
    const battle = session.battle;
    const state = viewTick === undefined ? battle.state : battle.stateAt(viewTick);
    const lastPlaced = battle.timeline[battle.timeline.length - 1];
    return {
        now: battle.now,
        timelineVersion: lastPlaced ? lastPlaced.seq : 0,
        viewingTick: viewTick === undefined ? battle.now : Math.max(0, Math.min(Math.floor(viewTick), battle.setup.durationTicks)),
        durationTicks: battle.setup.durationTicks,
        phase: battle.phase,
        over: battle.over,
        winner: battle.winner,
        reason: battle.reason,
        playerSide: session.playerSide,
        colors: [session.playerColor, session.botColor],
        names: [session.playerName, session.botName],
        fighters: state.fighters.map((f) => ({
            id: f.id,
            x: f.x,
            y: f.y,
            z: f.z,
            health: f.health,
            maxHealth: f.maxHealth,
            energy: f.energy,
            maxEnergy: f.maxEnergy,
            mass: f.mass,
            soul: f.soul,
            chromaticMass: f.chromaticMass,
            dead: f.dead,
            hiddenTicks: f.hiddenTicks,
            markTicks: f.markTicks,
            interruptedUntil: f.interruptedUntil,
            keyStat: f.keyStat,
            entropyResistance: f.entropyResistance,
            vulnerability: f.vulnerability,
            paradoxExposure: f.paradoxExposure,
            maxHealthCutPermille: f.maxHealthCutPermille,
            lockedUntil: f.lockedUntil,
            swordStacks: f.swordStacks,
            dashCount: f.dashCount,
        })),
        turrets: state.turrets.map((turret) => ({ owner: turret.owner, x: turret.x, z: turret.z, health: turret.health })),
        spires: state.spires.map((spire) => ({ owner: spire.owner, x: spire.x, z: spire.z, expires: spire.expires })),
        fields: state.fields.map(fieldView),
        constructs: state.constructs.map(constructView),
        timeline: battle.timeline.map((placed) => ({
            seq: placed.seq,
            owner: placed.owner,
            cardId: placed.cardId,
            tick: placed.tick,
            placedAt: placed.placedAt,
            leadTicks: placed.cardId === null ? 0 : (session.cards.get(placed.cardId)?.leadTicks ?? 0),
            name: placed.cardId === null ? 'burn' : (session.cards.get(placed.cardId)?.name ?? placed.cardId),
        })),
        hand: (battle.setup.fighters[session.playerSide]?.loadout ?? []).map((id) => {
            const spec = session.cards.get(id);
            const mine = state.fighters[session.playerSide];
            const level = battle.setup.fighters[session.playerSide]?.cardLevels?.[id] ?? 1;
            const used = spec?.consumable === true && battle.timeline.some((placed) => placed.cardId === id);
            const disabled = mine?.disabled.includes(id) ?? false;
            const sacrificed = mine?.sacrificed.includes(id) ?? false;
            const locked = spec?.lockedUntilLevel !== undefined && level < spec.lockedUntilLevel;
            const composition = session.compositions.get(id);
            const previewLevel = spec?.lockedUntilLevel !== undefined ? Math.max(level, spec.lockedUntilLevel) : level;
            const preview = composition !== undefined && previewLevel > level ? specOf(id, composition, previewLevel) : spec;
            return {
                id,
                name: spec?.name ?? id,
                rarity: spec?.rarity,
                color: spec?.color ?? null,
                kind: spec?.kind ?? 'active',
                consumable: spec?.consumable === true,
                energyCost: spec?.energyCost ?? 0,
                massCost: spec?.massCost ?? 0,
                soulCost: spec?.soulCost ?? 0,
                chromaticMassCost: spec?.chromaticMassCost ?? 0,
                ambientChromaCost: spec?.ambientChromaCost ?? 0,
                leadTicks: spec?.leadTicks ?? 0,
                cooldownTicks: spec?.cooldownTicks ?? 0,
                rangeUnits: preview?.rangeUnits ?? null,
                needsVisibility: preview?.needsVisibility ?? false,
                level,
                previewLevel,
                lockedUntilLevel: spec?.lockedUntilLevel ?? null,
                weakUntilLevel: spec?.weakUntilLevel ?? null,
                effects: (spec?.effects ?? []).map((effect) => effect.kind),
                effectKinds: (preview?.effects ?? []).map((effect) => effect.kind),
                effectDetails: preview?.effects ?? [],
                repeats: preview?.repeats ?? null,
                passive: spec?.passive != null,
                passiveSpec: preview?.passive ?? null,
                burn: preview?.burn ?? null,
                usable: !used && !disabled && !sacrificed && !locked,
                reason: disabled ? 'crippled' : sacrificed ? 'sacrificed' : used ? 'used' : locked ? 'locked' : null,
            };
        }),
        burns: battle.burns,
        hooks: state.hooks.map((hook) => ({ kind: hook.kind, owner: hook.owner, tick: hook.tick, label: hook.label })),
        inCheck: [battle.inCheck(0), battle.inCheck(1)],
        canPass: battle.phase === 'revision',
        ...(includeTerrain ? { terrain: terrainPayload(session) } : {}),
    };
}
/** The whole current timeline as frames, so playback needs no further engine calls. */
export function framesOf(session) {
    const battle = session.battle;
    const frames = [];
    const startTerrain = battle.stateAt(0).terrain;
    let previousTerrain = startTerrain;
    let previousTops = topsOf(startTerrain);
    const cardOf = (id) => session.cards.get(id);
    const resolved = resolvedFrames(battle.outcomes, battle.timeline, cardOf);
    for (let tick = 0; tick <= battle.setup.durationTicks; tick++) {
        const view = battle.stateAt(tick);
        const frame = {
            tick,
            fighters: view.fighters.map((f) => ({
                x: f.x,
                y: f.y,
                z: f.z,
                health: f.health,
                maxHealth: f.maxHealth,
                energy: f.energy,
                dead: f.dead,
                hiddenTicks: f.hiddenTicks,
                markTicks: f.markTicks,
            })),
            turrets: view.turrets.map((turret) => ({ owner: turret.owner, x: turret.x, z: turret.z, health: turret.health })),
            spires: view.spires.map((spire) => ({ owner: spire.owner, x: spire.x, z: spire.z, expires: spire.expires })),
            fields: view.fields.map(fieldView),
            constructs: view.constructs.map(constructView),
        };
        const inFlight = inFlightAt(tick, battle.timeline, cardOf);
        if (inFlight.length > 0)
            frame.inFlight = inFlight;
        const resolvedNow = resolved.get(tick);
        if (resolvedNow && resolvedNow.length > 0)
            frame.resolved = resolvedNow;
        if (view.terrain !== previousTerrain) {
            const tops = topsOf(view.terrain);
            frame.terrainDiff = topsDiff(previousTops, tops);
            previousTerrain = view.terrain;
            previousTops = tops;
        }
        frames.push(frame);
    }
    return frames;
}
/** Let the bot take its turn, then move time one tick. */
export function botTurn(session) {
    const battle = session.battle;
    if (battle.over)
        return;
    const botSide = (1 - session.playerSide);
    // While either fighter is in check, time does not move and the checked
    // fighter (or the human player) must answer; the bot must not get extra turns.
    if (battle.inCheck(0) || battle.inCheck(1))
        return;
    if (battle.phase === 'revision') {
        session.bots.act(battle, [botSide]);
        if (!battle.over && battle.phase === 'revision' && battle.turn === botSide && !battle.inCheck(botSide))
            battle.pass();
        return;
    }
    session.bots.act(battle, [botSide]);
    if (!battle.over)
        battle.advance();
}
/** Let the bot take over the player's side and play the current timeline to completion. */
export function handOverToBot(session) {
    const battle = session.battle;
    if (battle.over)
        return;
    battle.handOver(session.playerSide);
    for (let guard = 0; guard < 10000 && !battle.over; guard++) {
        session.bots.act(battle);
        if (!battle.over)
            battle.advance();
    }
    if (!battle.over)
        throw new Error('the bot could not finish the battle');
}
/** Rebuild the frames of a recorded battle for the replay viewer. */
export function replayFromRecord(input) {
    if (!input || typeof input !== 'object')
        return null;
    const outer = input;
    const record = outer.record;
    if (!record || typeof record !== 'object' || !record.setup || !record.cards)
        return null;
    const cards = new Map(Object.entries(record.cards));
    const timeline = record.timeline;
    const outcomes = record.outcomes;
    const sim = runTimeline({ cards, setup: record.setup }, timeline);
    const start = sim.states[0]?.terrain;
    let previousTerrain = start;
    let previousTops = start ? topsOf(start) : [];
    const cardOf = (id) => cards.get(id);
    const resolved = resolvedFrames(outcomes, timeline, cardOf);
    const frames = sim.states.map((state, tick) => {
        const frame = {
            tick,
            fighters: state.fighters.map((f) => ({
                x: f.x,
                y: f.y,
                z: f.z,
                health: f.health,
                maxHealth: f.maxHealth,
                energy: f.energy,
                dead: f.dead,
                hiddenTicks: f.hiddenTicks,
                markTicks: f.markTicks,
            })),
            turrets: state.turrets.map((turret) => ({ owner: turret.owner, x: turret.x, z: turret.z, health: turret.health })),
            spires: state.spires.map((spire) => ({ owner: spire.owner, x: spire.x, z: spire.z, expires: spire.expires })),
            fields: state.fields.map(fieldView),
            constructs: state.constructs.map(constructView),
        };
        const inFlight = inFlightAt(tick, timeline, cardOf);
        if (inFlight.length > 0)
            frame.inFlight = inFlight;
        const resolvedNow = resolved.get(tick);
        if (resolvedNow && resolvedNow.length > 0)
            frame.resolved = resolvedNow;
        if (state.terrain !== previousTerrain) {
            const tops = topsOf(state.terrain);
            frame.terrainDiff = topsDiff(previousTops, tops);
            previousTerrain = state.terrain;
            previousTops = tops;
        }
        return frame;
    });
    const tops = start ? topsOf(start) : [];
    return {
        summary: outer.summary ?? {},
        frames,
        outcomes: record.outcomes,
        timeline: record.timeline,
        terrain: start ? { width: start.width, depth: start.depth, height: start.height, tops } : null,
        cards: record.cards,
    };
}
