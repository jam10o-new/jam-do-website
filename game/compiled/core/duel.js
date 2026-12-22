import { unitStrength } from './match.js';
import { ARCHETYPE_OF_COLOR, wheelModifier } from './wheel.js';
import { Battle } from './battle/engine.js';
import { BattleBots } from './battle/bots.js';
import { specOf } from './card/to-spec.js';
import { SOUL_START } from './battle/sim.js';
import { pickStyle } from './balance/direct.js';
/** Ticks in a duel fought with the temporal battle. */
const DUEL_TICKS = 300;
/** Most steps the computer players take in one duel. */
const DUEL_STEPS = 3000;
/**
 * A duel fought with the temporal battle.
 *
 * Every card the player holds is in the duel, at the card's own level. The
 * character's signature actions are in it too: they come with the character.
 * Computer players place every card.
 *
 * Which cards were played is reported. The match then applies what they cost
 * and do once the duel is over.
 *
 * The counter wheel is not applied. The battle has no model of it yet.
 */
export function duelSetup(attacker, defender, content, options = {}) {
    const cards = new Map();
    const cardLevels = {};
    const fighter = (player) => {
        const loadout = [];
        for (const unit of player.bench) {
            const id = `c${unit.id}`;
            cardLevels[id] = unit.level;
            cards.set(id, specOf(id, unit.card, unit.level));
            loadout.push(id);
        }
        // Signature actions are as strong as the player's best card.
        const best = Math.max(1, ...player.bench.map((unit) => unit.level));
        for (const action of content.signatureOf(player.characterId)) {
            const id = `s:${action.id}`;
            cardLevels[id] = best;
            cards.set(id, specOf(id, action, best));
            loadout.push(id);
        }
        const body = content.character(player.characterId).body;
        return {
            characterId: player.characterId,
            level: 1,
            loadout,
            cardLevels,
            maxHealth: (body?.health ?? 300) + player.maxHealthBonus,
            maxEnergy: (body?.energy ?? 100) + player.maxEnergyBonus,
            ...(options.entry ? { startingSoul: SOUL_START - 1 } : {}),
            ...(body === undefined ? {} : { body }),
        };
    };
    const entry = options.entry
        ? [
            content.character(attacker.characterId).primary,
            content.character(defender.characterId).primary,
        ]
        : undefined;
    return {
        setup: {
            durationTicks: DUEL_TICKS,
            fighters: [fighter(attacker), fighter(defender)],
            ...(entry === undefined ? {} : { entry }),
        },
        cards,
    };
}
export const temporalDuel = (attacker, defender, content, rng) => fightDuel(attacker, defender, content, rng, ['balanced', 'balanced']);
/** A duel in which each fighter plays the archetype of its primary colour. */
export const archetypeTemporalDuel = (attacker, defender, content, rng) => fightDuel(attacker, defender, content, rng, ['balanced', 'balanced'], [
    ARCHETYPE_OF_COLOR[content.character(attacker.characterId).primary],
    ARCHETYPE_OF_COLOR[content.character(defender.characterId).primary],
], true);
function fightDuel(attacker, defender, content, rng, styles, archetypes, entry = false) {
    const { setup, cards } = duelSetup(attacker, defender, content, { entry });
    const battle = new Battle(setup, cards);
    const bots = new BattleBots(cards, { styles, ...(archetypes === undefined ? {} : { archetypes }), rng });
    for (let steps = 0; !battle.over && steps < DUEL_STEPS; steps++) {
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
    const attackArchetype = ARCHETYPE_OF_COLOR[content.character(attacker.characterId).primary];
    const defendArchetype = ARCHETYPE_OF_COLOR[content.character(defender.characterId).primary];
    const edge = wheelModifier(attackArchetype, defendArchetype);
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
