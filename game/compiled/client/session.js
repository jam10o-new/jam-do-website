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
import { fighterCarry, runTimeline, } from '../core/battle/sim.js';
import { specOf } from '../core/card/to-spec.js';
import { EXAMPLES, SIGNATURE_ACTIONS } from '../content/examples.js';
import { CHARACTERS } from '../content/characters.js';
import { archetypeFighter, namedFighters, standardBody } from '../core/balance/fighters.js';
import { addEntryCard, prepareLoadout } from '../core/balance/direct.js';
import { ENVIRONMENTS, entryPlanOf, environmentFor, environmentOf } from '../core/battle/entry.js';
import { ARCHETYPE_OF_COLOR } from '../core/wheel.js';
import { duelSetup } from '../core/duel.js';
import { buildTutorialBattle, tutorialDefFor } from '../core/tutorials.js';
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
/**
 * Start a battle between any two fighters: colour archetypes or named
 * characters. A spectated battle has no human player: both fighters' checks
 * are answered automatically, so two computer players can fight it to the end.
 */
export function startBattleBetween(player, bot, seed, spectate = false) {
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
        // The fighter's entry card comes first in its loadout: it reshapes the
        // arena before the battle starts and is paid for from Soul at entry.
        if (balance.character.colorless !== true)
            addEntryCard(side, balance.character.primary, EXAMPLES, cards, loadout, cardLevels, 1);
        const body = balance.character.body ?? standardBody();
        return {
            characterId: balance.character.id,
            level: 1,
            loadout,
            cardLevels,
            maxHealth: body.health ?? 300,
            maxEnergy: body.energy ?? 100,
            body,
        };
    };
    const setup = {
        durationTicks: 300,
        fighters: [fighter(player, 0, playerLoadout), fighter(bot, 1, botLoadout)],
        // A piece of the Tower that fell away, fixed by the seed so a battle can be replayed.
        environment: environmentFor(undefined, seed).id,
        // The tile is generated from the seed, so the same seed gives the same arena.
        arenaSeed: Math.abs(Math.floor(seed)),
    };
    // The human chooses between multiple ways out of check; only a forced
    // single answer is played for them. The bot still answers its own checks.
    const battle = new Battle(setup, cards, { autoAnswerCheck: spectate ? ['auto', 'auto'] : ['unique', 'auto'] });
    const bots = new BattleBots(cards, {
        styles: ['balanced', 'balanced'],
        archetypes: [ARCHETYPE_OF_COLOR[playerColor], ARCHETYPE_OF_COLOR[botColor]],
        rng,
    });
    const nameOf = (balance) => balance.population === 'named' || balance.population === 'random'
        ? balance.character.name
        : COLOR_LABEL[balance.character.primary];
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
        colors: [playerColor, botColor],
        names: [nameOf(player), nameOf(bot)],
    };
}
/**
 * Start a tutorial puzzle: the named character is in check against a fixed
 * timeline cut from a seeded bot battle. The opponent bot does not act; the
 * player must find the signature placement that gets out of check and mates.
 */
export function startTutorialSession(characterId) {
    const def = tutorialDefFor(characterId);
    if (!def)
        return null;
    const built = buildTutorialBattle(def);
    const player = built.player;
    const opponent = built.opponent;
    const signatures = (SIGNATURE_ACTIONS[player.character.id] ?? []).map((action) => action.name);
    const rng = new Rng(def.seed);
    const bots = new BattleBots(built.cards, { styles: def.styles, rng });
    return {
        battle: built.battle,
        bots,
        cards: built.cards,
        compositions: built.compositions,
        playerSide: 0,
        playerColor: player.character.primary,
        botColor: opponent.character.primary,
        playerName: player.character.name,
        botName: opponent.character.name,
        colors: [player.character.primary, opponent.character.primary],
        names: [player.character.name, opponent.character.name],
        frozenOpponent: true,
        tutorial: {
            characterId: player.character.id,
            characterName: player.character.name,
            opponentName: opponent.character.name,
            signatures,
            lesson: def.lesson,
        },
    };
}
/**
 * Wrap a match duel in the same browser Session the standalone battle uses.
 * The human may be the attacker (side 0) or defender (side 1). The opponent
 * is played by the balanced temporal bot.
 */
export function startDuelSession(attacker, defender, content, humanId, seed, carry) {
    const { setup, cards, compositions } = duelSetup(attacker, defender, content, {
        environment: environmentFor(undefined, seed).id,
        arenaSeed: Math.abs(Math.floor(seed)),
        ...(carry === undefined ? {} : { carry }),
    });
    const playerSide = attacker.id === humanId ? 0 : 1;
    const battle = new Battle(setup, cards, {
        autoAnswerCheck: (playerSide === 0 ? ['unique', 'auto'] : ['auto', 'unique']),
    });
    const rng = new Rng(seed);
    const colors = [
        content.character(attacker.characterId).primary,
        content.character(defender.characterId).primary,
    ];
    const names = [attacker.name, defender.name];
    // Match duels use the same balanced temporal bot as temporalDuel.
    const bots = new BattleBots(cards, { styles: ['balanced', 'balanced'], rng });
    return {
        battle,
        bots,
        cards,
        compositions,
        playerSide,
        playerColor: colors[playerSide],
        botColor: colors[(1 - playerSide)],
        playerName: names[playerSide],
        botName: names[(1 - playerSide)],
        colors,
        names,
    };
}
/** Turn a finished match duel Session into the outcome the match applies. */
export function duelOutcomeFromSession(attacker, defender, session) {
    const battle = session.battle;
    const winnerSide = battle.winner ?? 1;
    const winner = winnerSide === 0 ? attacker : defender;
    const loser = winnerSide === 0 ? defender : attacker;
    const reason = battle.reason === 'checkmate' ? 'checkmate' : battle.reason === 'stalemate' && battle.winner !== null ? 'stalemate' : 'draw';
    const resolved = new Set(battle.outcomes.filter((o) => o.result === 'resolved').map((o) => o.seq));
    const played = [];
    for (const placed of battle.timeline) {
        if (placed.cardId === null || !resolved.has(placed.seq) || placed.cardId.startsWith('u'))
            continue;
        const playerId = (placed.owner === 0 ? attacker : defender).id;
        if (placed.cardId.startsWith('s:'))
            played.push({ playerId, unitId: null, signatureId: placed.cardId.slice(2) });
        else {
            const unitId = Number(placed.cardId.slice(1));
            if (Number.isInteger(unitId))
                played.push({ playerId, unitId, signatureId: null });
        }
    }
    const record = {
        setup: battle.setup,
        cards: Object.fromEntries(session.cards),
        timeline: battle.timeline,
        outcomes: [...battle.outcomes],
        hooks: [...battle.state.hooks],
        ticks: battle.now,
        winner: battle.winner,
        reason: battle.reason,
    };
    return {
        winnerId: winner.id,
        loserId: loser.id,
        attackerPower: battle.fighter(0).health,
        defenderPower: battle.fighter(1).health,
        reason,
        played,
        carry: {
            attacker: fighterCarry(battle.fighter(0)),
            defender: fighterCarry(battle.fighter(1)),
        },
        battle: record,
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
        ...(construct.clone
            ? {
                clone: {
                    cards: [...construct.clone.cards],
                    mimicChancePermille: construct.clone.mimicChancePermille,
                    persistenceWindowTicks: construct.clone.persistenceWindowTicks,
                    mimicBoostUntil: construct.clone.mimicBoostUntil ?? 0,
                    spawnTick: construct.clone.spawnTick,
                    ...(construct.clone.sourceCard === undefined ? {} : { sourceCard: construct.clone.sourceCard }),
                },
            }
            : {}),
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
        return { playable: false, reason: 'tick must be an integer', tick: null, provisional: false };
    const quick = battle.quickCanPlace(side, cardId, t);
    if (quick !== null)
        return { playable: false, reason: quick, tick: null, provisional: false };
    const problem = battle.canPlace(side, cardId, t);
    return { playable: problem === null, reason: problem, tick: problem === null ? t : null, provisional: false };
}
/**
 * The nearest tick either side of `from` at which a card in the player's hand
 * can be placed, judged exactly as a placement would be. A cheap refusal
 * skips most ticks; only a tick that passes it is tried in full. The search
 * reaches the whole timeline unless a `span` is given; a side with no such
 * tick is null.
 */
export function nearbyPlayable(session, cardId, from, span) {
    const battle = session.battle;
    const side = session.playerSide;
    const start = normalTick(from) ?? battle.now;
    const reach = span === undefined ? battle.setup.durationTicks : Math.max(0, Math.floor(span));
    const low = Math.max(0, start - reach);
    const high = Math.min(battle.setup.durationTicks, start + reach);
    const playableAt = (tick) => {
        if (battle.quickCanPlace(side, cardId, tick) !== null)
            return false;
        return availability(session, cardId, tick).playable;
    };
    let before = null;
    let after = null;
    for (let tick = start - 1; tick >= low && before === null; tick -= 1)
        if (playableAt(tick))
            before = tick;
    for (let tick = start + 1; tick <= high && after === null; tick += 1)
        if (playableAt(tick))
            after = tick;
    return { before, after, searched: [low, high] };
}
function cardIds(session) {
    return session.battle.setup.fighters[session.playerSide]?.loadout ?? [];
}
/**
 * Cheap, cached per-card statuses at one timeline step. These are provisional
 * prechecks only; anything shown to the player as playable must use
 * handAvailability() so the displayed status matches the exact placement rule.
 */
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
/** Cached per-step resources and exact card statuses for one timeline step. */
export function stepOf(session, tick) {
    const battle = session.battle;
    const t = Math.max(0, Math.min(Math.floor(tick), battle.setup.durationTicks));
    return {
        tick: t,
        resources: battle.resourceAt(t),
        cards: handAvailability(session, t),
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
/**
 * Cards placed on the timeline but not resolved yet on this tick. Each flight
 * also carries the two fixed points its path connects: where its caster stood
 * on the casting step, and where its target will be on the application step.
 */
function inFlightAt(tick, timeline, cardOf, fighterAt) {
    const list = [];
    for (const placed of timeline) {
        if (placed.cardId === null)
            continue;
        if (tick < placed.placedAt || tick > placed.tick)
            continue;
        const spec = cardOf(placed.cardId);
        const span = placed.tick - placed.placedAt;
        const target = (cardTargetsFoe(spec) ? 1 - placed.owner : placed.owner);
        const origin = fighterAt(placed.placedAt, placed.owner);
        const destination = fighterAt(placed.tick, target);
        list.push({
            seq: placed.seq,
            owner: placed.owner,
            name: spec?.name ?? placed.cardId,
            color: spec?.color ?? null,
            kinds: effectKinds(spec),
            target,
            fromTick: placed.placedAt,
            dueTick: placed.tick,
            progress: span <= 0 ? 1000 : Math.min(1000, Math.floor(((tick - placed.placedAt) * 1000) / span)),
            ...(origin ? { origin } : {}),
            ...(destination ? { destination } : {}),
        });
    }
    return list;
}
/** Snapshot lookup for the positions a flight's cast and application steps refer to. */
function fighterPointAt(stateAt) {
    return (tick, side) => {
        const fighter = stateAt(tick).fighters[side];
        return fighter ? { x: fighter.x, y: fighter.y, z: fighter.z } : undefined;
    };
}
/** Outcomes grouped by the frame that shows them (resolution due at tick t is visible on frame t + 1). */
function resolvedFrames(outcomes, timeline, cardOf, fighterAt) {
    const bySeq = new Map(timeline.map((placed) => [placed.seq, placed]));
    const byFrame = new Map();
    for (const outcome of outcomes) {
        const placed = bySeq.get(outcome.seq);
        const spec = placed && placed.cardId !== null ? cardOf(placed.cardId) : undefined;
        const frameTick = outcome.tick + 1;
        const target = (cardTargetsFoe(spec) ? 1 - outcome.owner : outcome.owner);
        const origin = placed ? fighterAt(placed.placedAt, placed.owner) : undefined;
        const destination = placed ? fighterAt(placed.tick, target) : undefined;
        const list = byFrame.get(frameTick) ?? [];
        list.push({
            seq: outcome.seq,
            owner: outcome.owner,
            color: spec?.color ?? null,
            name: spec?.name ?? 'burn',
            kinds: effectKinds(spec),
            target,
            result: outcome.result,
            cause: outcome.cause,
            damage: outcome.damage,
            paradox: outcome.paradox,
            rangeUnits: spec?.rangeUnits ?? null,
            ...(origin ? { origin } : {}),
            ...(destination ? { destination } : {}),
        });
        byFrame.set(frameTick, list);
    }
    return byFrame;
}
/**
 * A composed card in the same presentation payload the battle hand uses, so
 * auction previews can call describeCard(card) with no divergence.
 */
export function cardHandView(id, card, level = 1) {
    const spec = specOf(id, card, level);
    const lostScopes = card.costs.flatMap((cost) => (cost.kind === 'lost' ? [cost.scope] : []));
    const previewLevel = spec.lockedUntilLevel !== undefined ? Math.max(level, spec.lockedUntilLevel) : level;
    const preview = previewLevel > level ? specOf(id, card, previewLevel) : spec;
    return {
        id,
        name: spec.name,
        rarity: spec.rarity,
        color: spec.color,
        kind: spec.kind,
        consumable: spec.consumable,
        matchConsumable: lostScopes.some((scope) => scope === 'match' || scope === 'beyond'),
        energyCost: spec.energyCost,
        massCost: spec.massCost,
        soulCost: spec.soulCost ?? 0,
        chromaticMassCost: spec.chromaticMassCost ?? 0,
        ambientChromaCost: spec.ambientChromaCost ?? 0,
        leadTicks: spec.leadTicks,
        cooldownTicks: spec.cooldownTicks,
        rangeUnits: preview.rangeUnits,
        needsVisibility: preview.needsVisibility,
        level,
        previewLevel,
        lockedUntilLevel: spec.lockedUntilLevel ?? null,
        weakUntilLevel: spec.weakUntilLevel ?? null,
        effects: spec.effects.map((effect) => effect.kind),
        effectKinds: preview.effects.map((effect) => effect.kind),
        effectDetails: preview.effects,
        repeats: preview.repeats,
        passive: spec.passive != null,
        passiveSpec: preview.passive,
        burn: preview.burn,
        usable: true,
        reason: null,
    };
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
        colors: session.colors ?? [session.playerColor, session.botColor],
        names: session.names ?? [session.playerName, session.botName],
        // The piece of the Tower this duel is fought on, for the board's dressing and the battle header.
        environment: environmentOf(battle.setup.environment, battle.setup.arenaSeed ?? 1),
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
            // True for a card that resolved as its fighter entered, before anything was placed.
            atEntry: placed.atEntry === true,
            leadTicks: placed.cardId === null ? 0 : (session.cards.get(placed.cardId)?.leadTicks ?? 0),
            name: placed.cardId === null ? 'burn' : (session.cards.get(placed.cardId)?.name ?? placed.cardId),
        })),
        // Every card on the timeline, for either fighter, with how it stands toward
        // the fighter it acts on when it is due. This is what makes the other
        // fighter's plays readable before they land.
        placed: battle.timeline.flatMap((placed) => {
            if (placed.cardId === null)
                return [];
            const spec = session.cards.get(placed.cardId);
            const target = cardTargetsFoe(spec) ? (1 - placed.owner) : placed.owner;
            const due = Math.min(placed.tick, battle.setup.durationTicks - 1);
            const prospect = battle.prospectOf(placed.owner, target, placed.cardId, due);
            return [
                {
                    seq: placed.seq,
                    owner: placed.owner,
                    target,
                    cardId: placed.cardId,
                    tick: placed.tick,
                    placedAt: placed.placedAt,
                    name: spec?.name ?? placed.cardId,
                    color: spec?.color ?? null,
                    kinds: effectKinds(spec),
                    rangeUnits: spec?.rangeUnits ?? null,
                    needsVisibility: spec?.needsVisibility ?? false,
                    withinReach: prospect.withinReach,
                    sight: prospect.sight,
                },
            ];
        }),
        hand: (battle.setup.fighters[session.playerSide]?.loadout ?? []).map((id) => {
            const spec = session.cards.get(id);
            const mine = state.fighters[session.playerSide];
            const level = battle.setup.fighters[session.playerSide]?.cardLevels?.[id] ?? 1;
            const used = spec?.consumable === true && battle.timeline.some((placed) => placed.cardId === id);
            const disabled = mine?.disabled.includes(id) ?? false;
            const sacrificed = mine?.sacrificed.includes(id) ?? false;
            const locked = spec?.lockedUntilLevel !== undefined && level < spec.lockedUntilLevel;
            const composition = session.compositions.get(id);
            const lostScopes = (composition?.costs ?? []).flatMap((cost) => cost.kind === 'lost' ? [cost.scope] : []);
            const previewLevel = spec?.lockedUntilLevel !== undefined ? Math.max(level, spec.lockedUntilLevel) : level;
            const preview = composition !== undefined && previewLevel > level ? specOf(id, composition, previewLevel) : spec;
            return {
                id,
                name: spec?.name ?? id,
                rarity: spec?.rarity,
                color: spec?.color ?? null,
                kind: spec?.kind ?? 'active',
                consumable: spec?.consumable === true,
                matchConsumable: lostScopes.some((scope) => scope === 'match' || scope === 'beyond'),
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
                // An entry card has already reshaped the arena: it is never placed.
                entry: spec?.entry ? (entryPlanOf(spec.entry.plan) ?? { id: spec.entry.plan, name: spec.name, color: spec.color, description: '' }) : null,
                burn: preview?.burn ?? null,
                usable: spec?.kind !== 'entry' && !used && !disabled && !sacrificed && !locked,
                reason: spec?.kind === 'entry' ? 'entry' : disabled ? 'crippled' : sacrificed ? 'sacrificed' : used ? 'used' : locked ? 'locked' : null,
            };
        }),
        burns: battle.burns,
        hooks: state.hooks.map((hook) => ({ kind: hook.kind, owner: hook.owner, tick: hook.tick, label: hook.label })),
        inCheck: [battle.inCheck(0), battle.inCheck(1)],
        canPass: battle.phase === 'revision',
        ...(session.tutorial === undefined ? {} : { tutorial: session.tutorial }),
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
    const fighterAt = fighterPointAt((tick) => battle.stateAt(tick));
    const resolved = resolvedFrames(battle.outcomes, battle.timeline, cardOf, fighterAt);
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
        const inFlight = inFlightAt(tick, battle.timeline, cardOf, fighterAt);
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
    if (session.frozenOpponent) {
        if (battle.phase === 'revision') {
            if (battle.turn === botSide && !battle.inCheck(botSide))
                battle.pass();
            return;
        }
        battle.advance();
        return;
    }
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
/**
 * One tick of a spectated battle, fought by two computer players: both act,
 * then time moves on. In the endgame, where fighters take turns placing what
 * they have left, each passes when it has played what it wants to.
 */
export function spectateTurn(session) {
    const battle = session.battle;
    if (battle.over)
        return;
    // The engine answers both fighters' checks in a spectated battle, so there
    // is nothing for a computer player to do while a check is being answered.
    if (battle.inCheck(0) || battle.inCheck(1))
        return;
    session.bots.act(battle);
    if (battle.over)
        return;
    if (battle.phase === 'revision') {
        for (const side of [0, 1]) {
            if (battle.turn === side && !battle.inCheck(side))
                battle.pass();
        }
        return;
    }
    battle.advance();
}
/**
 * Play a spectated battle all the way to its end at once, both computer
 * players taking every turn, and return its final state. The frames of the
 * whole battle can then be fetched once and replayed smoothly.
 */
export function spectateFinish(session) {
    const battle = session.battle;
    let still = 0;
    for (let guard = 0; guard < 6000 && !battle.over; guard++) {
        const before = battle.now;
        spectateTurn(session);
        if (battle.over)
            break;
        if (battle.now === before) {
            still += 1;
            // A check the engine has not answered yet: pass it on for the side in check.
            if (battle.inCheck(0) || battle.inCheck(1)) {
                if (battle.pass() === null)
                    still = 0;
            }
            if (still > 60)
                break;
        }
        else
            still = 0;
    }
}
const LIVE_OPTION_CACHE = new WeakMap();
/**
 * Every card in the player's hand that can be played, with a tick it can be
 * played on: the exhaustive set of quick-play options.
 *
 * While time is moving, ticks up to and including the present are examined
 * for each card. A placement on a past tick is exempt from lead time, and an
 * option that is valid stays valid as the clock runs on with the same
 * timeline, so these options are stable and can be played at any moment
 * without pausing. A timeline change rechecks every option, and for any card
 * that lost its option finds another playable tick if one exists. A card that
 * can be played on the present tick is offered at once, even before any time
 * has passed.
 *
 * While time is stopped (a check left open for the player, or the revision
 * phase) every tick that could resolve it is examined: in check, every tick
 * before the fighter would fall. This is the exhaustive set of ways out: one
 * saving option for every card that has a saving placement. The stopped scan
 * can be run in short budgeted steps so a long check scan never freezes play:
 * options found so far are exact and already playable, and the next step
 * continues where the last one stopped.
 */
function updateLivePlayableOptions(session, budgetMs) {
    const battle = session.battle;
    const side = session.playerSide;
    const duration = battle.setup.durationTicks;
    let cache = LIVE_OPTION_CACHE.get(session);
    if (cache === undefined) {
        cache = { key: '', mode: 'live', options: new Map(), checkedPastHigh: -1, scan: null };
        LIVE_OPTION_CACHE.set(session, cache);
    }
    if (battle.over) {
        cache.options.clear();
        cache.key = '';
        cache.scan = null;
        return true;
    }
    const now = battle.now;
    const inCheck = battle.inCheck(side);
    const stopped = inCheck || battle.phase !== 'live';
    const lastTimeline = battle.timeline[battle.timeline.length - 1];
    const key = `${battle.phase}|${inCheck ? 1 : 0}|${battle.timeline.length}|${lastTimeline?.seq ?? 0}`;
    const loadout = battle.setup.fighters[side]?.loadout ?? [];
    const cardIds = loadout.filter((id) => {
        const spec = session.cards.get(id);
        return spec !== undefined && spec.kind !== 'entry';
    });
    const playableAt = (cardId, tick) => {
        if (tick < 0 || tick >= duration)
            return false;
        if (battle.quickCanPlace(side, cardId, tick) !== null)
            return false;
        return battle.canPlace(side, cardId, tick) === null;
    };
    if (key !== cache.key) {
        const previous = cache.options;
        const next = new Map();
        if (stopped) {
            // Keep any previous option that still works before starting the scan.
            const limit = inCheck ? Math.min(duration - 1, battle.deathTick(side) - 1) : duration - 1;
            for (const cardId of cardIds) {
                const prior = previous.get(cardId);
                if (prior !== undefined && prior <= limit && playableAt(cardId, prior))
                    next.set(cardId, prior);
            }
            cache.mode = 'stopped';
            cache.options = next;
            cache.scan = { tick: 0, cardIndex: 0, limit };
            cache.checkedPastHigh = now - 1;
            cache.key = key;
        }
        else {
            // Time is moving: keep an option whose tick is still valid, and
            // otherwise find the latest playable tick up to the present.
            const present = Math.min(duration - 1, now);
            for (const cardId of cardIds) {
                const prior = previous.get(cardId);
                if (prior !== undefined && prior <= present && playableAt(cardId, prior)) {
                    next.set(cardId, prior);
                    continue;
                }
                for (let tick = present; tick >= 0; tick--) {
                    if (playableAt(cardId, tick)) {
                        next.set(cardId, tick);
                        break;
                    }
                }
            }
            cache.mode = 'live';
            cache.options = next;
            cache.scan = null;
            cache.checkedPastHigh = present - 1;
            cache.key = key;
            return true;
        }
    }
    else if (cache.mode === 'live') {
        // Timeline and phase unchanged; only ticks that have just been passed (and
        // the present tick, which changes from one call to the next) are new.
        const from = Math.max(0, cache.checkedPastHigh + 1);
        const to = Math.min(duration - 1, now);
        if (to >= from) {
            for (const cardId of cardIds) {
                if (cache.options.has(cardId))
                    continue;
                for (let tick = from; tick <= to; tick++) {
                    if (playableAt(cardId, tick)) {
                        cache.options.set(cardId, tick);
                        break;
                    }
                }
            }
            cache.checkedPastHigh = to - 1;
        }
        return true;
    }
    // Stopped mode: advance the exhaustive per-card tick scan within the budget.
    const scan = cache.scan;
    if (!scan)
        return true;
    const deadline = budgetMs === Infinity ? Infinity : performance.now() + budgetMs;
    // Tick-major scan: every card is tried at each tick in turn, so the
    // earliest saving placement of every card surfaces as soon as the scan
    // reaches its tick, without waiting for another card's long tail.
    while (scan.tick <= scan.limit) {
        const tick = scan.tick;
        while (scan.cardIndex < cardIds.length) {
            const cardId = cardIds[scan.cardIndex];
            scan.cardIndex += 1;
            if (cache.options.has(cardId))
                continue;
            if (playableAt(cardId, tick))
                cache.options.set(cardId, tick);
            if (performance.now() >= deadline)
                return false;
        }
        scan.tick += 1;
        scan.cardIndex = 0;
    }
    cache.scan = null;
    return true;
}
function liveOptionList(session) {
    const battle = session.battle;
    const side = session.playerSide;
    const cache = LIVE_OPTION_CACHE.get(session);
    if (cache === undefined)
        return [];
    const result = [];
    if (battle.over)
        return result;
    const loadout = battle.setup.fighters[side]?.loadout ?? [];
    for (const cardId of loadout) {
        const spec = session.cards.get(cardId);
        if (spec === undefined || spec.kind === 'entry')
            continue;
        const tick = cache.options.get(cardId);
        if (tick !== undefined)
            result.push({ cardId, tick });
    }
    return result;
}
/**
 * Every playable quick-play option, computed exhaustively in one call. Used by
 * tests and callers that do not need to spread a long check scan over time.
 */
export function livePlayableOptions(session) {
    updateLivePlayableOptions(session, Infinity);
    return liveOptionList(session);
}
/**
 * One budgeted step of quick-play option enumeration. In live play and short
 * scans `complete` is true on the first call; a long check scan returns exact
 * options found so far with `complete: false`, and the next call continues.
 */
export function livePlayableOptionsStep(session, budgetMs = 12) {
    const complete = updateLivePlayableOptions(session, budgetMs);
    return { options: liveOptionList(session), complete };
}
/** Cards the player holds whose costs consume them for the rest of the match. */
export function defaultHandoverLocks(session) {
    const loadout = session.battle.setup.fighters[session.playerSide]?.loadout ?? [];
    const locked = [];
    for (const id of loadout) {
        const card = session.compositions.get(id);
        if (card === undefined)
            continue;
        const consumedForMatch = card.costs.some((cost) => cost.kind === 'lost' && (cost.scope === 'match' || cost.scope === 'beyond'));
        if (consumedForMatch)
            locked.push(id);
    }
    return locked;
}
/**
 * Let the bot take over the player's side and play the current timeline to
 * completion. Cards in `locked` are reserved for the player and never played
 * by the bot (including automatic check/paradox answers). When `locked` is
 * omitted, match-consumable cards are reserved by default.
 */
export function handOverToBot(session, locked) {
    const battle = session.battle;
    if (battle.over)
        return;
    const playerLoadout = battle.setup.fighters[session.playerSide]?.loadout ?? [];
    const requested = locked === undefined ? defaultHandoverLocks(session) : locked;
    const reserved = [...new Set(requested.map(String))].filter((id) => playerLoadout.includes(id));
    battle.handOver(session.playerSide, reserved);
    for (let guard = 0; guard < 10000 && !battle.over; guard++) {
        if (session.frozenOpponent) {
            if (battle.phase === 'revision')
                battle.pass();
            else
                battle.advance();
        }
        else {
            session.bots.act(battle, undefined, reserved);
            if (!battle.over)
                battle.advance();
        }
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
    const lastState = Math.max(0, sim.states.length - 1);
    const fighterAt = fighterPointAt((tick) => sim.states[Math.max(0, Math.min(Math.floor(tick), lastState))]);
    const resolved = resolvedFrames(outcomes, timeline, cardOf, fighterAt);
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
        const inFlight = inFlightAt(tick, timeline, cardOf, fighterAt);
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
