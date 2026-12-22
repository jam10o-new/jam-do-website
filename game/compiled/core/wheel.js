/** Which archetype each archetype beats, forming the six-sided counter wheel. */
export const BEATS = {
    'mass-driver': 'spatial-acrobat',
    'spatial-acrobat': 'temporal-architect',
    'temporal-architect': 'paradox-weaver',
    'paradox-weaver': 'void-hunter',
    'void-hunter': 'reality-breaker',
    'reality-breaker': 'mass-driver',
};
/** The archetype that each color stands for. */
export const ARCHETYPE_OF_COLOR = {
    red: 'mass-driver',
    yellow: 'spatial-acrobat',
    blue: 'temporal-architect',
    purple: 'paradox-weaver',
    green: 'void-hunter',
    orange: 'reality-breaker',
};
/**
 * How much an advantage on the wheel is worth, in per-mille.
 * +300: the attacker's archetype beats the defender's.
 * -200: the defender's archetype beats the attacker's.
 *   0: neither.
 */
export function wheelModifier(attacker, defender) {
    if (BEATS[attacker] === defender)
        return 300;
    if (BEATS[defender] === attacker)
        return -200;
    return 0;
}
