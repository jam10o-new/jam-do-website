import { ARCHETYPE_OF_COLOR, BEATS } from '../wheel.js';
function bump(map, key, won) {
    const tally = map.get(key) ?? { battles: 0, wins: 0 };
    tally.battles += 1;
    if (won)
        tally.wins += 1;
    map.set(key, tally);
}
function bumpMatrix(matrix, attacker, defender, won, draw) {
    let row = matrix.get(attacker);
    if (row === undefined) {
        row = new Map();
        matrix.set(attacker, row);
    }
    const tally = row.get(defender) ?? { battles: 0, wins: 0 };
    tally.battles += 1;
    if (won)
        tally.wins += 1;
    if (draw)
        tally.draws = (tally.draws ?? 0) + 1;
    row.set(defender, tally);
}
export function aggregateDirect(summaries) {
    const byIdentity = new Map();
    const matrix = new Map();
    const cards = new Map();
    const effects = new Map();
    const costs = new Map();
    let draws = 0;
    for (const summary of summaries) {
        if (summary.winner === 'none')
            draws += 1;
        const attackerWon = summary.winner === 'attacker';
        const defenderWon = summary.winner === 'defender';
        bump(byIdentity, summary.attacker.key, attackerWon);
        bump(byIdentity, summary.defender.key, defenderWon);
        bumpMatrix(matrix, summary.attacker.key, summary.defender.key, attackerWon, summary.winner === 'none');
        for (const card of summary.cards) {
            const won = card.owner === 0 ? attackerWon : defenderWon;
            const cardKey = [card.name, card.color, card.rarity, [...card.costs].sort().join(','), [...card.effects].sort().join(',')].join('|');
            const tally = cards.get(cardKey) ?? {
                key: cardKey,
                name: card.name,
                color: card.color,
                rarity: card.rarity,
                costs: [...card.costs].sort(),
                effects: [...card.effects].sort(),
                cards: 0,
                wins: 0,
            };
            tally.cards += 1;
            if (won)
                tally.wins += 1;
            cards.set(cardKey, tally);
            for (const effect of card.effects) {
                const entry = effects.get(effect) ?? { key: effect, cards: 0, wins: 0 };
                entry.cards += 1;
                if (won)
                    entry.wins += 1;
                effects.set(effect, entry);
            }
            for (const cost of card.costs) {
                const entry = costs.get(cost) ?? { key: cost, cards: 0, wins: 0 };
                entry.cards += 1;
                if (won)
                    entry.wins += 1;
                costs.set(cost, entry);
            }
        }
    }
    return { battles: summaries.length, draws, byIdentity, matrix, cards, effects, costs };
}
export function aggregateMatches(summaries) {
    const byIdentity = new Map();
    const battleMatrix = new Map();
    for (const summary of summaries) {
        for (const player of summary.players) {
            const tally = byIdentity.get(player.identity) ?? {
                key: player.identity,
                label: player.identityLabel,
                appearances: 0,
                matchWins: 0,
                battleBattles: 0,
                battleWins: 0,
                livesLost: 0,
                ascents: 0,
                descents: 0,
            };
            tally.appearances += 1;
            if (player.winner)
                tally.matchWins += 1;
            tally.battleBattles += player.battlesWon + player.battlesLost;
            tally.battleWins += player.battlesWon;
            tally.livesLost += player.livesLost;
            tally.ascents += player.ascents;
            tally.descents += player.descents;
            byIdentity.set(player.identity, tally);
        }
        for (const battle of summary.battles) {
            bumpMatrix(battleMatrix, battle.attacker, battle.defender, battle.winner === battle.attacker, false);
        }
    }
    return { matches: summaries.length, byIdentity, battleMatrix };
}
/** Win rate in per-mille. Zero battles is zero. */
export function rate(tally) {
    const battles = 'battles' in tally ? tally.battles : tally.battleBattles;
    const wins = 'wins' in tally ? tally.wins : tally.battleWins;
    return battles === 0 ? 0 : Math.floor((wins * 1000) / battles);
}
/** The six monocoloured archetype keys, in wheel order. */
export const MONO_KEYS = ['red', 'yellow', 'blue', 'purple', 'green', 'orange'].map((color) => `mono:${color}`);
/** The colour inside a `mono:<colour>` key, if it is one. */
export function monoColor(key) {
    if (!key.startsWith('mono:'))
        return null;
    const color = key.slice('mono:'.length);
    return color in ARCHETYPE_OF_COLOR ? color : null;
}
/** The expected wheel pairings, as [winner, loser]. */
export function wheelPairs() {
    const byArchetype = new Map();
    for (const [color, archetype] of Object.entries(ARCHETYPE_OF_COLOR))
        byArchetype.set(archetype, color);
    return Object.entries(BEATS).map(([winner, loser]) => [byArchetype.get(winner), byArchetype.get(loser)]);
}
/**
 * Combined win rate of `winner` against `loser`, both sides together.
 *
 * In the backward row the expected winner is the second fighter, so that
 * row's wins belong to the loser. Draws stay in the denominator and never
 * become wins.
 */
export function pairRate(matrix, winner, loser) {
    const forward = matrix.get(winner)?.get(loser) ?? { battles: 0, wins: 0, draws: 0 };
    const backward = matrix.get(loser)?.get(winner) ?? { battles: 0, wins: 0, draws: 0 };
    const backwardDraws = backward.draws ?? 0;
    return {
        battles: forward.battles + backward.battles,
        wins: forward.wins + (backward.battles - backward.wins - backwardDraws),
        draws: (forward.draws ?? 0) + backwardDraws,
    };
}
/** Whether a colour pair is one of the wheel's adjacent pairs, in either direction. */
export function isWheelPair(a, b) {
    const colorA = monoColor(a);
    const colorB = monoColor(b);
    if (colorA === null || colorB === null)
        return false;
    return BEATS[ARCHETYPE_OF_COLOR[colorA]] === ARCHETYPE_OF_COLOR[colorB] || BEATS[ARCHETYPE_OF_COLOR[colorB]] === ARCHETYPE_OF_COLOR[colorA];
}
