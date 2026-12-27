import { battleCosts, isAfterBattle, isEntry, isPassive } from './composition.js';
import { effectPoints } from './balance.js';
const isUnlock = (cost) => cost.kind === 'unlock-level';
/** Lead time by rarity, for a card with no cost of lead time. */
const LEAD_BY_RARITY = {
    foundational: 6,
    advanced: 5,
    mastery: 4,
    unique: 3,
    legendary: 2,
    mythical: 0,
};
/** The effects that need a target within reach and in sight. */
const TARGETED = new Set([
    'damage',
    'drain-energy',
    'drain-mass',
    'push',
    'mark',
    'regen-cut',
    'slow',
    'weaken',
    'max-health-cut',
    'heal-cut',
    'paradox-strike',
    'vulnerability-strike',
    'flaw-strike',
    'vulnerability-scan',
    'add-marker',
    'speed-damage',
    'prune-mark',
    'copy-passives',
    'reality-patch',
    'resistance-damage',
    'max-cut-strike',
    'analyze',
]);
/** The most energy a generated card may cost, so that a fighter can gather enough to play it. */
export const MOST_ENERGY = 80;
/**
 * The rules for a composed card in the temporal battle. Costs paid in the
 * battle and the battle effects go into the card's spec. The other costs and
 * the effects after the battle are for the match to apply.
 *
 * `level` is the card's level. An effect that unlocks at a level the card has
 * not reached is left out. When every effect waits and the card has no
 * passive, the card cannot be played until then. A card with no level given is
 * taken to have reached every level.
 */
export function specOf(id, card, level = Number.MAX_SAFE_INTEGER) {
    const costs = battleCosts(card.costs);
    const passive = card.effects.find(isPassive);
    const entry = card.effects.find(isEntry);
    let effects = card.effects.filter((effect) => !isPassive(effect) && !isAfterBattle(effect) && !isEntry(effect));
    // The strongest effect in battle is the one an effect-level lock waits for.
    const waiting = card.costs.filter(isUnlock).filter((cost) => cost.level > level);
    let lockedUntilLevel;
    if (waiting.length > 0 && effects.length > 0) {
        const strongest = effects.reduce((best, effect) => (effectPoints(effect, 1) > effectPoints(best, 1) ? effect : best), effects[0]);
        const whole = waiting.some((cost) => cost.all === true);
        effects = effects.filter((effect) => effect !== strongest);
        if (whole || effects.length === 0) {
            effects = [];
            lockedUntilLevel = Math.min(...waiting.map((cost) => cost.level));
        }
    }
    const targeted = effects.filter((effect) => TARGETED.has(effect.kind) ||
        (effect.kind === 'field' && effect.field.at === 'target') ||
        (effect.kind === 'construct' && effect.construct.at === 'target') ||
        (effect.kind === 'lockdown' && effect.onSelf !== true));
    const reach = targeted.map((effect) => ('rangeUnits' in effect && effect.rangeUnits !== undefined ? effect.rangeUnits : 30));
    const weak = card.costs.find((cost) => cost.kind === 'weak-until-level');
    // Null-cost cards and scaffolds are the fast answers: they can be placed on
    // the current tick instead of waiting out a rarity lead time.
    const instant = card.nullCost === true ||
        card.instant === true ||
        card.effects.some((effect) => effect.kind === 'summon-spire' && effect.ephemeral === true);
    return {
        id,
        name: card.name,
        color: card.color,
        rarity: card.rarity,
        kind: entry ? 'entry' : card.art ? 'paradox-art' : passive ? 'passive' : 'active',
        consumable: costs.usedUp,
        energyCost: costs.energy,
        massCost: costs.mass,
        ...(costs.soul > 0 ? { soulCost: costs.soul } : {}),
        ...(costs.chromaticMass > 0 ? { chromaticMassCost: costs.chromaticMass } : {}),
        ...(costs.ambientChroma > 0 ? { ambientChromaCost: costs.ambientChroma } : {}),
        cooldownTicks: costs.cooldown,
        // A paradox art answers a paradox at once, so it is never placed ahead.
        leadTicks: card.art || instant ? 0 : costs.leadTime > 0 ? costs.leadTime : LEAD_BY_RARITY[card.rarity],
        rangeUnits: reach.length > 0 ? Math.max(...reach) : null,
        needsVisibility: reach.length > 0,
        effects,
        repeats: card.repeats ?? null,
        passive: passive?.passive ?? null,
        entry: entry ? { plan: entry.plan } : null,
        burn: null,
        ...(lockedUntilLevel !== undefined ? { lockedUntilLevel } : {}),
        ...(weak ? { weakUntilLevel: { level: weak.level, permille: weak.permille } } : {}),
    };
}
