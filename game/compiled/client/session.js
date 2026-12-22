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
import { SOUL_START, UNIT, distance3D, effectiveRange, energyCostOf, eyeOf, isPlayableTick, levelOf, runTimeline, } from '../core/battle/sim.js';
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
/**
 * Cheap checks from `Battle.canPlace` that need no full timeline rebuild.
 * Returning a reason is safe: `canPlace` must reject that tick too.
 */
function quickProblem(session, cardId, tick) {
    const battle = session.battle;
    const side = session.playerSide;
    if (battle.over)
        return 'the battle is over';
    const spec = session.cards.get(cardId);
    if (!spec)
        return `unknown card: ${cardId}`;
    if (!Number.isInteger(tick) || tick < 0 || tick >= battle.setup.durationTicks)
        return 'tick is outside the timeline';
    if (!battle.setup.fighters[side]?.loadout.includes(cardId))
        return 'the fighter does not carry this card';
    if (spec.lockedUntilLevel !== undefined && levelOf(battle.ctx, side, cardId) < spec.lockedUntilLevel) {
        return `this card unlocks at level ${spec.lockedUntilLevel}`;
    }
    const state = battle.stateAt(tick);
    const fighter = state.fighters[side];
    const foe = state.fighters[1 - side];
    if (fighter.dead)
        return 'the fighter is down on that tick';
    if (fighter.disabled.includes(cardId))
        return 'this card has been crippled';
    if (fighter.sacrificed.includes(cardId))
        return 'this card was sacrificed';
    if (!isPlayableTick(fighter, tick))
        return `tick ${tick} is not playable for this fighter`;
    if (spec.consumable && battle.timeline.some((other) => other.owner === side && other.cardId === cardId)) {
        return 'this card has been used';
    }
    const freeCast = tick < fighter.freeCardsUntil;
    if (freeCast) {
        if (spec.kind === 'paradox-art' && fighter.paradoxSince < 0)
            return 'a paradox art can only be used inside a paradox';
        return null;
    }
    let energyHeld = 0;
    let massHeld = 0;
    for (const other of battle.timeline) {
        if (other.owner !== side || other.cardId === null)
            continue;
        if (other.cardId === cardId) {
            if (other.tick === tick)
                return 'this card is already placed on that tick';
            if (tick >= other.tick ? tick < other.tick + spec.cooldownTicks : other.tick < tick + spec.cooldownTicks) {
                return 'the card is already placed close to this tick';
            }
        }
        if (other.tick === tick) {
            const earlier = session.cards.get(other.cardId);
            if (earlier?.kind === 'paradox-art' && fighter.freeParadoxArt)
                continue;
            energyHeld += earlier?.energyCost ?? 0;
            massHeld += earlier?.massCost ?? 0;
        }
    }
    const tickEnergyCost = energyCostOf(battle.ctx, fighter, spec, tick);
    const short = fighter.energy < tickEnergyCost + energyHeld || fighter.mass < spec.massCost + massHeld;
    if (spec.kind === 'paradox-art') {
        if (fighter.paradoxSince < 0)
            return 'a paradox art can only be used inside a paradox';
        if (!fighter.freeParadoxArt && short)
            return 'not enough resources';
    }
    else if (short) {
        return 'not enough resources';
    }
    const reach = effectiveRange(fighter, spec, tick);
    if (reach !== null && !foe.dead && distance3D(fighter, foe) > reach * UNIT + Math.max(0, fighter.y - foe.y)) {
        return 'the target will be out of range on that tick';
    }
    if (spec.needsVisibility && !foe.dead) {
        if (foe.hiddenTicks > 0 && !spec.effects.some((effect) => effect.kind === 'mark' || (effect.kind === 'add-marker' && effect.reveal === true))) {
            return 'the target will be hidden on that tick';
        }
        if (!state.terrain.lineOfSight(eyeOf(fighter), eyeOf(foe)))
            return 'solid terrain will block line of sight';
    }
    return null;
}
/** Whether the card may be placed on this tick, without rebuilding the timeline when a cheap rule rejects it. */
function placementProblem(session, cardId, tick) {
    const quick = quickProblem(session, cardId, tick);
    if (quick !== null)
        return quick;
    return session.battle.canPlace(session.playerSide, cardId, tick);
}
/** Ticks in a useful order: from now forward, then earlier ticks; once time has stopped, latest first. */
function ticksToTry(session) {
    const battle = session.battle;
    const duration = battle.setup.durationTicks;
    const ticks = [];
    if (battle.now >= duration) {
        for (let tick = duration - 1; tick >= 0; tick--)
            ticks.push(tick);
        return ticks;
    }
    for (let tick = battle.now; tick < duration; tick++)
        ticks.push(tick);
    for (let tick = battle.now - 1; tick >= 0; tick--)
        ticks.push(tick);
    return ticks;
}
/** Whether a card has any playable tick now, or may be placed on one specified tick. */
export function availability(session, cardId, tick) {
    const hand = (session.battle.setup.fighters[session.playerSide]?.loadout ?? []).includes(cardId);
    if (!hand)
        return { playable: false, reason: 'the fighter does not carry this card', tick: null };
    const spec = session.cards.get(cardId);
    const side = session.playerSide;
    const used = spec?.consumable === true && session.battle.timeline.some((placed) => placed.cardId === cardId);
    const mine = session.battle.state.fighters[side];
    const disabled = mine?.disabled.includes(cardId) ?? false;
    const sacrificed = mine?.sacrificed.includes(cardId) ?? false;
    const level = session.battle.setup.fighters[side]?.cardLevels?.[cardId] ?? 1;
    const locked = spec?.lockedUntilLevel !== undefined && level < spec.lockedUntilLevel;
    if (disabled)
        return { playable: false, reason: 'crippled', tick: null };
    if (sacrificed)
        return { playable: false, reason: 'sacrificed', tick: null };
    if (used)
        return { playable: false, reason: 'used', tick: null };
    if (locked)
        return { playable: false, reason: 'locked', tick: null };
    if (tick !== undefined && tick !== null) {
        const problem = placementProblem(session, cardId, tick);
        return { playable: problem === null, reason: problem, tick: problem === null ? tick : null };
    }
    let leadReason = null;
    let otherReason = null;
    for (const candidate of ticksToTry(session)) {
        const problem = placementProblem(session, cardId, candidate);
        if (problem === null)
            return { playable: true, reason: null, tick: candidate };
        if (problem.includes('ticks of lead'))
            leadReason ??= problem;
        else if (problem.includes('lead interval'))
            leadReason ??= problem;
        else
            otherReason ??= problem;
    }
    return { playable: false, reason: otherReason ?? leadReason ?? 'no playable tick', tick: null };
}
export function handAvailability(session, tick) {
    const cards = {};
    for (const id of session.battle.setup.fighters[session.playerSide]?.loadout ?? []) {
        cards[id] = availability(session, id, tick);
    }
    return cards;
}
/** In revision, a player with nothing playable passes automatically instead of waiting on a removed Pass button. */
export function settleRevision(session) {
    const battle = session.battle;
    const botSide = (1 - session.playerSide);
    for (let guard = 0; guard < 16; guard++) {
        if (battle.over || battle.phase !== 'revision')
            return;
        if (battle.inCheck(session.playerSide))
            return;
        if (battle.turn === botSide) {
            botTurn(session);
            continue;
        }
        const loadout = battle.setup.fighters[session.playerSide]?.loadout ?? [];
        const anyPlayable = loadout.some((id) => availability(session, id).playable);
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
