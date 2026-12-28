export function isAfterBattle(effect) {
    return effect.kind === 'lose-life' || effect.kind === 'money' || effect.kind === 'unit' || effect.kind === 'tower' || effect.kind === 'stats';
}
export function isPassive(effect) {
    return effect.kind === 'passive';
}
export function isEntry(effect) {
    return effect.kind === 'entry';
}
export function isOnEntry(effect) {
    return effect.kind === 'on-entry';
}
/** The costs paid in the battle, as one number of each resource. */
export function battleCosts(costs) {
    let energy = 0;
    let mass = 0;
    let soul = 0;
    let chromaticMass = 0;
    let ambientChroma = 0;
    let cooldown = 0;
    let leadTime = 0;
    let usedUp = false;
    for (const cost of costs) {
        switch (cost.kind) {
            case 'energy':
                energy += cost.amount;
                break;
            case 'mass':
                mass += cost.amount;
                break;
            case 'ambient-chroma':
                ambientChroma += cost.amount;
                break;
            case 'soul':
                soul += cost.amount;
                break;
            case 'chromatic-mass':
                chromaticMass += cost.amount;
                break;
            case 'cooldown':
                cooldown = Math.max(cooldown, cost.ticks);
                break;
            case 'lead-time':
                leadTime = Math.max(leadTime, cost.ticks);
                break;
            case 'lost':
                // A card that is used up cannot be played twice in one duel, whichever scope it is lost in.
                usedUp = true;
                break;
            default:
                break;
        }
    }
    return { energy, mass, soul, chromaticMass, ambientChroma, cooldown, leadTime, usedUp };
}
