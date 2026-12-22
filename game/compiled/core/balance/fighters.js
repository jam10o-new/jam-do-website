export const COLORS = ['purple', 'red', 'blue', 'green', 'yellow', 'orange'];
const COLOR_NAME = {
    purple: 'Purple',
    red: 'Red',
    blue: 'Blue',
    green: 'Green',
    yellow: 'Yellow',
    orange: 'Orange',
};
const COLOR_WORDS = {
    purple: ['Violet', 'Paradox', 'Threadbare', 'Fractured', 'Rewoven'],
    red: ['Crimson', 'Relentless', 'Searing', 'Chained', 'Unstoppable'],
    blue: ['Azure', 'Anchored', 'Crystal', 'Resonant', 'Foundation'],
    green: ['Verdant', 'Veiled', 'Stalking', 'Unseen', 'Hunter'],
    yellow: ['Golden', 'Drifting', 'Unbound', 'Vector', 'Blinking'],
    orange: ['Amber', 'Ruinous', 'Entropic', 'Collapsing', 'Scourge'],
};
/** The shared body used by the archetype fighters and by colour-only runs. */
export function standardBody() {
    return {
        health: 300,
        energy: 100,
        energyRegen: 1,
        speed: 12,
        damageBonusPermille: 0,
        mass: 20,
        movement: { kind: 'orbit', preferredRangeUnits: 20 },
        freeParadoxArt: false,
    };
}
/**
 * The archetype control uses the same body for every colour. Colour identity
 * belongs in card costs and effects, not in base stats or movement.
 */
export function archetypeBody(_color) {
    return standardBody();
}
/** A body for the varied run. Ranges are the ones agreed for the first harness. */
export function randomBody(rng) {
    const movement = movementFor(rng);
    return {
        health: 260 + 10 * rng.intBelow(9),
        energy: 90 + 5 * rng.intBelow(7),
        energyRegen: 1,
        speed: 10 + rng.intBelow(7),
        damageBonusPermille: 10 * rng.intBelow(21),
        mass: 10 + 5 * rng.intBelow(5),
        movement,
        freeParadoxArt: false,
    };
}
function movementFor(rng) {
    const kind = rng.pick(['approach', 'orbit', 'retreat', 'hold']);
    if (kind === 'hold')
        return { kind, preferredRangeUnits: 0 };
    if (kind === 'approach')
        return { kind, preferredRangeUnits: 10 + 2 * rng.intBelow(4) };
    if (kind === 'retreat')
        return { kind, preferredRangeUnits: 20 + 2 * rng.intBelow(6) };
    return { kind, preferredRangeUnits: 16 + 2 * rng.intBelow(5) };
}
/** A random monocoloured fighter. Random fighters are never hybrids in this harness. */
export function randomFighter(rng, index, bodyMode, color) {
    const primary = color ?? rng.pick(COLORS);
    const words = COLOR_WORDS[primary];
    const name = `${rng.pick(words)} ${rng.pick(words)} ${String(index).padStart(2, '0')}`;
    const character = {
        id: `random:${index}`,
        name,
        title: 'Generated',
        faction: 'core',
        primary,
        body: bodyMode === 'varied' ? randomBody(rng) : standardBody(),
    };
    return {
        character,
        identity: monoIdentity(primary),
        population: 'random',
        bodyMode,
    };
}
/** One standard fighter per colour, for the pure colour run. */
export function archetypeFighter(color) {
    const character = {
        id: `archetype:${color}`,
        name: `${COLOR_NAME[color]} Archetype`,
        title: `The ${COLOR_NAME[color]}`,
        faction: 'core',
        primary: color,
        body: archetypeBody(color),
    };
    return {
        character,
        identity: monoIdentity(color),
        population: 'archetype',
        bodyMode: 'standard',
    };
}
/** The named cast, as reference only. */
export function namedFighters(characters) {
    return characters.map((character) => ({
        character,
        identity: namedIdentity(character),
        population: 'named',
        bodyMode: character.body === undefined ? 'standard' : 'varied',
    }));
}
export function monoIdentity(color) {
    return { key: `mono:${color}`, label: COLOR_NAME[color], kind: 'mono', colors: [color] };
}
export function namedIdentity(character) {
    const secondary = character.secondary;
    const colors = secondary === undefined ? [character.primary] : [character.primary, secondary];
    const key = secondary === undefined ? `named:${character.id}` : `named:${character.id}:${character.primary}/${secondary}`;
    return {
        key,
        label: secondary === undefined ? `${character.name} (${COLOR_NAME[character.primary]})` : `${character.name} (${COLOR_NAME[character.primary]}/${COLOR_NAME[secondary]})`,
        kind: character.secondary === undefined ? 'named' : 'hybrid',
        colors,
    };
}
