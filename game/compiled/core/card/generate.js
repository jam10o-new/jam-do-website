import { RARITIES } from '../types.js';
import { ENTRY_LEVEL, RARITY_MID, RARITY_PAYS, costPoints, effectPoints, isResourceCost, paid, power, rarityPaying, totalScale } from './balance.js';
import { MOST_ENERGY } from './to-spec.js';
import { ENTRY_PLAN_OF_COLOR } from '../battle/entry.js';
/**
 * Generates the cards offered in the auction.
 *
 * A generated card is composed near an example card from the EE notes. The
 * example is the centre of a family: cards of the same colour and rarity. The
 * generator starts from the centre's costs and effects, shakes the numbers,
 * and then reaches further from the centre for rarer cards. It adds costs and
 * effects together so that the card stays balanced, and the rarity is whatever
 * the other costs do not pay for.
 *
 * Which costs and effects a colour favours comes from its identity in the EE
 * notes. Those tables are a first reading of the notes.
 */
/** Chance of each tier appearing, in per-mille, before the Tower bonus. */
const TIER_PER_MILLE = [400, 300, 180, 80, 35, 5];
/**
 * Pick the tier of a generated card.
 *
 * `towerLevel` is the highest Tower level any player has reached. Climbing the
 * Tower makes rarer cards more likely for everyone, which is the briefing's
 * rule for what ascending is worth. Mythical cards stay out of the pool until
 * the Tower has been climbed twice.
 */
export function rollRarity(rng, towerLevel) {
    const weights = RARITIES.map((tier, i) => {
        if (tier === 'mythical' && towerLevel < 2)
            return 0;
        return TIER_PER_MILLE[i] * (1000 + 120 * towerLevel * i);
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = rng.intBelow(total);
    for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r < 0)
            return RARITIES[i];
    }
    return 'foundational';
}
function identity(words, effects, afterBattle, costs, rareEffects) {
    return { words, effects, rareEffects, afterBattle, costs };
}
/** The six colour identities, as the EE notes describe them. */
export const IDENTITIES = {
    // Paradox Weaver: marks, rewinds, hidden conditions. Pays in card levels and Soul.
    purple: identity(['Temporal', 'Paradox', 'Timeline', 'Fractured', 'Rewoven'], { entry: 700, 'on-entry': 400, mark: 5200, push: 1000, 'regen-cut': 1000, conceal: 800, heal: 500, teleport: 800, damage: 20000, retarget: 2500, 'drain-energy': 300, 'drain-mass': 200, 'summon-spire': 200, passive: 300, interrupt: 3500, reflect: 800, weaken: 500, slow: 300, turret: 200, generate: 200, transmute: 500, 'harvest-chroma': 400 }, { stats: 3000, money: 1500, tower: 1500, 'lose-life': 800, unit: 500 }, { 'unlock-level': 1000, 'weak-until-level': 1000, soul: 2500, 'lead-time': 800, lost: 600, energy: 1000, cooldown: 1000, life: 0, 'ambient-chroma': 1500, 'chromatic-mass': 1200 }, { 'max-health-cut': 1800, 'heal-cut': 2500, 'field': 900, 'reality-patch': 1300, 'paradox-strike': 2400, 'vulnerability-scan': 2000, 'vulnerability-strike': 1500, 'flaw-strike': 500, 'add-marker': 1200, 'lockdown': 800, 'copy-passives': 400, 'prune-mark': 600, 'max-cut-strike': 500, 'analyze': 400 }),
    // Mass Driver: bolts and grenades in tight chains. Pays in Energy, cooldowns and single use.
    red: identity(['Chaining', 'Crimson', 'Relentless', 'Causal', 'Searing'], { entry: 700, 'on-entry': 400, damage: 3200, push: 1000, mark: 800, 'drain-energy': 1000, 'drain-mass': 200, heal: 300, teleport: 200, conceal: 100, 'summon-spire': 100, 'regen-cut': 200, passive: 40, interrupt: 2000, reflect: 900, weaken: 400, slow: 1000, generate: 300, transmute: 500, 'destroy-terrain': 300, 'shift-terrain': 350 }, { unit: 2500, 'lose-life': 1200, tower: 600, money: 500, stats: 500 }, { energy: 1800, cooldown: 1200, mass: 2600, lost: 1500, soul: 200, sacrifice: 300, life: 0, 'ambient-chroma': 400, 'chromatic-mass': 800 }, { 'max-health-cut': 2200, 'heal-cut': 1400, 'add-marker': 2200, 'lockdown': 700, 'speed-damage': 1800, 'construct': 700, 'field': 500, 'max-cut-strike': 500, 'unyielding': 200 }),
    // Temporal Architect: spires and healing. Pays in Mass, bench room and time.
    blue: identity(['Crystal', 'Anchored', 'Forge-Born', 'Foundation', 'Resonant'], { entry: 700, 'on-entry': 400, 'summon-spire': 2600, heal: 1700, mark: 500, passive: 800, damage: 2800, push: 300, 'regen-cut': 500, conceal: 200, teleport: 200, 'drain-energy': 200, 'drain-mass': 100, generate: 1500, transmute: 1500, slow: 2600, turret: 3000, reflect: 2000, weaken: 300, interrupt: 1600, 'build-bridge': 1800, 'build-structure': 1800, 'harvest-chroma': 1000, 'raise-terrain': 350 }, { tower: 3000, stats: 2500, money: 800, unit: 300, 'lose-life': 200 }, { mass: 3000, 'bench-slots': 3000, 'lead-time': 2500, energy: 1000, cooldown: 800, soul: 300, 'unlock-level': 1000, life: 0, 'ambient-chroma': 3000, 'chromatic-mass': 3000 }, { 'heal-cut': 1200, 'max-health-cut': 600, 'construct': 3200, 'field': 1200, 'reality-patch': 700, 'vulnerability-scan': 700, 'lockdown': 500, 'tower-shuffle': 400, 'recall-shards': 400, 'analyze': 200 }),
    // Void Hunter: strikes from hiding. Pays in Soul and time.
    green: identity(['Shadow', 'Unseen', "Hunter's", 'Veiled', 'Stalking'], { entry: 700, 'on-entry': 400, conceal: 2800, damage: 800, mark: 2000, teleport: 2200, 'drain-energy': 1200, 'drain-mass': 400, passive: 800, push: 300, heal: 800, 'summon-spire': 200, 'regen-cut': 200, weaken: 1500, slow: 1000, interrupt: 800, reflect: 300, turret: 200, generate: 200, transmute: 1000, 'harvest-chroma': 1200, 'destroy-terrain': 3500 }, { unit: 3000, tower: 800, money: 1000, 'lose-life': 1000, stats: 500 }, { 'lead-time': 2500, soul: 0, energy: 1000, cooldown: 1500, lost: 2000, 'unlock-level': 1200, mass: 200, life: 0, 'ambient-chroma': 1200, 'chromatic-mass': 1200 }, { 'heal-cut': 3500, 'max-health-cut': 1500, 'vulnerability-scan': 2200, 'vulnerability-strike': 2200, 'flaw-strike': 800, 'prune-mark': 1400, 'add-marker': 800, 'teleport-random': 800, 'analyze': 500, 'tower-shuffle': 500 }),
    // Spatial Acrobat: movement, and no paradox. Avoids costs that restrict.
    yellow: identity(['Multipath', 'Drifting', 'Unbound', 'Vector', 'Blinking'], { entry: 700, 'on-entry': 400, teleport: 3500, passive: 1200, conceal: 800, heal: 500, push: 500, damage: 14000, 'regen-cut': 200, mark: 300, 'drain-energy': 100, 'drain-mass': 100, 'summon-spire': 100, slow: 500, reflect: 2000, interrupt: 900, weaken: 300, turret: 200, generate: 200, transmute: 500, 'harvest-chroma': 800 }, { money: 3000, tower: 1000, stats: 1000, unit: 500, 'lose-life': 200 }, { energy: 1000, cooldown: 500, 'lead-time': 300, soul: 300, 'bench-slots': 500, lost: 300, mass: 400, life: 0, 'ambient-chroma': 1200, 'chromatic-mass': 1000 }, { 'max-health-cut': 800, 'heal-cut': 900, 'speed-damage': 2800, 'teleport-random': 1400, 'lockdown': 700, 'construct': 500, 'recall-shards': 600, 'tower-shuffle': 300, 'resistance-damage': 300 }),
    // Reality Breaker: ruin of resources. Pays in consumption, and in life.
    orange: identity(['Entropic', 'Ruinous', 'Chaos', 'Collapsing', 'Decaying'], { entry: 700, 'on-entry': 400, 'drain-energy': 3500, 'drain-mass': 9000, 'regen-cut': 5500, damage: 9000, push: 1500, heal: 2500, conceal: 300, mark: 500, teleport: 100, 'summon-spire': 100, passive: 100, weaken: 3500, slow: 1500, interrupt: 800, reflect: 2500, turret: 300, generate: 200, transmute: 800, 'destroy-terrain': 8000, 'anti-chroma-field': 8000, sinkhole: 3000, 'void-ward': 2500 }, { 'lose-life': 3500, tower: 2500, unit: 2000, money: 1500, stats: 1000 }, { sacrifice: 3500, lost: 3500, life: 3000, mass: 3500, energy: 1000, 'weak-until-level': 1500, 'ambient-chroma': 1800, 'chromatic-mass': 2000, soul: 300 }, { 'max-health-cut': 4500, 'heal-cut': 4500, 'field': 3000, 'key-increment': 1800, 'key-halve': 1200, 'construct': 500, 'reality-patch': 500, 'resistance-damage': 1800, 'max-cut-strike': 1000, 'unyielding': 300 }),
};
const COLORS = ['purple', 'red', 'blue', 'green', 'yellow', 'orange'];
const MATERIAL_CAP = {
    mass: 20,
    'ambient-chroma': 50,
    soul: 2,
    'chromatic-mass': 1,
};
const RANGE_BY_COLOR = {
    red: { min: 10, max: 22 },
    orange: { min: 20, max: 30 },
    blue: { min: 20, max: 30 },
    purple: { min: 25, max: 40 },
    yellow: { min: 20, max: 30 },
    green: { min: 35, max: 45 },
};
const RESOURCE_FLAVOR = {
    purple: [
        { kind: 'ambient-chroma', fromTier: 0, chance: 550, share: 300 },
        { kind: 'soul', fromTier: 4, chance: 500, share: 250 },
    ],
    red: [
        { kind: 'mass', fromTier: 0, chance: 600, share: 300 },
        { kind: 'soul', fromTier: 5, chance: 150, share: 150 },
    ],
    blue: [
        { kind: 'mass', fromTier: 1, chance: 550, share: 300 },
        { kind: 'ambient-chroma', fromTier: 2, chance: 450, share: 250 },
        { kind: 'soul', fromTier: 5, chance: 150, share: 150 },
    ],
    green: [{ kind: 'chromatic-mass', fromTier: 4, chance: 250, share: 200 }],
    yellow: [
        { kind: 'ambient-chroma', fromTier: 0, chance: 550, share: 300 },
        { kind: 'soul', fromTier: 5, chance: 150, share: 150 },
    ],
    orange: [
        { kind: 'mass', fromTier: 0, chance: 700, share: 400 },
        { kind: 'soul', fromTier: 5, chance: 150, share: 150 },
    ],
};
/**
 * What a generated card of each tier is worth at the level where it is
 * weighed, in points. The example cards sit near the first two numbers.
 */
const WORTH = [14, 40, 200, 800, 1_300, 40_000];
/** Chance, in per-mille, that an added effect is a signature-grade effect at each rarity. Low, and only from mastery up. */
const RARE_EFFECT_PER_MILLE = [0, 0, 40, 120, 220, 350];
/** Chance, in per-mille, that a generated damage effect carries health-scaled damage at each rarity. */
const HEALTH_SCALE_PER_MILLE = [0, 0, 30, 80, 140, 220];
/** Chance, in per-mille, that a generated passive carries a damage bonus at each rarity. */
const PASSIVE_DAMAGE_PER_MILLE = [0, 0, 50, 120, 180, 250];
/** Base chance, in per-mille, that a generated card of each tier carries each structural cost. */
const STRUCTURAL = [
    { kind: 'lost', byTier: [0, 370, 520, 650, 760, 850] },
    { kind: 'unlock-level', byTier: [0, 500, 500, 500, 500, 500] },
    { kind: 'weak-until-level', byTier: [100, 200, 200, 200, 200, 200] },
    { kind: 'chromatic-mass', byTier: [0, 0, 40, 80, 120, 180] },
    { kind: 'life', byTier: [0, 0, 0, 0, 50, 150] },
    { kind: 'sacrifice', byTier: [0, 20, 80, 150, 220, 300] },
    { kind: 'bench-slots', byTier: [30, 60, 100, 150, 200, 250] },
    { kind: 'ambient-chroma', byTier: [0, 80, 150, 250, 350, 450] },
];
/** The points that the most energy a card may cost can pay for. */
const ENERGY_PAYS = Math.floor((MOST_ENERGY * 3) / 5);
/** The costs that can be composed in to pay for an effect, and how they are weighted before the colour's taste. */
const PAYING_COSTS = { lost: 1200, sacrifice: 700, 'bench-slots': 300 };
/** Roughly what each paying cost pays for. */
const PAYING_SIZE = { lost: 14, sacrifice: 20, 'bench-slots': 8 };
/**
 * A cost to pay for something worth `unpaid` points. Where there is a choice,
 * it is one that does not pay for a lot more than that, so that a small effect
 * is not paid for with a life.
 */
function drawPayingCost(rng, weights, tier, unpaid) {
    const fitting = Object.entries(weights).filter(([kind, weight]) => weight > 0 && (PAYING_SIZE[kind] ?? 0) <= unpaid + 12);
    const cost = drawCost(rng, drawWeighted(rng, fitting.length > 0 ? Object.fromEntries(fitting) : weights), tier);
    // A card used up to pay for a large effect is lost for the match, not only for the duel.
    if (cost.kind === 'lost' && unpaid >= 18)
        return { kind: 'lost', scope: 'match' };
    return cost;
}
/** Effects that need a target within reach when they resolve; a card that resolves on entry cannot carry them. */
const TARGETED_KINDS = new Set(['damage', 'push', 'mark', 'drain-energy', 'drain-mass', 'regen-cut', 'max-health-cut', 'heal-cut', 'cripple', 'retarget', 'prune-mark', 'speed-damage', 'resistance-damage', 'analyze', 'paradox-strike', 'vulnerability-strike', 'flaw-strike', 'vulnerability-scan', 'max-cut-strike']);
/** The same costs, weighted by what this colour's cards tend to pay. */
function biasByIdentity(weights, identity) {
    const biased = {};
    for (const [kind, weight] of Object.entries(weights)) {
        biased[kind] = Math.floor((weight * (identity.costs[kind] ?? 500)) / 1000);
    }
    return biased;
}
/**
 * Chance, in per-mille, that a level lock on a generated card makes the whole
 * card wait rather than one effect. Rarer cards are more powerful, and more
 * often wait for the whole card.
 */
const WHOLE_WAIT_PER_MILLE = [0, 400, 500, 600, 700, 800];
/** Chance, in per-mille, that a generated card of each tier is made to resolve as its fighter enters. */
const ON_ENTRY_PER_MILLE = [0, 60, 90, 140, 180, 220];
/** Effects that stand on their own, with no target to reach: what a card that resolves on entry may carry. */
const SELF_STANDING = new Set(['heal', 'generate', 'summon-spire', 'conceal', 'transmute', 'passive', 'harvest-chroma', 'reflect', 'void-ward', 'invulnerable']);
/**
 * Chance, in per-mille, that a generated card of the colour that makes it
 * carries its terrain effect: Blue's structure creation, Red's mass movement.
 * Low, so that ground that catches a fall or drops away is a rarity.
 */
const TERRAIN_EFFECT_PER_MILLE = 35;
/** Base chance, in per-mille, that a generated card of each tier has an effect that acts after the battle. */
const AFTER_BATTLE_PER_MILLE = [10, 30, 80, 150, 250, 400];
/** Words for a generated name, by the card's main effect. */
const NOUNS = {
    entry: ['Ground', 'Threshold', 'Foundation'],
    damage: ['Bolt', 'Strike', 'Burst', 'Lance'],
    heal: ['Mend', 'Restoration'],
    'drain-energy': ['Siphon', 'Drain'],
    'drain-mass': ['Leach', 'Siphon'],
    teleport: ['Dash', 'Step', 'Shift'],
    push: ['Wave', 'Pulse', 'Shove'],
    mark: ['Mark', 'Brand', 'Sigil'],
    'summon-spire': ['Spire', 'Pillar'],
    'regen-cut': ['Suppression', 'Stasis'],
    conceal: ['Veil', 'Shroud'],
    turret: ['Turret', 'Emplacement'],
    invulnerable: ['Aegis', 'Ward', 'Bulwark'],
    'void-ward': ['Void', 'Tread'],
    slow: ['Snare', 'Anchor'],
    weaken: ['Ruin', 'Wither'],
    interrupt: ['Severance', 'Cut'],
    generate: ['Conduit', 'Wellspring'],
    transmute: ['Transmutation', 'Conversion'],
    reflect: ['Mirror', 'Rebound'],
    'destroy-terrain': ['Ruin', 'Collapse'],
    'harvest-chroma': ['Harvest', 'Tapping'],
    'build-bridge': ['Bridge', 'Span'],
    'build-structure': ['Structure', 'Bastion'],
    'anti-chroma-field': ['Null', 'Blight'],
    'max-health-cut': ['Wither', 'Atrophy'],
    'heal-cut': ['Rot', 'Blight'],
    field: ['Zone', 'Field'],
    'reality-patch': ['Patch', 'Distortion'],
    construct: ['Construct', 'Spire'],
    'paradox-strike': ['Fracture', 'Exposure'],
    'vulnerability-strike': ['Exploit', 'Opening'],
    'flaw-strike': ['Flaw', 'Crack'],
    'vulnerability-scan': ['Report', 'Scan'],
    'add-marker': ['Mark', 'Brand'],
    lockdown: ['Lock', 'Hold'],
    'speed-damage': ['Momentum', 'Rush'],
    'teleport-random': ['Blink', 'Shunt'],
    'key-increment': ['Key', 'Corruption'],
    'key-halve': ['Reaping', 'Halving'],
    'prune-mark': ['Prune', 'Severance'],
    'copy-passives': ['Mimic', 'Mirror'],
    'card-hook': ['Flicker', 'Token'],
    'resistance-damage': ['Collapse', 'Entropy'],
    'max-cut-strike': ['Severance', 'Reckoning'],
    unyielding: ['Futility', 'Defiance'],
    analyze: ['Analysis', 'Study'],
    'tower-shuffle': ['Shuffle', 'Network'],
    'recall-shards': ['Recall', 'Gathering'],
    cripple: ['Cripple', 'Sever'],
    retarget: ['Deflection', 'Rebound'],
    sinkhole: ['Pillar', 'Shaft'],
    passive: ['Movement', 'Drift'],
    'on-entry': ['Arrival', 'Threshold', 'Welcome'],
    'raise-terrain': ['Foundation', 'Catch', 'Floor'],
    'shift-terrain': ['Collapse', 'Slip', 'Drop'],
    'lose-life': ['Oath'],
    money: ['Toll'],
    unit: ['Reaver'],
    tower: ['Descent'],
    stats: ['Binding'],
};
/** A word in front of the name, by rarity. */
const TIER_WORD = ['', 'Greater ', 'Masterwork ', 'Peerless ', 'Cosmic ', 'Absolute '];
export function generateCard(rng, examples, options) {
    return composeCard(rng, examples, options).card;
}
/** Whether cards of a rarity are offered at a Tower level. Mythical cards wait until the Tower has been climbed twice. */
export function offeredAt(rarity, towerLevel) {
    return rarity !== 'mythical' || towerLevel >= 2;
}
/**
 * The family a generated card was aimed at, and the card. The card's own
 * rarity can differ when its costs do not pay for it. A card rarer than the
 * Tower allows is drawn again, so that climbing is what unlocks the rarities.
 */
export function composeCard(rng, examples, options) {
    let drawn = drawCard(rng, examples, options);
    for (let attempt = 0; attempt < 8 && !offeredAt(drawn.card.rarity, options.towerLevel); attempt++)
        drawn = drawCard(rng, examples, options);
    return drawn;
}
function drawCard(rng, examples, options) {
    const tier = options.tier ?? rollRarity(rng, options.towerLevel);
    const color = options.color ?? (options.preferColor && rng.chance(400) ? options.preferColor : rng.pick(COLORS));
    // Turrets are Blue's archetype. Red does not generate turret cards, even
    // when a Red example family contains one.
    const available = color === 'red'
        ? examples.filter((example) => !example.effects.some((effect) => effect.kind === 'turret'))
        : examples;
    const centre = pickCentre(rng, available.length > 0 ? available : examples, color, tier);
    const identity = IDENTITIES[color];
    const tierIndex = RARITIES.indexOf(tier);
    const level = ENTRY_LEVEL[tier];
    const budget = WORTH[tierIndex];
    const isNullCost = centre.nullCost === true;
    const isScaffold = centre.effects.some((effect) => effect.kind === 'summon-spire' && effect.ephemeral === true);
    const isInstant = centre.instant === true;
    const costs = centre.costs.map((cost) => jitterCost(rng, cost));
    const effects = centre.effects.map((effect) => jitterEffect(rng, effect));
    if (color === 'blue') {
        for (const effect of effects) {
            if (effect.kind === 'summon-spire' && effect.damagePerTick === undefined)
                effect.damagePerTick = 3;
        }
    }
    // A null-cost family keeps its weak, short-range effects. It pays through
    // rarity and conditional costs, never through resources.
    if (!isNullCost && !isScaffold && !isInstant && options.exact !== true) {
        // A family near a centre much stronger than the tier it is offered in is
        // brought down to the tier, effects and resources together.
        fitToTier(effects, costs, budget, level, totalScale(centre.repeats?.scalesPermille));
    }
    else if (isInstant) {
        // An instant archetype keeps its authored opening effect, range and Mass price.
        for (let i = 0; i < effects.length; i++) {
            const source = centre.effects[i];
            const effect = effects[i];
            if (source && effect && 'rangeUnits' in source && 'rangeUnits' in effect) {
                Object.assign(effect, { rangeUnits: source.rangeUnits });
            }
        }
    }
    else if (isScaffold) {
        // A scaffold is self-only. Adding a targeted effect would give the whole
        // card a range requirement and stop it opening at the starting distance.
    }
    else {
        // Keep the authored ranges: a null-cost close strike stays close.
        for (let i = 0; i < effects.length; i++) {
            const source = centre.effects[i];
            const effect = effects[i];
            if (source && effect && 'rangeUnits' in source && 'rangeUnits' in effect) {
                Object.assign(effect, { rangeUnits: source.rangeUnits });
            }
        }
    }
    const worth = () => power(effects, level, totalScale(centre.repeats?.scalesPermille));
    // Costs that are not resources: each tier carries more of them, and each colour has its own.
    if (options.exact !== true) {
        for (const entry of STRUCTURAL) {
            if ((isNullCost || isInstant) &&
                (entry.kind === 'ambient-chroma' ||
                    entry.kind === 'chromatic-mass' ||
                    entry.kind === 'life' ||
                    entry.kind === 'unlock-level' ||
                    entry.kind === 'weak-until-level')) {
                continue;
            }
            const bias = identity.costs[entry.kind] ?? 500;
            if (!rng.chance(Math.min(900, Math.floor((entry.byTier[tierIndex] * bias) / 1000))))
                continue;
            costs.push(drawCost(rng, entry.kind, tier));
        }
    }
    if (options.exact !== true && !isNullCost && !isScaffold && !isInstant) {
        // An effect that acts after the battle is an effect like any other. It has to be paid for,
        // and the costs that pay for it are composed in with it.
        const afterBias = Math.max(...Object.values(identity.afterBattle));
        if (rng.chance(Math.floor((AFTER_BATTLE_PER_MILLE[tierIndex] * afterBias) / 1500))) {
            const after = drawAfterBattleEffect(rng, identity, tier);
            effects.push(after);
            let unpaid = effectPoints(after, level);
            const payingCosts = biasByIdentity(PAYING_COSTS, identity);
            for (let guard = 0; guard < 4 && unpaid > 0; guard++) {
                const cost = drawPayingCost(rng, payingCosts, tier, unpaid);
                costs.push(cost);
                unpaid -= costPoints(cost, level);
            }
        }
        // Reach toward what a card of this tier is worth. A centre from a lower tier
        // gains effects; a centre whose numbers already grow with the card's level gains none.
        const room = (budget * 13) / 10;
        for (let step = 0; step < 6 && worth() < (budget * 4) / 5; step++) {
            // An effect that would make the card worth more than a card of its tier is left out.
            let added = false;
            for (let attempt = 0; attempt < 4 && !added; attempt++) {
                const candidate = drawBattleEffect(rng, identity, centre.color, tier);
                if (worth() + effectPoints(candidate, level) > room)
                    continue;
                effects.push(candidate);
                added = true;
            }
            if (!added)
                break;
        }
    }
    mergeEffects(effects);
    if (options.exact !== true && !isScaffold && !isNullCost && rng.chance(ON_ENTRY_PER_MILLE[tierIndex] ?? 0) && !effects.some((effect) => effect.kind === 'on-entry')) {
        // A card built to resolve on entry keeps what stands on its own, and is
        // given something of its own colour's if nothing does.
        for (let i = effects.length - 1; i >= 0; i--)
            if (!SELF_STANDING.has(effects[i]?.kind ?? '') && effects[i]?.kind !== 'entry')
                effects.splice(i, 1);
        if (!effects.some((effect) => effect.kind !== 'entry'))
            effects.push(drawSelfStandingEffect(rng, identity, color, tier));
        effects.push({ kind: 'on-entry' });
    }
    // Blue's structure creation and Red's mass movement are rare, and only
    // ever on a card of the colour that makes them.
    if (options.exact !== true && !isScaffold && rng.chance(TERRAIN_EFFECT_PER_MILLE) && !effects.some((effect) => effect.kind === 'raise-terrain' || effect.kind === 'shift-terrain')) {
        if (color === 'blue')
            effects.push({ kind: 'raise-terrain', widthUnits: 3 + 2 * rng.intBelow(2), depthUnits: 2 + rng.intBelow(2) });
        else if (color === 'red')
            effects.push({ kind: 'shift-terrain', widthUnits: 3 + 2 * rng.intBelow(2), lengthUnits: 5 + 5 * rng.intBelow(2), depthUnits: 3 + rng.intBelow(3) });
    }
    // A card marked to resolve on entry does so before anything can come into
    // reach or into sight, so it cannot carry an effect that needs a target
    // within reach: the mark is dropped from such a card. A card that keeps the
    // mark is never placed, so a lead time or a cooldown means nothing on it.
    if (effects.some((effect) => effect.kind === 'on-entry')) {
        if (effects.some((effect) => TARGETED_KINDS.has(effect.kind))) {
            for (let i = effects.length - 1; i >= 0; i--)
                if (effects[i]?.kind === 'on-entry')
                    effects.splice(i, 1);
        }
        else {
            for (let i = costs.length - 1; i >= 0; i--)
                if (costs[i]?.kind === 'lead-time' || costs[i]?.kind === 'cooldown')
                    costs.splice(i, 1);
        }
    }
    if (color === 'green' && options.exact !== true) {
        // Green's strikes bleed: a hit may keep landing on the following ticks.
        const strike = effects.find((effect) => effect.kind === 'damage' && effect.overTicks === undefined && effect.radiusUnits === undefined);
        if (strike !== undefined && strike.kind === 'damage' && rng.chance(400))
            strike.overTicks = 1 + rng.intBelow(2);
        // Green's burst is lethal but slow: very large damage paid for with
        // preparation time and a long cooldown.
        const hasStrike = effects.some((effect) => effect.kind === 'damage');
        for (const effect of effects) {
            if (effect.kind === 'damage')
                effect.amount = effect.amount * 3 + 10;
        }
        if (hasStrike) {
            costs.push({ kind: 'lead-time', ticks: 3 + rng.intBelow(3) });
            costs.push({ kind: 'cooldown', ticks: 4 + rng.intBelow(4) });
        }
    }
    if (color === 'orange') {
        // Orange's ruin is wide: even a blast aimed at the target reshapes the
        // ground it must cross. The scale is meant to make a lucky Orange reach
        // 70-80% of the arena in one match.
        for (const effect of effects) {
            if (effect.kind !== 'destroy-terrain')
                continue;
            effect.radiusUnits = effect.radiusUnits * 3 + 10;
            if (effect.randomCells !== undefined)
                effect.randomCells *= 4;
            else
                effect.randomCells = 8;
        }
        // Deprivation edge: most Orange cards carry a chance to claim a stalemate
        // it would lose, scaled by how much of the arena has been destroyed.
        if (rng.chance(700)) {
            const gamble = { chancePermille: 400 + 100 * rng.intBelow(3) };
            const wrap = rng.chance(300);
            const existing = effects.find((effect) => effect.kind === 'passive');
            if (existing !== undefined && existing.kind === 'passive') {
                existing.passive = {
                    ...existing.passive,
                    stalemateGamble: gamble,
                    ...(wrap || existing.passive.wrapAround === true ? { wrapAround: true } : {}),
                };
            }
            else {
                effects.push({
                    kind: 'passive',
                    passive: {
                        movement: { kind: 'orbit', preferredRangeUnits: 20 },
                        movementInParadox: null,
                        upkeepHealthInParadox: 0,
                        speedBonusPermilleInParadox: 0,
                        stalemateGamble: gamble,
                        ...(wrap ? { wrapAround: true } : {}),
                    },
                });
            }
        }
    }
    if (!isNullCost && !isScaffold && !isInstant)
        fitRange(effects, color);
    mergeCosts(costs);
    if (isNullCost) {
        // A null-cost card pays no resources, so something else must stop it
        // being placed on every consecutive tick. A cooldown is that cost.
        if (!costs.some((cost) => cost.kind === 'cooldown'))
            costs.push({ kind: 'cooldown', ticks: 4 + rng.intBelow(4) });
    }
    if (options.exact !== true && !isNullCost && !isInstant)
        balance(rng, identity, effects, costs, tier, centre);
    mergeCosts(costs);
    capMaterialCosts(costs);
    fitBattleCosts(costs);
    // A card is weighed at the level where cards of the family it was aimed at
    // enter play. Its rarity is whatever its other costs do not pay for there.
    const rarity = rarityPaying(residualOf(effects, costs, level, centre.repeats?.scalesPermille));
    const card = {
        name: nameOf(rng, identity, effects, rarity, examples),
        color,
        rarity,
        costs,
        effects,
        repeats: centre.repeats ?? null,
        ...(centre.art ? { art: true } : {}),
        ...(isNullCost ? { nullCost: true } : {}),
        ...(isInstant ? { instant: true } : {}),
    };
    return { card, tier };
}
/** An example of the colour whose rarity is the nearest one at or below the tier. */
export function pickCentre(rng, examples, color, tier) {
    const wanted = RARITIES.indexOf(tier);
    const ofColor = examples.filter((example) => example.color === color && example.special !== true);
    const pool = ofColor.length > 0 ? ofColor : examples;
    const below = pool.filter((example) => RARITIES.indexOf(example.rarity) <= wanted);
    if (below.length > 0) {
        const best = Math.max(...below.map((example) => RARITIES.indexOf(example.rarity)));
        return rng.pick(below.filter((example) => RARITIES.indexOf(example.rarity) === best));
    }
    const lowest = Math.min(...pool.map((example) => RARITIES.indexOf(example.rarity)));
    return rng.pick(pool.filter((example) => RARITIES.indexOf(example.rarity) === lowest));
}
function residualOf(effects, costs, level, scales) {
    return power(effects, level, totalScale(scales)) - paid(costs, level);
}
/** Shake a number by up to a quarter either way, keeping it at least one. */
function jitter(rng, value) {
    return Math.max(1, Math.floor((value * (750 + rng.intBelow(501))) / 1000));
}
function jitterCost(rng, cost) {
    switch (cost.kind) {
        case 'energy':
            // Resource prices stay on multiples of five.
            return { kind: 'energy', amount: Math.max(5, 5 * divRound(jitter(rng, cost.amount), 5)) };
        case 'mass':
        case 'soul':
        case 'chromatic-mass':
            return { kind: cost.kind, amount: Math.max(1, divRound(cost.amount * (750 + rng.intBelow(501)), 1000)) };
        case 'cooldown':
            return { kind: 'cooldown', ticks: Math.max(0, cost.ticks + rng.intBelow(3) - 1) };
        case 'ambient-chroma':
            return { kind: 'ambient-chroma', amount: Math.max(1, divRound(cost.amount * (750 + rng.intBelow(501)), 1000)) };
        case 'unlock-level':
            // A generated card keeps the level its family waits for, but whether the
            // whole card waits is drawn by the generator, so that it rises with rarity.
            return { kind: 'unlock-level', level: cost.level };
        default:
            return cost;
    }
}
function jitterEffect(rng, effect) {
    switch (effect.kind) {
        case 'damage':
            return { ...effect, amount: jitter(rng, effect.amount), rangeUnits: rng.pick([20, 30, 40]) };
        case 'heal':
            return { ...effect, amount: jitter(rng, effect.amount) };
        case 'drain-energy':
        case 'drain-mass':
            return { ...effect, permille: snap(jitter(rng, effect.permille)) };
        case 'teleport':
            return { ...effect, distanceUnits: jitter(rng, effect.distanceUnits) };
        case 'push':
            return { ...effect, distanceUnits: jitter(rng, effect.distanceUnits) };
        case 'mark':
            return { ...effect, ticks: jitter(rng, effect.ticks), damageBonusPermille: jitter(rng, effect.damageBonusPermille) };
        case 'summon-spire':
            return { ...effect, healPerTick: jitter(rng, effect.healPerTick), lifetimeTicks: jitter(rng, effect.lifetimeTicks) };
        case 'regen-cut':
            return { ...effect, permille: snap(jitter(rng, effect.permille)), ticks: jitter(rng, effect.ticks) };
        case 'conceal':
            return { ...effect, ticks: jitter(rng, effect.ticks) };
        case 'turret':
            return {
                ...effect,
                damagePerLevel: jitter(rng, effect.damagePerLevel),
                lifetimeTicks: jitter(rng, effect.lifetimeTicks),
                ...(effect.healthPerLevel === undefined ? {} : { healthPerLevel: jitter(rng, effect.healthPerLevel) }),
                ...(effect.deployDistanceUnits === undefined ? {} : { deployDistanceUnits: jitter(rng, effect.deployDistanceUnits) }),
                ...(effect.counterfireDamagePerLevel === undefined ? {} : { counterfireDamagePerLevel: jitter(rng, effect.counterfireDamagePerLevel) }),
            };
        case 'slow':
        case 'weaken':
            return { ...effect, permille: snap(jitter(rng, effect.permille)), ticks: jitter(rng, effect.ticks) };
        case 'interrupt':
        case 'void-ward':
            return { ...effect, ticks: jitter(rng, effect.ticks) };
        case 'generate':
            return {
                ...effect,
                ...(effect.energyPerLevel === undefined ? {} : { energyPerLevel: jitter(rng, effect.energyPerLevel) }),
                ...(effect.massPerLevel === undefined ? {} : { massPerLevel: jitter(rng, effect.massPerLevel) }),
                ...(effect.ambientChromaPerLevel === undefined ? {} : { ambientChromaPerLevel: jitter(rng, effect.ambientChromaPerLevel) }),
                ...(effect.soulPerLevel === undefined ? {} : { soulPerLevel: jitter(rng, effect.soulPerLevel) }),
                ...(effect.chromaticMassPerLevel === undefined ? {} : { chromaticMassPerLevel: jitter(rng, effect.chromaticMassPerLevel) }),
                ticks: jitter(rng, effect.ticks),
            };
        case 'transmute':
            return { ...effect, amountPerLevel: jitter(rng, effect.amountPerLevel), ticks: jitter(rng, effect.ticks) };
        case 'reflect':
            return { ...effect, permille: snap(jitter(rng, effect.permille)), ticks: jitter(rng, effect.ticks) };
        case 'destroy-terrain':
            return { ...effect, radiusUnits: jitter(rng, effect.radiusUnits) };
        case 'cripple':
            return { ...effect, chancePermille: snap(jitter(rng, effect.chancePermille)) };
        case 'retarget':
            return { ...effect, chancePermille: snap(jitter(rng, effect.chancePermille)) };
        case 'sinkhole':
            return { ...effect, radiusUnits: Math.max(1, jitter(rng, effect.radiusUnits)) };
        case 'harvest-chroma':
            return { ...effect, radiusUnits: jitter(rng, effect.radiusUnits), amount: jitter(rng, effect.amount) };
        case 'passive':
            // Copy the nested passive so a colour's adjustments never rewrite the example.
            return {
                ...effect,
                passive: {
                    ...effect.passive,
                    movement: { ...effect.passive.movement },
                    movementInParadox: effect.passive.movementInParadox === null ? null : { ...effect.passive.movementInParadox },
                    ...(effect.passive.teleportReaction ? { teleportReaction: { ...effect.passive.teleportReaction } } : {}),
                    ...(effect.passive.absorb ? { absorb: { ...effect.passive.absorb } } : {}),
                    ...(effect.passive.stalemateGamble ? { stalemateGamble: { ...effect.passive.stalemateGamble } } : {}),
                },
            };
        case 'build-bridge':
            return { ...effect, lengthUnits: jitter(rng, effect.lengthUnits), widthUnits: jitter(rng, effect.widthUnits) };
        case 'build-structure':
            return { ...effect, widthUnits: jitter(rng, effect.widthUnits), heightUnits: jitter(rng, effect.heightUnits) };
        case 'anti-chroma-field':
            return { ...effect, radiusUnits: jitter(rng, effect.radiusUnits), ticks: jitter(rng, effect.ticks) };
        case 'max-health-cut':
            return { ...effect, permille: snap(jitter(rng, effect.permille)) };
        case 'heal-cut':
            return { ...effect, permille: snap(jitter(rng, effect.permille)), ticks: jitter(rng, effect.ticks) };
        default:
            return effect;
    }
}
/** A battle effect of a kind this colour favours. */
/** An effect that needs no target, for a card that resolves before anything can be reached. */
function drawSelfStandingEffect(rng, identity, color, tier) {
    for (let tries = 0; tries < 30; tries++) {
        const effect = drawBattleEffect(rng, identity, color, tier);
        if (SELF_STANDING.has(effect.kind))
            return effect;
        if (effect.kind === 'field' && effect.field.at !== 'target')
            return effect;
        if (effect.kind === 'construct' && effect.construct.at !== 'target')
            return effect;
    }
    return { kind: 'heal', amount: 10 + rng.intBelow(10) };
}
function drawBattleEffect(rng, identity, color, tier) {
    const tierIndex = RARITIES.indexOf(tier);
    const rareKinds = Object.entries(identity.rareEffects).filter(([, weight]) => (weight ?? 0) > 0);
    const useRare = tierIndex >= 2 && rareKinds.length > 0 && rng.chance(RARE_EFFECT_PER_MILLE[tierIndex]);
    const kind = useRare
        ? drawWeighted(rng, Object.fromEntries(rareKinds))
        : drawWeighted(rng, identity.effects);
    switch (kind) {
        case 'damage': {
            const scaleChance = HEALTH_SCALE_PER_MILLE[tierIndex] ?? 0;
            return {
                kind,
                amount: 6 + rng.intBelow(5),
                rangeUnits: rng.pick([20, 30, 40]),
                ...(rng.chance(300) ? { targeting: 'closest' } : {}),
                ...(tierIndex >= 2 && rng.chance(scaleChance) ? { healthPermille: 100 + 50 * rng.intBelow(5) } : {}),
            };
        }
        case 'heal':
            return { kind, amount: 8 + rng.intBelow(7) };
        case 'drain-energy':
            return { kind, permille: 100 + 50 * rng.intBelow(3) };
        case 'drain-mass':
            return { kind, permille: 100 + 50 * rng.intBelow(3), rangeUnits: rng.pick([20, 30, 40]) };
        case 'teleport':
            return {
                kind,
                to: rng.pick(['away-from-target', 'toward-target', 'with-movement', 'behind-target']),
                distanceUnits: 30 + 10 * rng.intBelow(3),
            };
        case 'push':
            return { kind, distanceUnits: 10 + 5 * rng.intBelow(3) };
        case 'mark':
            return { kind, ticks: 20 + 10 * rng.intBelow(3), damageBonusPermille: 200 + 100 * rng.intBelow(3) };
        case 'summon-spire':
            return { kind, healPerTick: 1 + rng.intBelow(3), radiusUnits: 15, lifetimeTicks: 6 * (1 + rng.intBelow(5)) };
        case 'regen-cut':
            return { kind, permille: 200 + 100 * rng.intBelow(3), ticks: 4 * (1 + rng.intBelow(4)) };
        case 'conceal':
            return { kind, ticks: 2 + rng.intBelow(5) };
        case 'invulnerable':
            return { kind, ticks: 2 + rng.intBelow(3) };
        case 'void-ward':
            return { kind, ticks: 6 + 4 * rng.intBelow(4) };
        case 'turret':
            return {
                kind,
                damagePerLevel: 2 + rng.intBelow(4),
                rangeUnits: rng.pick([20, 30, 40]),
                lifetimeTicks: 4 + 2 * rng.intBelow(4),
                healthPerLevel: 10 + 5 * rng.intBelow(3),
                deployDistanceUnits: 5 + 5 * rng.intBelow(3),
                ...(rng.chance(400) ? { counterfireDamagePerLevel: 1 + rng.intBelow(3) } : {}),
            };
        case 'slow':
            return { kind, permille: 200 + 100 * rng.intBelow(3), ticks: 3 + rng.intBelow(4) };
        case 'weaken':
            return { kind, permille: 200 + 100 * rng.intBelow(3), ticks: 3 + rng.intBelow(5) };
        case 'interrupt':
            return { kind, ticks: 1 + rng.intBelow(3) };
        case 'generate': {
            const buildsMass = color === 'blue' || color === 'red';
            const buildsChroma = color === 'blue' || color === 'purple' || color === 'yellow';
            return {
                kind,
                energyPerLevel: 1 + rng.intBelow(3),
                ...(buildsMass ? { massPerLevel: 1 + rng.intBelow(2) } : {}),
                ...(buildsChroma ? { ambientChromaPerLevel: 1 + rng.intBelow(3) } : {}),
                ...(color === 'purple' && rng.chance(250) ? { soulPerLevel: 1 } : {}),
                ...(color === 'blue' && rng.chance(300) ? { chromaticMassPerLevel: 1 } : {}),
                ticks: 3 + 2 * rng.intBelow(3),
            };
        }
        case 'transmute': {
            const pairs = {
                red: [{ from: 'energy', to: 'mass' }],
                orange: [{ from: 'mass', to: 'energy' }],
                blue: [
                    { from: 'mass', to: 'chroma' },
                    { from: 'ambient-chroma', to: 'chroma' },
                    { from: 'mass', to: 'chromatic-mass' },
                ],
                purple: [{ from: 'ambient-chroma', to: 'chroma' }, { from: 'chroma', to: 'mass' }],
                green: [{ from: 'ambient-chroma', to: 'chroma' }],
                yellow: [{ from: 'ambient-chroma', to: 'chroma' }, { from: 'chroma', to: 'energy' }],
            };
            const pair = rng.pick(pairs[color]);
            return { kind, ...pair, amountPerLevel: 2 + rng.intBelow(4), ticks: 3 + 2 * rng.intBelow(3) };
        }
        case 'reflect':
            return { kind, permille: 200 + 100 * rng.intBelow(3), ticks: 3 + rng.intBelow(4) };
        case 'destroy-terrain':
            return { kind, radiusUnits: 5 + 5 * rng.intBelow(4), ...(color === 'green' ? { barrier: true } : {}) };
        case 'cripple':
            return { kind, chancePermille: 200 + 100 * rng.intBelow(3) };
        case 'retarget':
            return { kind, chancePermille: 800 + 50 * rng.intBelow(4) };
        case 'sinkhole':
            // A range of magnitudes gives a range of rarities and costs.
            return { kind, radiusUnits: 1 + rng.intBelow(4) };
        case 'harvest-chroma':
            return { kind, radiusUnits: 10 + 5 * rng.intBelow(3), amount: 2 + rng.intBelow(5) };
        case 'build-bridge':
            return { kind, lengthUnits: 10 + 5 * rng.intBelow(4), widthUnits: 1 + rng.intBelow(3) };
        case 'build-structure':
            return { kind, widthUnits: 1 + rng.intBelow(3), heightUnits: 1 + rng.intBelow(3) };
        case 'anti-chroma-field':
            return { kind, radiusUnits: 5 + 5 * rng.intBelow(4), ticks: 3 + rng.intBelow(5) };
        case 'max-health-cut':
            return { kind, permille: 100 + 50 * rng.intBelow(4), rangeUnits: rng.pick([20, 30, 40]) };
        case 'heal-cut':
            return { kind, permille: 200 + 100 * rng.intBelow(3), ticks: 4 + rng.intBelow(5), rangeUnits: rng.pick([20, 30, 40]) };
        case 'entry':
            // The colour's own entry plan: a large reshaping of the arena before the first tick.
            return { kind, plan: ENTRY_PLAN_OF_COLOR[color] };
        case 'on-entry':
            return { kind };
        case 'raise-terrain':
            return { kind, widthUnits: 3 + 2 * rng.intBelow(2), depthUnits: 2 + rng.intBelow(2) };
        case 'shift-terrain':
            return { kind, widthUnits: 3 + 2 * rng.intBelow(2), lengthUnits: 5 + 5 * rng.intBelow(2), depthUnits: 3 + rng.intBelow(3) };
        case 'field': {
            const radiusUnits = 5 + 3 * rng.intBelow(4);
            const ticks = 3 + rng.intBelow(4);
            const mode = rng.intBelow(3);
            return {
                kind,
                field: {
                    tag: 'generated',
                    radiusUnits,
                    ticks,
                    ...(mode === 0 ? { slowPermille: 200 + 100 * rng.intBelow(3) } : {}),
                    ...(mode === 1 ? { damagePerTickPerLevel: 2 + rng.intBelow(3) } : {}),
                    ...(mode === 2 ? { antiHealPermille: 200 + 100 * rng.intBelow(4) } : {}),
                    ownerImmune: true,
                },
            };
        }
        case 'reality-patch':
            return {
                kind,
                radiusUnits: 6 + 2 * rng.intBelow(4),
                ticks: 3 + rng.intBelow(2),
                rangeUnits: rng.pick([20, 30, 40]),
                selfHarmChancePermille: 150,
                selfHarmPerLevel: 2 + rng.intBelow(3),
            };
        case 'construct': {
            const mode = rng.intBelow(3);
            const construct = {
                tag: 'generated-construct',
                healthPerLevel: 8 + 4 * rng.intBelow(4),
                lifetimeTicks: 8 + 4 * rng.intBelow(5),
                ...(rng.chance(300) ? { resistancePermille: 200 + 100 * rng.intBelow(3) } : {}),
                ...(mode === 0 ? { pulse: { damagePerLevel: 2 + rng.intBelow(3), radiusUnits: 8 + 4 * rng.intBelow(3), everyTicks: 2 + rng.intBelow(2) } } : {}),
                ...(mode === 1 ? { contact: { damagePerLevel: 2 + rng.intBelow(3), radiusUnits: 5 + 2 * rng.intBelow(3) } } : {}),
                ...(mode === 2 ? { healOwnerPerTick: 1 + rng.intBelow(3), healOwnerRadiusUnits: 10 + 5 * rng.intBelow(3) } : {}),
            };
            return { kind, construct };
        }
        case 'paradox-strike':
            return { kind, exposurePermille: 300 + 100 * rng.intBelow(5), rangeUnits: rng.pick([20, 30, 40]) };
        case 'vulnerability-strike':
            return { kind, poolPermille: 300 + 100 * rng.intBelow(5), rangeUnits: rng.pick([20, 30, 40]) };
        case 'flaw-strike':
            return { kind, rangeUnits: rng.pick([20, 30, 40]) };
        case 'vulnerability-scan':
            return { kind, healthPermille: 100, damageBonusPermille: 10 + 10 * rng.intBelow(3), reportTicks: 10, rangeUnits: rng.pick([20, 30, 40]) };
        case 'add-marker':
            return {
                kind,
                name: 'exposed',
                stacks: 1,
                ticks: 3 + rng.intBelow(3),
                maxStacks: 3,
                damageTakenBonusPermille: 100 + 50 * rng.intBelow(3),
                rangeUnits: rng.pick([20, 30, 40]),
            };
        case 'lockdown':
            return { kind, ticks: 1 + rng.intBelow(2), rangeUnits: rng.pick([20, 30, 40]) };
        case 'speed-damage':
            return { kind, multiplierPermille: 500 + 250 * rng.intBelow(5), from: 'caster', rangeUnits: rng.pick([20, 30, 40]) };
        case 'teleport-random':
            return { kind, radiusUnits: 10 + 5 * rng.intBelow(4), ...(rng.chance(300) ? { hideTicks: 1 } : {}) };
        case 'key-increment':
            return { kind, amount: 10, damageFromKey: true, includeSelf: rng.chance(300) };
        case 'key-halve':
            return { kind, radiusUnits: 10 + 5 * rng.intBelow(3), steal: rng.chance(500) };
        case 'prune-mark':
            return { kind, ticks: 3 + rng.intBelow(4), rangeUnits: rng.pick([20, 30, 40]), energyPerLevel: 3 + rng.intBelow(3) };
        case 'copy-passives':
            return { kind, rangeUnits: rng.pick([20, 30, 40]) };
        case 'card-hook':
            return { kind, hook: 'token', label: 'Created card', ticks: 10 };
        case 'resistance-damage':
            return { kind, multiplierPercent: 100 + 50 * rng.intBelow(5), rangeUnits: rng.pick([20, 30, 40]) };
        case 'max-cut-strike':
            return { kind, multiplierPercent: 100 + 50 * rng.intBelow(5), rangeUnits: rng.pick([20, 30, 40]) };
        case 'unyielding':
            return { kind };
        case 'analyze':
            return { kind, ticks: 3 + rng.intBelow(3), rangeUnits: rng.pick([20, 30, 40]) };
        case 'tower-shuffle':
            return { kind, boostPermille: 300, boostTicks: 5 };
        case 'recall-shards':
            return { kind, rangeUnits: 50 };
        case 'passive': {
            const bonusChance = PASSIVE_DAMAGE_PER_MILLE[tierIndex] ?? 0;
            return {
                kind,
                passive: {
                    movement: drawMovement(rng),
                    movementInParadox: null,
                    upkeepHealthInParadox: 0,
                    speedBonusPermilleInParadox: 0,
                    ...(rng.chance(250) ? { maxEnergyBonus: 5 * (1 + rng.intBelow(3)) } : {}),
                    ...(rng.chance(200) ? { maxHealthBonus: 10 * (1 + rng.intBelow(3)) } : {}),
                    ...(tierIndex >= 2 && rng.chance(bonusChance) ? { damageBonusPermille: 50 + 25 * rng.intBelow(5) } : {}),
                    ...((color === 'orange' || color === 'yellow') && rng.chance(350) ? { wrapAround: true } : {}),
                },
            };
        }
        default:
            return { kind: 'damage', amount: 8, rangeUnits: 30 };
    }
}
function drawMovement(rng) {
    // Generated passives keep the fighter moving. A static hold would override
    // the fighter's base movement whenever it sits later in the loadout, which
    // left movement-focused fighters like Yellow standing still all battle.
    const kind = rng.pick(['approach', 'orbit', 'retreat']);
    const preferredRangeUnits = 10 + 5 * rng.intBelow(4);
    return { kind, preferredRangeUnits };
}
/** One structural cost of a kind. */
function drawCost(rng, kind, tier) {
    const level = ENTRY_LEVEL[tier];
    switch (kind) {
        case 'lost': {
            const roll = rng.intBelow(10);
            return { kind, scope: roll < 6 ? 'duel' : roll < 9 ? 'match' : 'beyond' };
        }
        case 'sacrifice':
            return { kind, lasting: rng.chance(300) };
        case 'unlock-level': {
            const locked = Math.max(2, level - rng.intBelow(2));
            // Sometimes the whole card waits, as the notes' advanced examples do. The
            // designer wants powerful cards that can only be used after investment or
            // loss, so the rarer the card, the more often the whole card waits.
            return rng.chance(WHOLE_WAIT_PER_MILLE[RARITIES.indexOf(tier)]) ? { kind, level: locked, all: true } : { kind, level: locked };
        }
        case 'weak-until-level':
            return { kind, level: Math.max(2, level + rng.intBelow(2)), permille: 600 + 50 * rng.intBelow(4) };
        case 'bench-slots':
            return { kind, slots: 1 };
        case 'ambient-chroma':
            return { kind, amount: 5 * (1 + rng.intBelow(2 + ENTRY_LEVEL[tier])) };
        case 'chromatic-mass':
        case 'soul':
            return { kind, amount: 1 };
        default:
            return { kind };
    }
}
/** An effect that acts after the battle, of a kind this colour favours. */
function drawAfterBattleEffect(rng, identity, tier) {
    const kind = drawWeighted(rng, identity.afterBattle);
    const step = RARITIES.indexOf(tier);
    switch (kind) {
        case 'lose-life':
            return { kind, target: rng.chance(900) ? 'loser' : 'winner' };
        case 'money':
            return { kind, target: 'loser', amount: 20 + 10 * step };
        case 'unit':
            return { kind, target: 'loser', mode: rng.chance(500) ? 'take' : 'destroy' };
        case 'tower':
            return { kind, target: rng.chance(500) ? 'loser' : 'winner', mode: rng.chance(500) ? 'descend' : 'shield' };
        case 'stats':
            return {
                kind,
                target: rng.chance(500) ? 'winner' : 'loser',
                maxHealth: (10 + 5 * step) * (rng.chance(500) ? 1 : -1),
                maxEnergy: rng.chance(500) ? 5 * (1 + step) : 0,
            };
        default:
            return { kind: 'lose-life', target: 'loser' };
    }
}
function drawWeighted(rng, weights) {
    const entries = Object.entries(weights).filter(([, weight]) => weight > 0);
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let r = rng.intBelow(total);
    for (const [key, weight] of entries) {
        r -= weight;
        if (r < 0)
            return key;
    }
    return (entries[0]?.[0]) ?? '';
}
/**
 * Bring the card's costs and effects into balance.
 *
 * Its other costs and its rarity pay for part of what the card is worth. A
 * card worth more than energy can pay for carries further costs that pay for
 * the rest. What is left, the resource costs pay for: the centre's own
 * resources in proportion, and energy for the remainder.
 */
function balance(rng, identity, effects, costs, tier, centre) {
    const level = ENTRY_LEVEL[tier];
    const scales = totalScale(centre.repeats?.scalesPermille);
    const mid = RARITY_MID[tier];
    /** What the effects are worth beyond the costs that are not resources, and beyond the rarity. */
    const beyond = () => power(effects, level, scales) - paid(costs.filter((cost) => !isResourceCost(cost)), level) - mid;
    const paying = biasByIdentity(PAYING_COSTS, identity);
    for (let guard = 0; guard < 8 && beyond() > ENERGY_PAYS; guard++) {
        costs.push(drawPayingCost(rng, paying, tier, beyond() - ENERGY_PAYS));
    }
    const target = beyond();
    // The other costs already pay for the card: keep the resources its family
    // carries instead of stripping the colour's material identity.
    if (target <= 0)
        return;
    const resource = costs.filter(isResourceCost);
    for (let i = costs.length - 1; i >= 0; i--) {
        if (isResourceCost(costs[i]))
            costs.splice(i, 1);
    }
    const current = paid(resource, level);
    // A centre with no price in resources keeps none as long as its rarity can pay for the card.
    if (current === 0 && target <= RARITY_PAYS[tier] - mid)
        return;
    // The centre's other resources keep their share, within a third and three times.
    const factor = current > 0 ? Math.max(333, Math.min(3000, Math.floor((target * 1000) / current))) : 1000;
    const kept = resource
        .filter((cost) => cost.kind !== 'energy')
        .map((cost) => ({ kind: cost.kind, amount: Math.max(1, divRound(cost.amount * factor, 1000)) }));
    let rest = target - paid(kept, level);
    costs.push(...kept);
    const tierIndex = RARITIES.indexOf(tier);
    for (const flavor of RESOURCE_FLAVOR[centre.color]) {
        if (tierIndex < flavor.fromTier || !rng.chance(flavor.chance))
            continue;
        const budget = Math.floor((rest * flavor.share) / 1000);
        const unit = Math.max(1, costPoints({ kind: flavor.kind, amount: 1 }, level));
        let amount = Math.min(MATERIAL_CAP[flavor.kind] ?? 1, Math.floor(budget / unit));
        while (amount > 0 && costPoints({ kind: flavor.kind, amount }, level) > rest)
            amount--;
        if (amount <= 0)
            continue;
        const cost = { kind: flavor.kind, amount };
        costs.push(cost);
        rest -= costPoints(cost, level);
    }
    if (rest > 0) {
        // Energy stays on multiples of five, and never rises past what a fighter can gather.
        const energy = Math.min(MOST_ENERGY, 5 * ceilDiv(ceilDiv(rest * 5, 3), 5));
        costs.push({ kind: 'energy', amount: energy });
    }
}
/**
 * Bring a card's copied centre down to the tier it is offered in, when the
 * centre is much stronger than that tier. Effects and resource costs are scaled
 * by the same factor, so the card keeps its shape.
 */
function fitToTier(effects, costs, budget, level, scales) {
    const ceiling = Math.floor((budget * 13) / 10);
    const worth = power(effects, level, scales);
    if (worth <= ceiling)
        return;
    const factor = Math.floor((ceiling * 1000) / worth);
    for (let i = 0; i < effects.length; i++)
        effects[i] = scaleEffect(effects[i], factor);
    for (const cost of costs)
        scaleResourceCost(cost, factor);
}
function scaleEffect(effect, factor) {
    const perLevel = (n) => Math.max(1, Math.floor(((n ?? 0) * factor) / 1000));
    const ticks = (n) => Math.max(1, Math.floor((n * factor) / 1000));
    const permille = (n) => Math.max(10, 10 * Math.floor((n * factor) / 10_000));
    switch (effect.kind) {
        case 'damage':
            return { ...effect, amount: perLevel(effect.amount), ...(effect.healthPermille === undefined ? {} : { healthPermille: permille(effect.healthPermille) }) };
        case 'heal':
            return { ...effect, amount: perLevel(effect.amount) };
        case 'drain-energy':
        case 'drain-mass':
            return { ...effect, permille: permille(effect.permille) };
        case 'teleport':
        case 'push':
            return { ...effect, distanceUnits: Math.max(1, Math.floor((effect.distanceUnits * factor) / 1000)) };
        case 'mark':
            return { ...effect, damageBonusPermille: permille(effect.damageBonusPermille) };
        case 'summon-spire':
            return { ...effect, healPerTick: perLevel(effect.healPerTick) };
        case 'regen-cut':
            return { ...effect, permille: permille(effect.permille) };
        case 'conceal':
            return { ...effect, ticks: ticks(effect.ticks) };
        case 'turret':
            return {
                ...effect,
                damagePerLevel: perLevel(effect.damagePerLevel),
                ...(effect.burstDamagePerLevel === undefined ? {} : { burstDamagePerLevel: perLevel(effect.burstDamagePerLevel) }),
                ...(effect.healthPerLevel === undefined ? {} : { healthPerLevel: perLevel(effect.healthPerLevel) }),
                ...(effect.counterfireDamagePerLevel === undefined ? {} : { counterfireDamagePerLevel: perLevel(effect.counterfireDamagePerLevel) }),
                ...(effect.deployDistanceUnits === undefined ? {} : { deployDistanceUnits: Math.max(1, Math.floor((effect.deployDistanceUnits * factor) / 1000)) }),
            };
        case 'slow':
        case 'weaken':
        case 'reflect':
            return { ...effect, permille: permille(effect.permille) };
        case 'interrupt':
        case 'void-ward':
            return { ...effect, ticks: ticks(effect.ticks) };
        case 'generate':
            return {
                ...effect,
                ...(effect.energyPerLevel === undefined ? {} : { energyPerLevel: perLevel(effect.energyPerLevel) }),
                ...(effect.massPerLevel === undefined ? {} : { massPerLevel: perLevel(effect.massPerLevel) }),
                ...(effect.ambientChromaPerLevel === undefined ? {} : { ambientChromaPerLevel: perLevel(effect.ambientChromaPerLevel) }),
                ...(effect.soulPerLevel === undefined ? {} : { soulPerLevel: perLevel(effect.soulPerLevel) }),
                ...(effect.chromaticMassPerLevel === undefined ? {} : { chromaticMassPerLevel: perLevel(effect.chromaticMassPerLevel) }),
            };
        case 'transmute':
            return { ...effect, amountPerLevel: perLevel(effect.amountPerLevel) };
        case 'money':
            return { ...effect, amount: Math.max(1, Math.floor((effect.amount * factor) / 1000)) };
        case 'stats':
            return { ...effect, maxHealth: Math.floor((effect.maxHealth * factor) / 1000), maxEnergy: Math.floor((effect.maxEnergy * factor) / 1000) };
        case 'destroy-terrain':
            return { ...effect, radiusUnits: Math.max(1, Math.floor((effect.radiusUnits * factor) / 1000)) };
        case 'cripple':
            return { ...effect, chancePermille: Math.min(900, Math.floor((effect.chancePermille * factor) / 1000)) };
        case 'retarget':
            return { ...effect, chancePermille: Math.min(900, Math.floor((effect.chancePermille * factor) / 1000)) };
        case 'sinkhole':
            return { ...effect, radiusUnits: Math.max(1, Math.floor((effect.radiusUnits * factor) / 1000)) };
        case 'harvest-chroma':
            return { ...effect, radiusUnits: Math.max(1, Math.floor((effect.radiusUnits * factor) / 1000)), amount: perLevel(effect.amount) };
        case 'build-bridge':
            return { ...effect, lengthUnits: Math.max(1, Math.floor((effect.lengthUnits * factor) / 1000)), widthUnits: Math.max(1, Math.floor((effect.widthUnits * factor) / 1000)) };
        case 'build-structure':
            return { ...effect, widthUnits: Math.max(1, Math.floor((effect.widthUnits * factor) / 1000)), heightUnits: Math.max(1, Math.floor((effect.heightUnits * factor) / 1000)) };
        case 'anti-chroma-field':
            return { ...effect, radiusUnits: Math.max(1, Math.floor((effect.radiusUnits * factor) / 1000)), ticks: Math.max(1, Math.floor((effect.ticks * factor) / 1000)) };
        case 'max-health-cut':
            return { ...effect, permille: permille(effect.permille) };
        case 'heal-cut':
            return { ...effect, permille: permille(effect.permille), ticks: ticks(effect.ticks) };
        case 'field': {
            const f = { ...effect.field, radiusUnits: Math.max(1, Math.floor((effect.field.radiusUnits * factor) / 1000)) };
            if (f.damagePerTickPerLevel !== undefined)
                f.damagePerTickPerLevel = perLevel(f.damagePerTickPerLevel);
            if (f.damageOnEnterPerLevel !== undefined)
                f.damageOnEnterPerLevel = perLevel(f.damageOnEnterPerLevel);
            return { ...effect, field: f };
        }
        case 'construct': {
            const c = { ...effect.construct, healthPerLevel: perLevel(effect.construct.healthPerLevel) };
            if (c.pulse)
                c.pulse = { ...c.pulse, damagePerLevel: perLevel(c.pulse.damagePerLevel) };
            if (c.contact)
                c.contact = { ...c.contact, damagePerLevel: perLevel(c.contact.damagePerLevel) };
            if (c.cannon)
                c.cannon = { ...c.cannon, damagePerLevel: perLevel(c.cannon.damagePerLevel) };
            return { ...effect, construct: c };
        }
        case 'paradox-strike':
        case 'vulnerability-strike':
            return { ...effect, ...(effect.kind === 'paradox-strike' ? { exposurePermille: permille(effect.exposurePermille) } : { poolPermille: permille(effect.poolPermille) }) };
        case 'vulnerability-scan':
            return { ...effect, healthPermille: permille(effect.healthPermille), damageBonusPermille: permille(effect.damageBonusPermille) };
        case 'speed-damage':
            return { ...effect, multiplierPermille: permille(effect.multiplierPermille) };
        default:
            return effect;
    }
}
function scaleResourceCost(cost, factor) {
    switch (cost.kind) {
        case 'energy':
            cost.amount = Math.max(5, 5 * Math.floor((cost.amount * factor) / 5000));
            break;
        case 'mass':
        case 'soul':
        case 'chromatic-mass':
        case 'ambient-chroma':
            cost.amount = Math.max(1, Math.floor((cost.amount * factor) / 1000));
            break;
        default:
            break;
    }
}
/** Keep a colour's attacks at the range its archetype describes. */
function fitRange(effects, color) {
    const band = RANGE_BY_COLOR[color];
    const ranged = new Set(['damage', 'drain-energy', 'drain-mass', 'push', 'mark', 'regen-cut', 'slow', 'weaken', 'turret', 'max-health-cut', 'heal-cut', 'paradox-strike', 'vulnerability-strike', 'flaw-strike', 'vulnerability-scan', 'add-marker', 'lockdown', 'speed-damage', 'prune-mark', 'copy-passives', 'key-increment', 'reality-patch', 'resistance-damage', 'max-cut-strike', 'analyze']);
    for (const effect of effects) {
        if (!ranged.has(effect.kind))
            continue;
        const value = effect.rangeUnits ?? band.max;
        effect.rangeUnits = Math.max(band.min, Math.min(band.max, value));
    }
}
/** Keep generated material costs inside what a standard fighter can hold. */
function capMaterialCosts(costs) {
    for (const cost of costs) {
        const cap = MATERIAL_CAP[cost.kind];
        if (cap === undefined)
            continue;
        if ('amount' in cost && cost.amount > cap)
            cost.amount = cap;
    }
}
/** What a cost adds to the energy a fighter must gather to play the card. */
function battleEnergy(cost) {
    switch (cost.kind) {
        case 'energy':
            return cost.amount;
        default:
            return 0;
    }
}
/**
 * Hold a generated card to what a fighter can gather. The notes' higher-rarity
 * examples are endgame cards, and a family near one would otherwise inherit a
 * price no duel can pay. Resource costs are scaled down together, and any
 * remainder is shaved from energy and then from Soul and Chromatic Mass.
 */
function fitBattleCosts(costs) {
    const total = () => costs.reduce((sum, cost) => sum + battleEnergy(cost), 0);
    if (total() <= MOST_ENERGY)
        return;
    const factor = Math.floor((MOST_ENERGY * 1000) / total());
    for (const cost of costs) {
        switch (cost.kind) {
            case 'energy':
                // Energy stays on multiples of five.
                cost.amount = Math.max(5, 5 * Math.floor((cost.amount * factor) / 5000));
                break;
            case 'mass':
                cost.amount = Math.max(1, divRound(cost.amount * factor, 1000));
                break;
            case 'soul':
            case 'chromatic-mass':
                cost.amount = Math.floor((cost.amount * factor) / 1000);
                break;
            default:
                break;
        }
    }
    for (let guard = 0; guard < 40 && total() > MOST_ENERGY; guard++) {
        const energy = costs.find((cost) => cost.kind === 'energy' && cost.amount > 0);
        if (energy && energy.kind === 'energy') {
            energy.amount = energy.amount > 5 ? energy.amount - 5 : 0;
        }
        else {
            const special = costs.find((cost) => (cost.kind === 'soul' || cost.kind === 'chromatic-mass') && cost.amount > 0);
            if (special && (special.kind === 'soul' || special.kind === 'chromatic-mass'))
                special.amount = 0;
            else
                break;
        }
    }
    for (let i = costs.length - 1; i >= 0; i--) {
        const cost = costs[i];
        if ((cost.kind === 'energy' || cost.kind === 'soul' || cost.kind === 'chromatic-mass') && cost.amount <= 0)
            costs.splice(i, 1);
    }
}
/**
 * Combine effects of the same kind, so that a card reads as one thing done
 * once. Two blows are one harder blow, two pushes one longer push, and of two
 * marks or two cuts the stronger stands.
 */
function mergeEffects(effects) {
    for (let i = 0; i < effects.length; i++) {
        for (let j = effects.length - 1; j > i; j--) {
            const first = effects[i];
            const other = effects[j];
            const sameWay = (first.kind !== 'teleport' || first.to === other.to) &&
                (first.kind !== 'transmute' ||
                    (first.from === other.from && first.to === other.to));
            if (other.kind !== first.kind || !sameWay)
                continue;
            effects[i] = combine(first, other);
            effects.splice(j, 1);
        }
    }
}
/** Two conversions of the same resources are one, longer one. */
function firstTransmute(a, b) {
    const other = b;
    if (other.from !== a.from || other.to !== a.to)
        return a;
    return { ...a, amountPerLevel: a.amountPerLevel + (other.amountPerLevel ?? 0), ticks: Math.max(a.ticks, other.ticks ?? 0) };
}
function combine(a, b) {
    const other = b;
    switch (a.kind) {
        case 'damage':
            return {
                ...a,
                amount: a.amount + (other.amount ?? 0),
                rangeUnits: Math.max(a.rangeUnits ?? 30, other.rangeUnits ?? 30),
                ...(a.healthPermille === undefined && other.healthPermille === undefined
                    ? {}
                    : { healthPermille: Math.max(a.healthPermille ?? 0, other.healthPermille ?? 0) }),
            };
        case 'heal':
            return { ...a, amount: a.amount + (other.amount ?? 0) };
        case 'push':
            return { ...a, distanceUnits: a.distanceUnits + (other.distanceUnits ?? 0) };
        case 'teleport':
            return { ...a, distanceUnits: Math.max(a.distanceUnits, other.distanceUnits ?? 0) };
        case 'conceal':
            return { ...a, ticks: Math.max(a.ticks, other.ticks ?? 0) };
        case 'mark':
            return { ...a, ticks: Math.max(a.ticks, other.ticks ?? 0), damageBonusPermille: Math.max(a.damageBonusPermille, other.damageBonusPermille ?? 0) };
        case 'drain-energy':
        case 'drain-mass':
            return { ...a, permille: Math.max(a.permille, other.permille ?? 0) };
        case 'regen-cut':
        case 'slow':
        case 'weaken':
        case 'reflect':
            return { ...a, permille: Math.max(a.permille, other.permille ?? 0), ticks: Math.max(a.ticks, other.ticks ?? 0) };
        case 'interrupt':
        case 'void-ward':
            return { ...a, ticks: Math.max(a.ticks, other.ticks ?? 0) };
        case 'generate':
            return {
                ...a,
                energyPerLevel: (a.energyPerLevel ?? 0) + (other.energyPerLevel ?? 0),
                massPerLevel: (a.massPerLevel ?? 0) + (other.massPerLevel ?? 0),
                ambientChromaPerLevel: (a.ambientChromaPerLevel ?? 0) + (other.ambientChromaPerLevel ?? 0),
                soulPerLevel: (a.soulPerLevel ?? 0) + (other.soulPerLevel ?? 0),
                chromaticMassPerLevel: (a.chromaticMassPerLevel ?? 0) + (other.chromaticMassPerLevel ?? 0),
                ticks: Math.max(a.ticks, other.ticks ?? 0),
            };
        case 'transmute':
            return firstTransmute(a, b);
        case 'destroy-terrain':
            return { ...a, radiusUnits: Math.max(a.radiusUnits, other.radiusUnits ?? 0) };
        case 'cripple':
        case 'retarget':
            return { ...a, chancePermille: Math.min(900, a.chancePermille + Math.floor((other.chancePermille ?? 0) / 2)) };
        case 'sinkhole':
            return { ...a, radiusUnits: Math.max(a.radiusUnits, other.radiusUnits ?? 0) };
        case 'harvest-chroma':
            return { ...a, radiusUnits: Math.max(a.radiusUnits, other.radiusUnits ?? 0), amount: Math.max(a.amount, other.amount ?? 0) };
        case 'build-bridge':
            return { ...a, lengthUnits: Math.max(a.lengthUnits, other.lengthUnits ?? 0), widthUnits: Math.max(a.widthUnits, other.widthUnits ?? 0) };
        case 'build-structure':
            return { ...a, widthUnits: Math.max(a.widthUnits, other.widthUnits ?? 0), heightUnits: Math.max(a.heightUnits, other.heightUnits ?? 0) };
        case 'anti-chroma-field':
            return { ...a, radiusUnits: Math.max(a.radiusUnits, other.radiusUnits ?? 0), ticks: Math.max(a.ticks, other.ticks ?? 0) };
        case 'max-health-cut':
            return { ...a, permille: Math.max(a.permille, other.permille ?? 0) };
        case 'heal-cut':
            return { ...a, permille: Math.max(a.permille, other.permille ?? 0), ticks: Math.max(a.ticks, other.ticks ?? 0) };
        default:
            // One spire, one passive, and one of each effect after the battle.
            return a;
    }
}
/** Shares are kept in whole percent. */
function snap(permille) {
    return Math.max(10, 10 * Math.floor(permille / 10));
}
/** Combine costs of the same kind, so that a card never lists one twice. */
function mergeCosts(costs) {
    for (let i = 0; i < costs.length; i++) {
        const first = costs[i];
        for (let j = costs.length - 1; j > i; j--) {
            const other = costs[j];
            if (other.kind !== first.kind)
                continue;
            costs[i] = merge(first, other);
            costs.splice(j, 1);
        }
    }
}
function merge(a, b) {
    switch (a.kind) {
        case 'energy':
        case 'mass':
        case 'soul':
        case 'chromatic-mass':
        case 'ambient-chroma':
            return { kind: a.kind, amount: a.amount + b.amount };
        case 'cooldown':
            return { kind: a.kind, ticks: Math.max(a.ticks, b.ticks) };
        case 'lead-time':
            return { kind: a.kind, ticks: Math.max(a.ticks, b.ticks) };
        case 'bench-slots':
            return { kind: a.kind, slots: a.slots + b.slots };
        case 'lost': {
            const rank = { duel: 0, match: 1, beyond: 2 };
            return rank[a.scope] >= rank[b.scope] ? a : b;
        }
        case 'unlock-level': {
            const merged = { kind: a.kind, level: Math.max(a.level, b.level) };
            return a.all === true || b.all === true ? { ...merged, all: true } : merged;
        }
        case 'weak-until-level':
            return { kind: a.kind, level: Math.max(a.level, b.level), permille: Math.min(a.permille, b.permille) };
        case 'sacrifice':
            return { kind: a.kind, lasting: a.lasting || b.lasting };
        default:
            return a;
    }
}
/** Divide and round up, using whole numbers only. */
function ceilDiv(n, d) {
    return Math.floor((n + d - 1) / d);
}
/** Divide and round to the nearest whole number, using whole numbers only. */
function divRound(n, d) {
    return Math.floor((2 * n + d) / (2 * d));
}
/** A name for a generated card. It is never the name of an example, so that a player can tell them apart. */
function nameOf(rng, identity, effects, rarity, examples) {
    const main = effects[0]?.kind ?? 'damage';
    const nouns = NOUNS[main] ?? ['Card'];
    const taken = new Set(examples.map((example) => example.name));
    const tierWord = TIER_WORD[RARITIES.indexOf(rarity)] ?? '';
    for (let attempt = 0; attempt < 8; attempt++) {
        const noun = rng.pick(nouns);
        const words = identity.words.filter((word) => !word.startsWith(noun) && !noun.startsWith(word));
        const name = `${tierWord}${rng.pick(words.length > 0 ? words : identity.words)} ${noun}`;
        if (!taken.has(name))
            return name;
    }
    return `${tierWord}${rng.pick(identity.words)} ${rng.pick(nouns)} ${rng.pick(identity.words)}`;
}
