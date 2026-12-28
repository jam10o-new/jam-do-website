import { unitStrength } from './match.js';
import { ARCHETYPE_OF_COLOR, wheelModifier } from './wheel.js';
import { Battle } from './battle/engine.js';
import { BattleBots } from './battle/bots.js';
import { specOf } from './card/to-spec.js';
import { fighterCarry } from './battle/sim.js';
import { ENVIRONMENTS } from './battle/entry.js';
import { pickStyle } from './balance/direct.js';
/** Ticks in a duel fought with the temporal battle. */
const DUEL_TICKS = 300;
/** Most steps the computer players take in one duel. */
const DUEL_STEPS = 3000;
/**
 * A duel fought with the temporal battle.
 *
 * Every card the player holds on the bench is in the duel, at the card's own
 * level. Signature actions are ordinary starting bench cards now, so they are
 * present only while the player still holds them. An entry card on the bench
 * reshapes the arena before the first tick; the player keeps it until it leaves
 * the bench. Computer players place every card they can.
 *
 * Which cards were played is reported. The match then applies what they cost
 * and do once the duel is over.
 *
 * The counter wheel is not applied. The battle has no model of it yet.
 */
export function duelSetup(attacker, defender, content, options = {}) {
    const cards = new Map();
    const compositions = new Map();
    const cardLevels = {};
    const fighter = (player, role) => {
        const loadout = [];
        for (const unit of player.bench) {
            const id = `c${unit.id}`;
            cardLevels[id] = unit.level;
            cards.set(id, specOf(id, unit.card, unit.level));
            compositions.set(id, unit.card);
            loadout.push(id);
        }
        const body = content.character(player.characterId).body;
        const carried = options.carry?.[role];
        return {
            characterId: player.characterId,
            level: 1,
            loadout,
            cardLevels,
            maxHealth: (body?.health ?? 300) + player.maxHealthBonus,
            maxEnergy: (body?.energy ?? 100) + player.maxEnergyBonus,
            ...(body === undefined ? {} : { body }),
            ...(carried === undefined ? {} : { carry: carried }),
        };
    };
    return {
        setup: {
            durationTicks: DUEL_TICKS,
            fighters: [fighter(attacker, 'attacker'), fighter(defender, 'defender')],
            // The piece of the Tower the duel is fought on. A bench entry card reshapes it.
            environment: options.environment ?? ENVIRONMENTS[0]?.id ?? 'floor-slab',
            arenaSeed: options.arenaSeed ?? 1,
            ...(options.terrain === undefined ? {} : { terrain: options.terrain }),
        },
        cards,
        compositions,
    };
}
export function temporalDuel(attacker, defender, content, rng, carry, locks, 
/** A caller with its own ground for the duel, in place of a generated tile. */
arena) {
    return fightDuel(attacker, defender, content, rng, ['balanced', 'balanced'], undefined, carry, locks, arena);
}
/** A duel in which each fighter plays the archetype of its primary colour. */
export const archetypeTemporalDuel = (attacker, defender, content, rng, carry) => {
    const attackerCharacter = content.character(attacker.characterId);
    const defenderCharacter = content.character(defender.characterId);
    const archetypes = attackerCharacter.colorless === true || defenderCharacter.colorless === true
        ? undefined
        : [ARCHETYPE_OF_COLOR[attackerCharacter.primary], ARCHETYPE_OF_COLOR[defenderCharacter.primary]];
    return fightDuel(attacker, defender, content, rng, ['balanced', 'balanced'], archetypes, carry);
};
function fightDuel(attacker, defender, content, rng, styles, archetypes, carry, locks, arena) {
    const arenaSeed = rng.intBelow(1_000_000);
    const { setup, cards } = duelSetup(attacker, defender, content, {
        arenaSeed,
        ...(carry === undefined ? {} : { carry }),
        ...(arena === undefined ? {} : arena),
    });
    const battle = new Battle(setup, cards);
    const reserved = [];
    if (locks !== undefined) {
        for (const side of [0, 1]) {
            const sideLocks = locks[side] ?? [];
            if (sideLocks.length === 0)
                continue;
            battle.lockCards(side, sideLocks);
            reserved.push(...sideLocks);
        }
    }
    const bots = new BattleBots(cards, { styles, ...(archetypes === undefined ? {} : { archetypes }), rng });
    for (let steps = 0; !battle.over && steps < DUEL_STEPS; steps++) {
        if (reserved.length > 0)
            bots.act(battle, undefined, reserved);
        else
            bots.act(battle);
        battle.advance();
    }
    // A drawn duel goes to the defender: the attacker failed to checkmate them.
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
        battle: {
            setup,
            cards: Object.fromEntries(cards),
            timeline: battle.timeline,
            outcomes: [...battle.outcomes],
            hooks: [...battle.state.hooks],
            ticks: battle.now,
            winner: battle.winner,
            reason: battle.reason,
        },
    };
}
/**
 * Placeholder duel model.
 *
 * It compares the strength of the two sets of units, applies the counter wheel
 * and adds a random swing of at most 15% either way. It plays no cards, so
 * nothing acts after the duel. `temporalDuel` is the designed combat.
 */
export const skirmishDuel = (attacker, defender, content, rng) => {
    const attackerCharacter = content.character(attacker.characterId);
    const defenderCharacter = content.character(defender.characterId);
    const attackArchetype = ARCHETYPE_OF_COLOR[attackerCharacter.primary];
    const defendArchetype = ARCHETYPE_OF_COLOR[defenderCharacter.primary];
    const edge = attackerCharacter.colorless === true || defenderCharacter.colorless === true ? 0 : wheelModifier(attackArchetype, defendArchetype);
    const attackerPower = loadoutPower(attacker, content);
    const defenderPower = loadoutPower(defender, content);
    const attackScore = attackerPower * (1000 + edge) * (850 + rng.intBelow(301));
    const defendScore = defenderPower * 1000 * (850 + rng.intBelow(301));
    const attackerWins = attackScore > defendScore;
    return {
        winnerId: attackerWins ? attacker.id : defender.id,
        loserId: attackerWins ? defender.id : attacker.id,
        attackerPower,
        defenderPower,
        reason: 'strength',
        played: [],
    };
};
/** Strength of a player's units. Units on the bench count fully, summoned ones less. */
function loadoutPower(player, content) {
    let power = 100;
    for (const unit of player.bench)
        power += unitStrength(unit, 10);
    for (const unit of player.summons)
        power += unitStrength(unit, 6);
    return power;
}
