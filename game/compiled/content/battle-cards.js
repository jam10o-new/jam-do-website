import { specOf } from '../core/card/to-spec.js';
import { EXAMPLES, SIGNATURE_ACTIONS } from './examples.js';
/**
 * Cards for the first temporal battles, Kael against Anya.
 *
 * The cards named in the EE notes are the examples in `examples.ts`, written
 * as compositions of costs and effects. Their rules here come from those
 * compositions. The cards in the notes that the battle cannot express yet are
 * left out of the battle until they can be.
 *
 * The last five are cards the battle prototype invented to exercise its rules.
 * They are not examples and are never generated.
 */
/** Cards the battle prototype invented. Numbers are placeholders. */
const PROTOTYPE = [
    {
        id: 'kinetic-wave',
        name: 'Kinetic Wave',
        color: 'yellow',
        rarity: 'foundational',
        kind: 'active',
        consumable: false,
        energyCost: 15,
        massCost: 0,
        cooldownTicks: 3,
        leadTicks: 6,
        rangeUnits: 20,
        needsVisibility: true,
        effects: [
            { kind: 'damage', amount: 6 },
            { kind: 'push', distanceUnits: 15 },
        ],
        repeats: null,
        passive: null,
        entry: null,
        atEntry: false,
        burn: null,
    },
    {
        id: 'final-reckoning',
        name: 'Final Reckoning',
        color: 'red',
        rarity: 'legendary',
        kind: 'active',
        // An instant card: it resolves the moment it is placed.
        consumable: true,
        energyCost: 60,
        massCost: 0,
        cooldownTicks: 0,
        leadTicks: 0,
        rangeUnits: 20,
        needsVisibility: true,
        effects: [{ kind: 'damage', amount: 40 }],
        repeats: null,
        passive: null,
        entry: null,
        atEntry: false,
        burn: null,
    },
    {
        id: 'shadow-veil',
        name: 'Shadow Veil',
        color: 'green',
        rarity: 'advanced',
        kind: 'active',
        consumable: false,
        energyCost: 20,
        massCost: 0,
        cooldownTicks: 30,
        leadTicks: 5,
        rangeUnits: null,
        needsVisibility: false,
        effects: [{ kind: 'conceal', ticks: 12 }],
        repeats: null,
        passive: null,
        entry: null,
        atEntry: false,
        burn: null,
    },
    {
        id: 'paradox-flight',
        name: 'Paradox Flight',
        color: 'purple',
        rarity: 'advanced',
        kind: 'passive',
        consumable: false,
        energyCost: 15,
        massCost: 0,
        cooldownTicks: 0,
        leadTicks: 5,
        rangeUnits: null,
        needsVisibility: false,
        effects: [],
        repeats: null,
        // In paradox the fighter flies: twice as fast, spiralling outward, at a cost in health.
        passive: { movement: move('orbit', 20), movementInParadox: move('spiral-out', 25), upkeepHealthInParadox: 2, speedBonusPermilleInParadox: 1000 },
        entry: null,
        atEntry: false,
        burn: null,
    },
    {
        id: 'patrol',
        name: 'Patrol',
        color: 'blue',
        rarity: 'foundational',
        kind: 'passive',
        consumable: false,
        energyCost: 0,
        massCost: 0,
        cooldownTicks: 0,
        leadTicks: 6,
        rangeUnits: null,
        needsVisibility: false,
        effects: [],
        repeats: null,
        // Movement that ignores the opponent: the fighter walks between fixed points.
        passive: { movement: move('waypoint', 0), movementInParadox: null, upkeepHealthInParadox: 0, speedBonusPermilleInParadox: 0 },
        entry: null,
        atEntry: false,
        burn: null,
    },
];
function move(kind, preferredRangeUnits) {
    return { kind, preferredRangeUnits };
}
/** The example cards the battle can express, the signature actions, and the prototype's own cards. */
export const BATTLE_CARDS = [
    ...EXAMPLES.map((example) => specOf(example.id, example)),
    ...Object.values(SIGNATURE_ACTIONS).flat().map((example) => specOf(example.id, example)),
    ...PROTOTYPE,
];
/** The first battle. */
export const FIRST_BATTLE = {
    durationTicks: 300,
    fighters: [
        {
            characterId: 'kael',
            level: 3,
            loadout: ['chaining-bolt', 'multiple-impact-grenade', 'entropic-burst', 'crystal-spire', 'multipath-dash', 'kinetic-wave', 'final-reckoning', 'optimal-movement'],
        },
        {
            characterId: 'anya',
            level: 3,
            loadout: ['temporal-mark', 'timeline-rewind-pulse', 'entropic-burst', 'crystal-spire', 'multipath-dash', 'fractured-timeline-strike', 'paradox-flight', 'shadow-veil'],
        },
    ],
};
