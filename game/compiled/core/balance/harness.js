/**
 * Work units for the balance harness. A worker runs one task at a time and
 * writes its full replay records to its own shard; the summaries come back to
 * the parent for aggregation.
 */
import { CONTENT, EXAMPLES } from '../../content/examples.js';
import { Rng } from '../rng.js';
import { COLORS, archetypeFighter, namedFighters, randomFighter, } from './fighters.js';
import { prepareLoadout, runDirectBattle, } from './direct.js';
import { runBalanceMatch } from './match.js';
import { replayOf } from '../report.js';
export function runTask(task, write) {
    switch (task.kind) {
        case 'direct':
            return runDirectTask(task, write);
        case 'match':
            return runMatchTask(task, write);
        case 'pool':
            return runPoolTask(task, write);
    }
}
export function runDirectTask(task, write) {
    const summaries = [];
    for (let i = 0; i < task.pairs; i++) {
        const seed = task.seed + i * 7_919;
        const rng = new Rng(seed);
        const index = (task.indexBase + i) * 2;
        const attacker = task.population === 'random'
            ? randomFighter(rng, index, task.bodyMode, task.colorA)
            : archetypeFighter(task.colorA);
        const defender = task.population === 'random'
            ? randomFighter(rng, index + 1, task.bodyMode, task.colorB)
            : archetypeFighter(task.colorB);
        const loadoutOptions = { examples: EXAMPLES, towerLevel: task.tower, cardsPerFighter: task.cards, maxCardLevel: task.levels };
        const attackerLoadout = prepareLoadout(rng, attacker, loadoutOptions);
        const defenderLoadout = prepareLoadout(rng, defender, loadoutOptions);
        const result = runDirectBattle({
            rng,
            attacker,
            defender,
            attackerLoadout,
            defenderLoadout,
            examples: EXAMPLES,
            towerLevel: task.tower,
            cardsPerFighter: task.cards,
            maxCardLevel: task.levels,
            signature: CONTENT.signature,
        });
        write({
            battery: task.battery,
            population: task.population,
            bodyMode: task.bodyMode,
            seed,
            attacker: attacker.identity,
            defender: defender.identity,
            summary: result.summary,
            record: result.record,
        });
        summaries.push(result.summary);
    }
    return { id: task.id, kind: 'direct', summaries };
}
export function runMatchTask(task, write) {
    const rng = new Rng(task.seed);
    const fighters = [];
    if (task.population === 'random') {
        for (let p = 0; p < task.players; p++)
            fighters.push(randomFighter(rng, task.matchIndex * 100 + p, task.bodyMode === 'named' ? 'standard' : task.bodyMode));
    }
    else if (task.population === 'archetype') {
        const colors = rng.shuffle(COLORS).slice(0, Math.min(task.players, COLORS.length));
        for (const color of colors)
            fighters.push(archetypeFighter(color));
    }
    else {
        fighters.push(...namedFighters(CONTENT.characters));
    }
    const identities = new Map(fighters.map((fighter) => [fighter.character.id, fighter.identity]));
    const result = runBalanceMatch({
        seed: task.seed,
        playerCount: Math.min(task.players, fighters.length),
        characters: fighters.map((fighter) => fighter.character),
        examples: EXAMPLES,
        identities,
        ...(task.population === 'named' ? { signature: CONTENT.signature } : {}),
    });
    write({
        battery: task.battery,
        population: task.population,
        bodyMode: task.bodyMode,
        seed: task.seed,
        summary: result.summary,
        replay: replayOf(result.match),
    });
    return { id: task.id, kind: 'match', summary: result.summary };
}
export function runPoolTask(task, write) {
    const result = runDirectBattle({
        rng: new Rng(task.seed),
        attacker: task.attacker,
        defender: task.defender,
        attackerLoadout: task.attackerLoadout,
        defenderLoadout: task.defenderLoadout,
        examples: EXAMPLES,
        towerLevel: task.tower,
        cardsPerFighter: task.cards,
        maxCardLevel: task.levels,
    });
    write({
        battery: task.battery,
        population: 'pool',
        bodyMode: task.bodyMode,
        seed: task.seed,
        attacker: task.attacker.identity,
        defender: task.defender.identity,
        summary: result.summary,
        record: result.record,
    });
    return {
        id: task.id,
        kind: 'pool',
        summary: result.summary,
        attackerKey: task.attacker.character.id,
        defenderKey: task.defender.character.id,
    };
}
/** Build the fixed pool for one battery. Called by the parent before tasks are made. */
export function buildPool(bodyMode, perColor, seed, tower, cards, levels) {
    const rng = new Rng(seed);
    const pool = [];
    let index = 0;
    for (const color of COLORS) {
        for (let i = 0; i < perColor; i++) {
            const fighter = randomFighter(rng, index, bodyMode, color);
            const loadout = prepareLoadout(rng, fighter, { examples: EXAMPLES, towerLevel: tower, cardsPerFighter: cards, maxCardLevel: levels });
            pool.push({ fighter, loadout });
            index += 1;
        }
    }
    return pool;
}
