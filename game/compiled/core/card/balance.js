import { RARITIES } from '../types.js';
/**
 * The weights that balance a card. Every effect is worth a number of points
 * and every cost pays a number of points, at the card's level. A balanced card
 * has its costs pay about what its effects are worth.
 *
 * The example cards set these weights. `test/card.test.ts` checks that each
 * example the temporal battle can express comes out with the rarity the notes
 * give it. The numbers are the agent's first calibration and will move.
 */
/**
 * The level at which a card of each rarity is weighed. These are the levels
 * at which the notes let cards of each rarity be played.
 */
export const ENTRY_LEVEL = {
    foundational: 1,
    advanced: 2,
    mastery: 4,
    unique: 6,
    legendary: 8,
    mythical: 10,
};
/**
 * How many points of effect a rarity pays for, over and above the other costs.
 * A card whose effects exceed its other costs by a number in a rarity's band
 * has that rarity.
 */
export const RARITY_PAYS = {
    foundational: 5,
    advanced: 60,
    mastery: 220,
    unique: 900,
    legendary: 1_400,
    mythical: 1_000_000_000,
};
/** Where in its band a generated card of each rarity is aimed. */
export const RARITY_MID = {
    foundational: 2,
    advanced: 30,
    mastery: 120,
    unique: 600,
    legendary: 1_000,
    mythical: 20_000,
};
/** The rarity that pays for a residual: what the effects are worth beyond the other costs. */
export function rarityPaying(residual) {
    for (const rarity of RARITIES) {
        if (residual <= RARITY_PAYS[rarity])
            return rarity;
    }
    return 'mythical';
}
/** What one cost pays for, in points, at a card's level. */
export function costPoints(cost, level) {
    switch (cost.kind) {
        case 'energy':
            return Math.floor((cost.amount * 3) / 5);
        case 'mass':
            return Math.floor((cost.amount * 3) / 2);
        case 'soul':
            // Soul is the highest tier cost barring Life.
            return cost.amount * 55;
        case 'chromatic-mass':
            return cost.amount * 40;
        case 'ambient-chroma':
            return cost.amount;
        case 'cooldown':
            return cost.ticks;
        case 'lead-time':
            return Math.floor((cost.ticks * 3) / 10);
        case 'lost':
            // The further a card is lost for, the more it costs.
            return cost.scope === 'duel' ? 14 : cost.scope === 'match' ? 18 : 22;
        case 'life':
            return 80;
        case 'bench-slots':
            return cost.slots * 8;
        case 'sacrifice':
            return cost.lasting ? 30 : 20;
        case 'unlock-level':
            return Math.max(0, cost.level - 1) * (cost.all === true ? 3 : 2);
        case 'weak-until-level':
            return Math.floor((Math.max(0, cost.level - 1) * cost.permille * 2) / 1000);
        default:
            return 0;
    }
}
/** The costs that are paid by adjusting the card's price in resources. */
export function isResourceCost(cost) {
    return cost.kind === 'energy' || cost.kind === 'mass' || cost.kind === 'soul' || cost.kind === 'chromatic-mass';
}
/** What one effect is worth, in points, at a card's level. */
export function effectPoints(effect, level) {
    switch (effect.kind) {
        case 'damage':
            // A blow that strikes again on later ticks is worth each of its blows.
            // A finisher that scales with permanent destruction is worth a little more.
            return (effect.amount * level * (1 + (effect.overTicks ?? 0)) +
                reach(effect.rangeUnits) +
                Math.floor((effect.destructionScalePermille ?? 0) / 200) +
                Math.floor((effect.healthPermille ?? 0) * 3 / 10) +
                Math.floor((effect.farBonusPermille ?? 0) / 200) +
                Math.floor(((effect.markerDamagePerLevel ?? 0) * level) / 2) +
                Math.floor(((effect.vsConstructsPermille ?? 1000) - 1000) / 200));
        case 'heal':
            return Math.floor((effect.amount * level * 4) / 5);
        case 'drain-energy':
            // A share of what a fighter typically has to spend.
            return Math.floor((effect.permille * 36) / 1000) + reach(effect.rangeUnits);
        case 'drain-mass':
            // Mass is scarcer than energy, so destroying it is worth a little more.
            return Math.floor((effect.permille * 45) / 1000) + reach(effect.rangeUnits);
        case 'teleport':
            return 2 + Math.floor(effect.distanceUnits / 10);
        case 'push':
            return Math.floor(effect.distanceUnits / 2);
        case 'mark':
            return Math.floor((effect.damageBonusPermille * effect.ticks) / 500) + reach(effect.rangeUnits);
        case 'summon-spire': {
            const guard = Math.floor((effect.guardPermille ?? 0) / 100);
            const death = (effect.deathHeal ?? 0) * level * 2;
            const scaffold = effect.ephemeral === true ? 2 : 0;
            const pulse = Math.floor(((effect.damagePerTick ?? 0) * level * effect.lifetimeTicks) / 2);
            return guard + death + scaffold + pulse + Math.floor((effect.healPerTick * level * effect.lifetimeTicks * 2) / 5);
        }
        case 'regen-cut':
            return Math.floor((effect.permille * effect.ticks * 3) / 5000);
        case 'conceal':
            return effect.ticks;
        case 'turret': {
            // A turret fires at most once a tick, and is worth less than a blow that lands at once.
            const shots = Math.min(effect.lifetimeTicks, effect.hitsBeforeBurst ?? effect.lifetimeTicks);
            const health = Math.floor(((effect.healthPerLevel ?? 20) * level) / 20);
            return Math.floor((effect.damagePerLevel * shots * level) / 3) + Math.floor(((effect.burstDamagePerLevel ?? 0) * level) / 3) + health;
        }
        case 'slow':
            return Math.floor((effect.permille * effect.ticks) / 500);
        case 'weaken':
            return Math.floor((effect.permille * effect.ticks) / 400);
        case 'interrupt':
            return effect.ticks * 6;
        case 'generate': {
            const ticks = effect.ticks;
            return (Math.floor(((effect.energyPerLevel ?? 0) * level * ticks * 3) / 5) +
                Math.floor(((effect.massPerLevel ?? 0) * level * ticks * 3) / 2) +
                Math.floor(((effect.ambientChromaPerLevel ?? 0) * level * ticks) / 10) +
                Math.floor(((effect.soulPerLevel ?? 0) * level * ticks * 55)) +
                Math.floor(((effect.chromaticMassPerLevel ?? 0) * level * ticks * 40)));
        }
        case 'reflect':
            return Math.floor((effect.permille * effect.ticks) / 300);
        case 'destroy-terrain':
            return effect.radiusUnits * 2 + (effect.randomCells === undefined ? 0 : Math.floor(effect.randomCells / 2));
        case 'cripple':
            // Disabling one card for the battle is worth a share of that card.
            return Math.floor(effect.chancePermille / 100);
        case 'retarget':
            // Bouncing an in-flight card is worth a share of that card's swing.
            return 2 + Math.floor(effect.chancePermille / 100);
        case 'sinkhole':
            // A full-height shaft removes a column of the arena and drops the target.
            return 4 + effect.radiusUnits * 6;
        case 'harvest-chroma':
            return effect.amount * 2;
        case 'build-bridge':
            return effect.lengthUnits * effect.widthUnits * 2;
        case 'build-structure':
            return effect.widthUnits * effect.widthUnits * effect.heightUnits * 2;
        case 'anti-chroma-field':
            return Math.floor((effect.radiusUnits * effect.ticks) / 5);
        case 'invulnerable':
            return effect.ticks * 2;
        case 'void-ward':
            return 2 + effect.ticks;
        case 'max-health-cut':
            return Math.floor((effect.permille * 3) / 10) + reach(effect.rangeUnits);
        case 'field': {
            const spec = effect.field;
            const inside = (spec.damagePerTickPerLevel ?? 0) * level * spec.ticks + Math.floor(((spec.slowPermille ?? 0) * spec.ticks) / 500) + Math.floor(((spec.backfirePermille ?? 0) * spec.ticks) / 2000);
            const extras = (spec.damageStructuresOnCreate ? 22 : 0) +
                (spec.blocksBuilding ? 12 : 0) +
                (spec.blocksEnemyAbilities ? 30 : 0) +
                (spec.healBlockAll ? 25 : 0) +
                Math.floor(((spec.healOwnerPerStructurePerLevel ?? 0) * level) / 2) +
                Math.floor(((spec.structureDecayPerTickPermille ?? 0) * spec.ticks) / 500) +
                Math.floor((spec.ownerDamageBonusInside ?? 0) / 100) +
                Math.floor((spec.ownerAccuracyBonusInside ?? 0) / 100);
            return Math.max(4, Math.floor((spec.radiusUnits * spec.ticks) / 4) + inside + (spec.damageOnEnterPerLevel ?? 0) * level + extras);
        }
        case 'reality-patch':
            return Math.floor((effect.radiusUnits * effect.ticks) / 2) + 6;
        case 'construct': {
            const spec = effect.construct;
            return (Math.floor((spec.healthPerLevel * level) / 8) +
                Math.floor(((spec.pulse?.damagePerLevel ?? 0) * level * 4) / 1) +
                Math.floor(((spec.cannon?.damagePerLevel ?? 0) * level * 3) / 1) +
                Math.floor(((spec.turrets?.count ?? 0) * (spec.turrets?.damagePerLevel ?? 0) * level) / 2) +
                Math.floor(((spec.contact?.damagePerLevel ?? 0) * level) / 2) +
                Math.floor(((spec.regenPerTick ?? 0) * level * 4) / 1) +
                Math.floor(((spec.resistancePermille ?? 0) * (spec.healthPerLevel * level)) / 2_000_000) +
                Math.floor((spec.resistancePermille ?? 0) / 80) +
                Math.max(1, spec.count ?? 1) +
                (spec.mobile ? 12 : 0));
        }
        case 'paradox-strike':
            return Math.floor(effect.exposurePermille / 80) + reach(effect.rangeUnits);
        case 'vulnerability-strike':
            return Math.floor(effect.poolPermille / 50) + reach(effect.rangeUnits);
        case 'flaw-strike':
            return 12 + reach(effect.rangeUnits);
        case 'vulnerability-scan':
            return Math.floor(effect.healthPermille / 10) + Math.floor(effect.damageBonusPermille / 5) + reach(effect.rangeUnits);
        case 'add-marker': {
            const per = (effect.damageTakenBonusPermille ?? 0) + (effect.successPenaltyPermille ?? 0) + (effect.doubleChancePermille ?? 0);
            return Math.floor((effect.stacks * Math.max(1, per)) / 200) + 2 + reach(effect.rangeUnits);
        }
        case 'lockdown':
            return effect.ticks * 16;
        case 'speed-damage':
            return Math.floor(effect.multiplierPermille / 200) + reach(effect.rangeUnits);
        case 'teleport-random':
            return 6 + Math.floor(effect.radiusUnits / 10) + (effect.hideTicks ?? 0) * 2;
        case 'key-increment':
            return Math.floor(effect.amount / 2) + (effect.damageFromKey ? 12 : 0);
        case 'key-halve':
            return 10 + (effect.steal ? 8 : 0);
        case 'prune-mark':
            return effect.ticks * 6 + Math.floor(((effect.energyFlat ?? 0) + (effect.energyPerLevel ?? 0)) * 3);
        case 'copy-passives':
            return 18;
        case 'card-hook':
            return 0;
        case 'resistance-damage':
            return Math.floor(effect.multiplierPercent / 10) + reach(effect.rangeUnits);
        case 'max-cut-strike':
            return Math.floor(effect.multiplierPercent / 10) + reach(effect.rangeUnits);
        case 'unyielding':
            return 40;
        case 'analyze':
            return 55 + reach(effect.rangeUnits);
        case 'tower-shuffle':
            return 14 + Math.floor(effect.boostTicks / 2);
        case 'recall-shards':
            return 18 + (effect.rangeUnits === undefined ? 0 : reach(effect.rangeUnits));
        case 'heal-cut':
            return Math.floor((effect.permille * effect.ticks) / 500) + reach(effect.rangeUnits);
        case 'transmute': {
            const output = effect.amountPerLevel * level * effect.ticks;
            const worth = effect.to === 'soul'
                ? 55
                : effect.to === 'chromatic-mass'
                    ? 40
                    : effect.to === 'mass'
                        ? 3 / 2
                        : effect.to === 'energy'
                            ? 3 / 5
                            : 1 / 2;
            return Math.floor(output * worth);
        }
        case 'passive':
            return (4 +
                Math.floor((Math.abs(effect.passive.maxEnergyBonus ?? 0) * 3) / 5) +
                Math.floor(Math.abs(effect.passive.maxHealthBonus ?? 0) / 4) +
                Math.floor((effect.passive.damageBonusPermille ?? 0) / 12) +
                (effect.passive.wrapAround === true ? 10 : 0) +
                (effect.passive.freeParadoxArt === true ? 12 : 0) +
                Math.floor((effect.passive.paradoxAvoidPermille ?? 0) / 100) +
                (effect.passive.advance ? (effect.passive.advance.perStackPermille * effect.passive.advance.maxStacks) / 500 : 0) +
                (effect.passive.anchors ? effect.passive.anchors.count * 12 : 0) +
                (effect.passive.recon ? Math.floor(effect.passive.recon.healthPermille / 5) + 4 : 0) +
                (effect.passive.realityCascade ? effect.passive.realityCascade.maxStacks * 3 : 0) +
                (effect.passive.aura ? Math.floor((effect.passive.aura.radiusUnits * effect.passive.aura.ticks) / 20) : 0) +
                Math.floor((effect.passive.mimicChancePermille ?? 0) / 50) +
                (effect.passive.persistence ? 20 : 0) +
                (effect.passive.twinSwords ? Math.floor((effect.passive.twinSwords.perHitPermille * effect.passive.twinSwords.maxStacks) / 500) + 4 : 0) +
                (effect.passive.healthDriven ? 4 : 0) +
                (effect.passive.myOwnReality ? 25 : 0) +
                (effect.passive.glitchInMachine ? 16 : 0) +
                (effect.passive.blueprintFragments ? 10 : 0) +
                (effect.passive.esotericKnowledge ? 14 : 0) +
                (effect.passive.treeOfEyes ? 20 : 0) +
                (effect.passive.rewindParadox ? 18 : 0) +
                (effect.passive.unstoppable ? 8 : 0) +
                (effect.passive.equipment ? 0 : 0));
        // An entry effect reshapes the arena before the first tick: a great deal
        // of cover, high ground, crystal and new ground on its fighter's side.
        case 'entry':
            return 120;
        // Resolving as the fighter enters, before anything can answer it.
        case 'on-entry':
            return 12;
        // A platform laid where it will catch a falling fighter.
        case 'raise-terrain':
            return 16;
        // Opening the ground under a fighter, which may drop it out of the arena.
        case 'shift-terrain':
            return 26;
        case 'lose-life':
            return 60;
        case 'money':
            return Math.floor(effect.amount / 4);
        case 'unit':
            return effect.mode === 'take' ? 45 : 30;
        case 'tower':
            return effect.mode === 'descend' ? 30 : 25;
        case 'stats':
            return Math.floor((Math.abs(effect.maxHealth) * 2 + Math.abs(effect.maxEnergy)) / 10);
        default:
            return 0;
    }
}
/** A long reach is worth a little more than a short one. Thirty units counts for nothing. */
function reach(rangeUnits) {
    return rangeUnits === undefined ? 0 : Math.floor(rangeUnits / 10) - 3;
}
/** What a list of effects is worth, in points, at a card's level. */
export function power(effects, level, scales = 1000) {
    const total = effects.reduce((sum, effect) => sum + effectPoints(effect, level), 0);
    return Math.floor((total * scales) / 1000);
}
/** What a list of costs pays for, in points, at a card's level. */
export function paid(costs, level) {
    return costs.reduce((sum, cost) => sum + costPoints(cost, level), 0);
}
/** What the effects are worth beyond the other costs. Rarity pays this. */
export function residual(effects, costs, level, scales = 1000) {
    return power(effects, level, scales) - paid(costs, level);
}
/** The total of the repeat scales of a card, in per-mille of the first resolution. */
export function totalScale(scalesPermille) {
    return (scalesPermille ?? [1000]).reduce((sum, scale) => sum + scale, 0);
}
