import { CHARACTERS } from './characters.js';
import { ENTRY_PLANS } from '../core/battle/entry.js';
import { SIGNATURE_ACTIONS } from './signatures.js';
/**
 * The example cards from the EE notes, written as compositions.
 *
 * Each is the centre of a family of generated cards. Costs come from the
 * notes. Effects use what the temporal battle can express today, so a card
 * whose full text cannot be expressed yet is marked approximate.
 *
 * Cards whose effects are not expressible at all are not listed. They become
 * centres when their effects exist.
 */
const energy = (amount) => ({ kind: 'energy', amount });
const cooldown = (ticks) => ({ kind: 'cooldown', ticks });
function example(id, name, color, rarity, approximate, costs, effects, repeats, art = false) {
    return { id, name, color, rarity, approximate, costs, effects, repeats: repeats ?? null, art };
}
/** A null-cost family: no resource costs, only conditional costs and rarity. */
function nullExample(id, name, rarity, costs, effects) {
    return { ...example(id, name, 'orange', rarity, true, costs, effects), nullCost: true };
}
const approach = {
    movement: { kind: 'approach', preferredRangeUnits: 10 },
    movementInParadox: { kind: 'retreat', preferredRangeUnits: 20 },
    upkeepHealthInParadox: 0,
    speedBonusPermilleInParadox: 0,
};
/**
 * Entry cards. Each reshapes the arena before the first tick, in the way its
 * colour's archetype used to, and is paid for from its fighter's Soul at
 * entry. They are special: they come with a prepared loadout or a starting
 * bench and are never the centre of a generated family. What one is worth is
 * fixed, so the Soul it costs and its rarity are set to match.
 */
export const ENTRY_EXAMPLES = Object.keys(ENTRY_PLANS).map((plan) => {
    const spec = ENTRY_PLANS[plan];
    return {
        id: `entry-${plan}`,
        name: spec.name,
        color: spec.color,
        rarity: 'mastery',
        approximate: false,
        costs: [{ kind: 'soul', amount: 1 }],
        effects: [{ kind: 'entry', plan }],
        repeats: null,
        // It resolves as its fighter enters: it is never placed.
        onEntry: true,
        special: true,
    };
});
export const EXAMPLES = [
    ...ENTRY_EXAMPLES,
    // Red: Mass Driver. Bolts and grenades.
    example('chaining-bolt', 'Chaining Bolt', 'red', 'foundational', false, [energy(10), cooldown(2)], [
        { kind: 'damage', amount: 8, rangeUnits: 30 },
    ]),
    // A Mass-driven opening answer: an instant shove with a teleport reaction.
    // It does no damage itself; the push and the reaction buy the driver tempo.
    {
        ...example('mass-reprisal', 'Mass Reprisal', 'red', 'advanced', true, [energy(5), { kind: 'mass', amount: 2 }], [
            {
                kind: 'passive',
                passive: {
                    movement: { kind: 'orbit', preferredRangeUnits: 20 },
                    movementInParadox: null,
                    upkeepHealthInParadox: 0,
                    speedBonusPermilleInParadox: 0,
                    teleportReaction: { damage: 3, pushUnits: 4, rangeUnits: 50, interruptTicks: 1 },
                },
            },
            { kind: 'push', distanceUnits: 5, rangeUnits: 45 },
        ]),
        instant: true,
    },
    // A second instant answer: a short strike, a brief invulnerability span
    // and a dash out. It buys the driver the opening exchange.
    {
        ...example('red-causal-dash', 'Causal Dash', 'red', 'advanced', true, [energy(5), { kind: 'mass', amount: 2 }], [
            { kind: 'damage', amount: 6, rangeUnits: 45 },
            { kind: 'invulnerable', ticks: 3 },
            { kind: 'teleport', to: 'away-from-target', distanceUnits: 8, path: 'ground' },
        ]),
        instant: true,
    },
    // Three bursts on three consecutive ticks. The notes' burning status is not expressible.
    // A grenade is destroyed when used: it is lost for the match.
    example('multiple-impact-grenade', 'Multiple Impact Grenade', 'red', 'advanced', false, [energy(30), { kind: 'mass', amount: 5 }, { kind: 'lost', scope: 'match' }], [{ kind: 'damage', amount: 12, radiusUnits: 8, rangeUnits: 20 }], { everyTicks: 1, scalesPermille: [1000, 670, 500] }),
    // Orange: Reality Breaker. Bursts that ruin resources.
    example('entropic-burst', 'Entropic Burst', 'orange', 'foundational', false, [energy(15), cooldown(2)], [
        { kind: 'damage', amount: 8, radiusUnits: 8, rangeUnits: 20 },
        { kind: 'drain-energy', permille: 120 },
    ]),
    // Orange: a denial finisher. It is weak on its own and grows with every
    // resource the breaker has stripped or every voxel it has ruined.
    example('ruinous-collapse', 'Ruinous Collapse', 'orange', 'mastery', true, [energy(20), { kind: 'mass', amount: 3 }], [
        { kind: 'damage', amount: 8, rangeUnits: 25, destructionScalePermille: 1500 },
        { kind: 'drain-energy', permille: 150, rangeUnits: 25 },
    ]),
    // Orange: a pillar of absence. The opponent drops to the stage floor.
    example('entropic-pillar', 'Entropic Pillar', 'orange', 'mastery', true, [energy(20), { kind: 'mass', amount: 3 }], [
        { kind: 'sinkhole', radiusUnits: 1 },
        { kind: 'drain-energy', permille: 150, rangeUnits: 25 },
    ]),
    // Orange: null-cost cards. They pay no resources, only conditional costs and
    // rarity. Their effects are weak but real: a short blink, a close strike, a
    // low-range bolt. They are the breaker's answer when there is nothing left
    // to spend.
    // Every free card feeds Orange's anti-chroma field and hits harder than a
    // true zero would: the breaker trades the cost for a lasting suppression.
    nullExample('null-flicker', 'Null Flicker', 'advanced', [], [
        { kind: 'teleport', to: 'behind-target', distanceUnits: 2 },
        { kind: 'damage', amount: 4, rangeUnits: 20 },
        { kind: 'anti-chroma-field', radiusUnits: 5, ticks: 4 },
        { kind: 'destroy-terrain', radiusUnits: 6, randomCells: 3 },
        { kind: 'passive', passive: { movement: { kind: 'orbit', preferredRangeUnits: 20 }, movementInParadox: null, upkeepHealthInParadox: 0, speedBonusPermilleInParadox: 0, absorb: { chancePermille: 150, resource: 'chroma' } } },
    ]),
    nullExample('null-hush', 'Null Hush', 'advanced', [], [
        { kind: 'interrupt', ticks: 4 },
        { kind: 'anti-chroma-field', radiusUnits: 6, ticks: 5 },
        { kind: 'destroy-terrain', radiusUnits: 6, randomCells: 3 },
        { kind: 'passive', passive: { movement: { kind: 'orbit', preferredRangeUnits: 20 }, movementInParadox: null, upkeepHealthInParadox: 0, speedBonusPermilleInParadox: 0, absorb: { chancePermille: 150, resource: 'mass' } } },
    ]),
    nullExample('null-spark', 'Null Spark', 'advanced', [{ kind: 'lost', scope: 'duel' }], [
        { kind: 'teleport', to: 'behind-target', distanceUnits: 2 },
        { kind: 'damage', amount: 6, rangeUnits: 25 },
        { kind: 'weaken', permille: 100, ticks: 2, rangeUnits: 25 },
        { kind: 'anti-chroma-field', radiusUnits: 6, ticks: 5 },
        { kind: 'destroy-terrain', radiusUnits: 7, randomCells: 4 },
        { kind: 'passive', passive: { movement: { kind: 'orbit', preferredRangeUnits: 20 }, movementInParadox: null, upkeepHealthInParadox: 0, speedBonusPermilleInParadox: 0, absorb: { chancePermille: 150, resource: 'chroma' } } },
    ]),
    nullExample('null-cascade', 'Null Cascade', 'mastery', [{ kind: 'lost', scope: 'match' }], [
        { kind: 'teleport', to: 'behind-target', distanceUnits: 3 },
        { kind: 'damage', amount: 8, rangeUnits: 30 },
        { kind: 'interrupt', ticks: 4 },
        { kind: 'anti-chroma-field', radiusUnits: 8, ticks: 6 },
        { kind: 'destroy-terrain', radiusUnits: 8, randomCells: 6 },
        { kind: 'passive', passive: { movement: { kind: 'orbit', preferredRangeUnits: 20 }, movementInParadox: null, upkeepHealthInParadox: 0, speedBonusPermilleInParadox: 0, absorb: { chancePermille: 150, resource: 'mass' } } },
    ]),
    // Green: a crippling shot that may disable one of the target's cards.
    example('hunter-cripple', 'Crippling Shot', 'green', 'advanced', true, [energy(15), cooldown(4), { kind: 'lost', scope: 'duel' }], [
        { kind: 'damage', amount: 6, rangeUnits: 35 },
        { kind: 'cripple', chancePermille: 300 },
    ]),
    // Green: Void Hunter. A strike from hiding.
    example('shadow-strike', 'Shadow Strike', 'green', 'foundational', false, [energy(15), cooldown(3)], [
        { kind: 'conceal', ticks: 2 },
        { kind: 'teleport', to: 'behind-target', distanceUnits: 2 },
        { kind: 'damage', amount: 10, rangeUnits: 30 },
        { kind: 'teleport', to: 'away-from-target', distanceUnits: 8 },
    ]),
    // Green: the hunter breaks the ground under the target and keeps to long
    // range. The shot itself is long-range, so a weaver can catch it in flight
    // and turn the breach back on the hunter; short-range colours cannot.
    {
        ...example('horizon-break', 'Horizon Break', 'green', 'advanced', true, [energy(15), cooldown(4), { kind: 'lost', scope: 'duel' }], [
            { kind: 'destroy-terrain', radiusUnits: 12 },
            { kind: 'damage', amount: 4, rangeUnits: 40 },
            {
                kind: 'passive',
                passive: {
                    movement: { kind: 'orbit', preferredRangeUnits: 38 },
                    movementInParadox: null,
                    upkeepHealthInParadox: 0,
                    speedBonusPermilleInParadox: 0,
                },
            },
        ]),
        special: true,
    },
    // Blue: Temporal Architect. A spire that heals. Its health and resistance are not expressible.
    example('crystal-spire', 'Crystal Spire', 'blue', 'foundational', true, [energy(20)], [
        { kind: 'summon-spire', healPerTick: 2, radiusUnits: 15, lifetimeTicks: 6 },
    ]),
    // Blue: a scaffold is a cheap temporary structure. It guards the architect
    // through the opening and collapses as soon as a real structure exists,
    // healing on the way out. Played late, it is just the collapse effect.
    example('scaffold-spark', 'Scaffold Spark', 'blue', 'advanced', true, [energy(5)], [
        {
            kind: 'summon-spire',
            healPerTick: 0,
            radiusUnits: 15,
            lifetimeTicks: 8,
            guardPermille: 300,
            ephemeral: true,
            deathHeal: 8,
        },
    ]),
    example('scaffold-bastion', 'Scaffold Bastion', 'blue', 'mastery', true, [energy(10), { kind: 'lost', scope: 'duel' }], [
        {
            kind: 'summon-spire',
            healPerTick: 1,
            radiusUnits: 15,
            lifetimeTicks: 10,
            guardPermille: 400,
            ephemeral: true,
            deathHeal: 14,
        },
    ]),
    example('scaffold-foundation', 'Scaffold Foundation', 'blue', 'mastery', true, [energy(15), { kind: 'lost', scope: 'match' }], [
        {
            kind: 'summon-spire',
            healPerTick: 1,
            radiusUnits: 18,
            lifetimeTicks: 12,
            guardPermille: 450,
            ephemeral: true,
            deathHeal: 20,
        },
    ]),
    // Purple: a played card is not yet a landed card. This catches an opponent
    // effect in flight and turns it back on its caster.
    example('paradox-deflection', 'Paradox Deflection', 'purple', 'advanced', true, [energy(15), cooldown(3)], [
        { kind: 'retarget', chancePermille: 800 },
    ]),
    // Purple: a passive opening that buys one extra card while in check,
    // whether or not that card answers the check.
    example('paradox-window', 'Paradox Window', 'purple', 'mastery', true, [energy(15), { kind: 'soul', amount: 1 }], [
        {
            kind: 'passive',
            passive: {
                movement: { kind: 'orbit', preferredRangeUnits: 20 },
                movementInParadox: null,
                upkeepHealthInParadox: 0,
                speedBonusPermilleInParadox: 0,
                freeCheckPlay: true,
            },
        },
    ]),
    // Purple: Paradox Weaver. A mark, and a pulse that undoes a move.
    // The mark's explosion and the pulse's other effects are not expressible.
    example('temporal-mark', 'Temporal Mark', 'purple', 'foundational', true, [energy(20), cooldown(3)], [
        { kind: 'mark', ticks: 30, damageBonusPermille: 300, rangeUnits: 30 },
    ]),
    example('timeline-rewind-pulse', 'Timeline Rewind Pulse', 'purple', 'advanced', true, [energy(35), { kind: 'unlock-level', level: 2, all: true }], [
        { kind: 'push', distanceUnits: 15, rangeUnits: 30 },
        { kind: 'regen-cut', permille: 300, ticks: 4 },
    ]),
    // Yellow: Spatial Acrobat. Movement. The notes' speed bonuses are not expressible.
    example('optimal-movement', 'Optimal Movement', 'yellow', 'foundational', true, [], [{ kind: 'passive', passive: approach }]),
    example('multipath-dash', 'Multipath Dash', 'yellow', 'advanced', true, [energy(25), cooldown(3), { kind: 'unlock-level', level: 2, all: true }], [{ kind: 'teleport', to: 'away-from-target', distanceUnits: 40 }]),
    // The foundational kit additions. Each colour gets one cheap card for the
    // move its archetype needs: Red a mass-driven strike, Orange a mass-fed
    // drain, Blue a resource engine, Purple a paradox tool, Yellow a short dash.
    // The notes name the shapes; the numbers are first numbers.
    example('mass-driver-round', 'Mass Driver Round', 'red', 'foundational', false, [
        energy(10),
        { kind: 'mass', amount: 3 },
        cooldown(2),
    ], [
        { kind: 'damage', amount: 8, rangeUnits: 20 },
        { kind: 'push', distanceUnits: 5, rangeUnits: 20 },
        { kind: 'teleport', to: 'behind-target', distanceUnits: 2 },
    ]),
    example('entropic-siphon', 'Entropic Siphon', 'orange', 'foundational', false, [
        energy(10),
        { kind: 'mass', amount: 2 },
        cooldown(2),
    ], [
        { kind: 'drain-energy', permille: 200, rangeUnits: 30 },
        { kind: 'drain-mass', permille: 200, rangeUnits: 30 },
    ]),
    example('temporal-conduit', 'Temporal Conduit', 'blue', 'foundational', false, [
        energy(10),
        cooldown(2),
    ], [
        { kind: 'generate', energyPerLevel: 1, massPerLevel: 1, ambientChromaPerLevel: 1, ticks: 4 },
    ]),
    example('paradox-bait', 'Paradox Bait', 'purple', 'foundational', false, [
        energy(15),
        cooldown(3),
    ], [
        { kind: 'interrupt', ticks: 2 },
        { kind: 'mark', ticks: 10, damageBonusPermille: 200, rangeUnits: 30 },
    ]),
    example('dimensional-drift', 'Dimensional Drift', 'yellow', 'foundational', false, [
        energy(10),
        cooldown(2),
    ], [
        { kind: 'teleport', to: 'away-from-target', distanceUnits: 20 },
        { kind: 'conceal', ticks: 3 },
    ]),
    // Purple: Paradox Weaver, a high-rarity Soul centre. The notes' Paradox
    // Weave is the family the generated Purple Soul cards sit near.
    example('paradox-weave', 'Paradox Weave', 'purple', 'unique', true, [
        energy(80),
        { kind: 'soul', amount: 2 },
        { kind: 'lost', scope: 'match' },
    ], [
        { kind: 'damage', amount: 60, rangeUnits: 35 },
        { kind: 'interrupt', ticks: 5 },
        { kind: 'mark', ticks: 20, damageBonusPermille: 300, rangeUnits: 35 },
        { kind: 'reflect', permille: 400, ticks: 10 },
    ]),
    // Red: Mass Driver, the higher rarities. The notes' numbers are endgame
    // numbers. The shapes are kept: a turret that bursts after five hits, a
    // three-part causal sequence, a core with two explosions and a field, and a
    // bombardment that erases what came before it.
    example('chain-reaction-turret', 'Chain Reaction Turret', 'red', 'mastery', true, [energy(10), cooldown(8)], [
        { kind: 'turret', damagePerLevel: 15, rangeUnits: 30, lifetimeTicks: 8, hitsBeforeBurst: 5, burstDamagePerLevel: 40, burstRadiusUnits: 15, healthPerLevel: 20, counterfireDamagePerLevel: 10, deployDistanceUnits: 15 },
    ]),
    example('infinite-causal-sequence', 'Infinite Causal Sequence', 'red', 'unique', true, [energy(80), { kind: 'soul', amount: 2 }, cooldown(10)], [
        { kind: 'damage', amount: 25, rangeUnits: 30 },
        { kind: 'damage', amount: 20, rangeUnits: 30, afterTicks: 1 },
        { kind: 'interrupt', ticks: 3, afterTicks: 2 },
        { kind: 'reflect', permille: 400, ticks: 10, afterTicks: 3 },
        { kind: 'damage', amount: 5, rangeUnits: 20, overTicks: 9, afterTicks: 3 },
    ]),
    example('dimensional-chaos-core', 'Dimensional Chaos Core', 'red', 'legendary', true, [energy(150), { kind: 'chromatic-mass', amount: 1 }, { kind: 'lost', scope: 'match' }], [
        { kind: 'damage', amount: 40, rangeUnits: 30, radiusUnits: 30 },
        { kind: 'damage', amount: 5, rangeUnits: 30, radiusUnits: 30, overTicks: 7, afterTicks: 1 },
        { kind: 'weaken', permille: 600, ticks: 8, rangeUnits: 30, afterTicks: 1 },
        { kind: 'damage', amount: 60, rangeUnits: 40, radiusUnits: 40, afterTicks: 8 },
    ]),
    example('cosmic-fracture-bombardment', 'Cosmic Fracture Bombardment', 'red', 'mythical', true, [energy(300), { kind: 'soul', amount: 1 }, { kind: 'chromatic-mass', amount: 1 }], [
        { kind: 'damage', amount: 500, rangeUnits: 100, afterTicks: 0, overTicks: 5 },
        { kind: 'damage', amount: 50, rangeUnits: 100, afterTicks: 6 },
        { kind: 'interrupt', ticks: 3, afterTicks: 6 },
    ]),
    // Blue: Temporal Architect, the higher rarities. The notes' resource
    // generation is represented with what the battle has: energy and Mass.
    example('chromatic-mass-converter', 'Chromatic Mass Converter', 'blue', 'advanced', true, [energy(35), { kind: 'mass', amount: 10 }, cooldown(8)], [
        // The notes' 5*L per tick is an endgame rate; the battle starts with one
        // Chromatic Mass, so the converter makes one unit and the ambient chroma.
        { kind: 'transmute', from: 'mass', to: 'chromatic-mass', amountPerLevel: 1, ticks: 1 },
        { kind: 'generate', energyPerLevel: 15, ticks: 1, afterTicks: 8 },
    ]),
    example('temporal-anchor-array', 'Temporal Anchor Array', 'blue', 'mastery', true, [energy(50), cooldown(10)], [
        { kind: 'slow', permille: 450, ticks: 20, rangeUnits: 10 },
        { kind: 'summon-spire', healPerTick: 5, radiusUnits: 10, lifetimeTicks: 10 },
        { kind: 'heal', amount: 20 },
    ]),
    example('temporal-anchor-network', 'Temporal Anchor Network', 'blue', 'mastery', true, [energy(60), { kind: 'soul', amount: 1 }, cooldown(10)], [
        { kind: 'slow', permille: 450, ticks: 20, rangeUnits: 10 },
        { kind: 'heal', amount: 40, afterTicks: 10 },
        { kind: 'generate', energyPerLevel: 30, ticks: 1, afterTicks: 10 },
    ]),
    example('temporal-forge', 'Temporal Forge', 'blue', 'unique', true, [energy(90), { kind: 'soul', amount: 2 }, { kind: 'lost', scope: 'match' }], [{ kind: 'generate', energyPerLevel: 10, massPerLevel: 3, ticks: 15 }]),
    example('planar-convergence-array', 'Planar Convergence Array', 'blue', 'legendary', true, [energy(160), { kind: 'chromatic-mass', amount: 1 }, { kind: 'lost', scope: 'match' }], [
        { kind: 'damage', amount: 15, rangeUnits: 100 },
        { kind: 'generate', energyPerLevel: 15, ticks: 1 },
        { kind: 'summon-spire', healPerTick: 10, radiusUnits: 50, lifetimeTicks: 20 },
        { kind: 'interrupt', ticks: 3 },
        { kind: 'generate', energyPerLevel: 60, massPerLevel: 20, ticks: 1, afterTicks: 20 },
    ]),
    example('temporal-architects-hub', "Temporal Architects' Hub", 'blue', 'mythical', true, [energy(300), { kind: 'soul', amount: 1 }, { kind: 'chromatic-mass', amount: 1 }, cooldown(30)], [
        { kind: 'generate', energyPerLevel: 100, massPerLevel: 100, ticks: 30 },
        { kind: 'interrupt', ticks: 3 },
        { kind: 'interrupt', ticks: 5, afterTicks: 30 },
    ]),
];
/** The names of the cards in the notes that are not centres yet, by colour. */
export const NOT_YET_CENTRES = {
    red: [],
    orange: ['Chaos Swarm', 'Reality Cascade Field', 'Systemic Collapse', 'Entropic Plague', 'Cosmic Entropy Wave'],
    green: ['Shadow Assassin', 'Vulnerability Scour', 'Temporal Assassin Network', 'Vulnerability Cascade Assassination', 'Shadow Realm Invasion', 'Temporal Vulnerability Dome'],
    blue: [],
    purple: [
        'Paradox Bait',
        'Temporal Vulnerability Scanner',
        'Temporal Double Bind',
        'Timeline Safeguard',
        'Temporal Backstab',
        'Temporal Buffer Field',
        'Paradox Gambit',
        'Paradox Weave',
        'Temporal Fracture Core',
        'Temporal Shenanigans',
        'Cosmic Causal Disintegration',
        'Cosmic Deception',
    ],
    yellow: [
        'Dimensional Drift',
        'Multiaction Boost',
        'Freedom Frontier Field',
        'Temporal Freedom',
        'Temporal Stability Field',
        'Dimensional Multiplexer',
        'Temporal Flex Protocol',
        'Dimensional Swarm',
        'Terrain Superposition Field',
        'Dimensional Plexus Core',
        'Superfluid Terrain Dominance',
    ],
};
/** Re-exported so existing content imports keep working. */
export { SIGNATURE_ACTIONS };
/** Everything the game is made of: the characters, the example cards, and the signature actions. */
export const CONTENT = { characters: CHARACTERS, examples: EXAMPLES, signature: SIGNATURE_ACTIONS };
