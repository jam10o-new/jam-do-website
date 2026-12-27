import { TERRAIN_DEPTH, TERRAIN_HEIGHT, TERRAIN_WIDTH, Terrain, isqrt } from './terrain.js';
export const ENVIRONMENTS = [
    { id: 'fallen-column', name: 'Fallen Column', description: 'A giant column lies across the arena in three drums.' },
    { id: 'bust-pedestal', name: 'Headless Bust', description: 'The duel is fought on the neck where the head was cut away.' },
    { id: 'pillar-top', name: 'Pillar Top', description: 'The capital of a pillar, its corner broken off.' },
    { id: 'floor-slab', name: 'Floor Slab', description: 'A slab of the Tower floor with a hole broken through it.' },
];
export const DEFAULT_ENVIRONMENT = 'floor-slab';
/** The arena to use when a setup names none, or an unknown one. */
export function environmentOf(id) {
    return ENVIRONMENTS.find((environment) => environment.id === id) ?? ENVIRONMENTS.find((environment) => environment.id === DEFAULT_ENVIRONMENT);
}
export const ENTRY_PLANS = {
    'folded-causeway': { id: 'folded-causeway', name: 'Folded Causeway', color: 'red', description: 'Raises a rock causeway across your half, two long ridges for cover and red crystal along it.' },
    'entropic-scar': { id: 'entropic-scar', name: 'Entropic Scar', color: 'orange', description: 'Cuts a scar through the middle of the arena and four pits near its corners.' },
    'temporal-foundation': { id: 'temporal-foundation', name: 'Temporal Foundation', color: 'blue', description: 'Lays a metal foundation on your half, a bridge toward the middle and blue crystal nodes.' },
    'hunters-perch': { id: 'hunters-perch', name: "Hunter's Perch", color: 'green', description: 'Raises two high perches, a covered tunnel and green crystal on your half.' },
    'dimensional-lattice': { id: 'dimensional-lattice', name: 'Dimensional Lattice', color: 'yellow', description: 'Raises four metal pillars with a low approach, and yellow crystal on your half.' },
    'paradox-web': { id: 'paradox-web', name: 'Paradox Web', color: 'purple', description: 'Builds a covered corridor with purple crystal chambers on your half.' },
};
export function entryPlanOf(id) {
    return ENTRY_PLANS[id] ?? null;
}
const WIDTH = TERRAIN_WIDTH;
const DEPTH = TERRAIN_DEPTH;
const HEIGHT = TERRAIN_HEIGHT;
/** Layers of floor beneath the whole arena. Everything stands on top of this. */
export const GROUND = 10;
const START = [
    { x: 30, z: 50 },
    { x: 70, z: 50 },
];
function index(x, y, z) {
    return (y * DEPTH + z) * WIDTH + x;
}
/** A stable whole-number hash of a cell, for ragged breaks that replay the same way. */
function cellHash(x, z, salt = 0) {
    let h = Math.imul(x + 1013, 73856093) ^ Math.imul(z + 2029, 19349663) ^ Math.imul(salt + 7919, 83492791);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
}
function protectedCell(x, z) {
    return START.some((start) => Math.abs(x - start.x) <= 4 && Math.abs(z - start.z) <= 4);
}
function removeCell(plan, x, y, z) {
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT || z < 0 || z >= DEPTH)
        return;
    plan.remove.add(index(x, y, z));
}
function removeColumn(plan, x, z, from = 0, to = GROUND - 1) {
    for (let y = from; y <= to; y++)
        removeCell(plan, x, y, z);
    if (from === 0 && to === HEIGHT - 1)
        plan.gone.add(z * WIDTH + x);
}
/**
 * Lay one cell `layer` levels above the surface at (x, z). An entry card may
 * not build in either starting place, so a fighter is never walled in or
 * buried where it begins. The environment itself is laid without that guard:
 * its starting places are kept clear by design.
 */
function buildCell(plan, x, layer, z, material = 'rock', color, protect = true) {
    if (x < 0 || x >= WIDTH || layer < 0 || layer >= HEIGHT || z < 0 || z >= DEPTH)
        return;
    if (protect && protectedCell(x, z))
        return;
    plan.add.set(index(x, layer, z), { x, layer, z, material, ...(color === undefined ? {} : { color }) });
}
/** Lay every layer from the surface up to `height` above it. */
function buildUp(plan, x, z, height, material = 'rock', color, protect = true) {
    for (let layer = 0; layer < height; layer++)
        buildCell(plan, x, layer, z, material, color, protect);
}
function mirrored(side, x) {
    return side === 0 ? x : WIDTH - 1 - x;
}
// ------------------------------------------------------------ environments ---
/**
 * A drum of a giant column lying along z, its axis at floor level. Only the
 * upper half shows. The flank steps down two layers at a time to the floor,
 * with a skirt of broken stone, so walking down it is a drop and not a fall.
 * Both ends are worn and ragged where the drum snapped.
 */
function lyingDrum(plan, cx, z0, z1, radius) {
    // The profile from the axis outwards: the circle's height, never falling
    // more than two layers from one cell to the next.
    const profile = [];
    for (let dx = 0; dx <= radius + 1; dx++) {
        const round = dx > radius ? 0 : isqrt(radius * radius - dx * dx);
        if (dx === 0)
            profile.push(round);
        else {
            const previous = profile[dx - 1];
            profile.push(round > previous ? Math.min(round, previous + 2) : Math.max(round, previous - 2));
        }
    }
    for (let z = z0; z <= z1; z++) {
        const endDistance = Math.min(z - z0, z1 - z);
        // The last two rows are worn down to two and four layers.
        const cap = endDistance === 0 ? 2 : endDistance === 1 ? 4 : HEIGHT;
        for (let dx = -radius - 1; dx <= radius + 1; dx++) {
            const x = cx + dx;
            const height = Math.min(profile[Math.abs(dx)], cap);
            if (height <= 0)
                continue;
            // The broken face is ragged where it is lowest, so no gap in it is a fall.
            if (endDistance === 0 && dx !== 0 && height <= 1 && cellHash(x, z) % 3 === 0)
                continue;
            buildUp(plan, x, z, height, 'rock', undefined, false);
        }
    }
}
function environmentFallenColumn(plan) {
    // A giant column that fell across the arena and broke into three drums. The
    // two gaps are passages at floor level, and the drums can be climbed: a
    // fighter on top of the middle one sees over it to the foot of the other side.
    lyingDrum(plan, 51, 4, 30, 7);
    lyingDrum(plan, 50, 38, 62, 8);
    lyingDrum(plan, 49, 70, 96, 7);
    // Broken lengths of fluting lie beside the drums.
    for (const [x, z] of [
        [34, 15],
        [35, 15],
        [66, 23],
        [31, 76],
        [68, 84],
        [69, 84],
        [37, 92],
        [63, 8],
    ]) {
        buildCell(plan, x, 0, z, 'rock', undefined, false);
    }
}
function environmentBustPedestal(plan) {
    // The neck of a headless bust. The duel is fought on top of it: a low
    // plateau where the head was cut away, with a ragged rim. It stands two
    // layers over the collar, so stepping off it is a drop and not a fall.
    const cx = 50;
    const cz = 50;
    for (let z = 0; z < DEPTH; z++) {
        for (let x = 0; x < WIDTH; x++) {
            const dx = x - cx;
            const dz = z - cz;
            const distanceSquared = dx * dx + dz * dz;
            if (distanceSquared > 36 * 36)
                continue;
            // The rim is not a clean circle: how far it reaches varies around it,
            // a little at a time.
            const reach = 32 + (cellHash(Math.floor(dx / 3), Math.floor(dz / 3), 3) % 5);
            if (distanceSquared > reach * reach)
                continue;
            buildUp(plan, x, z, 2, 'rock', undefined, false);
        }
    }
    // A vertebra of the cut spine stands up in the middle of the neck, two
    // layers above it.
    for (let z = 47; z <= 53; z++)
        for (let x = 47; x <= 53; x++)
            for (let layer = 2; layer <= 3; layer++)
                buildCell(plan, x, layer, z, 'rock', undefined, false);
    // The collar of the bust rises a little at each shoulder end.
    for (let z = 30; z <= 70; z++) {
        for (const [x0, x1] of [
            [3, 13],
            [86, 96],
        ]) {
            for (let x = x0; x <= x1; x++)
                buildCell(plan, x, 0, z, 'rock', undefined, false);
        }
    }
}
function environmentPillarTop(plan) {
    // The slab on top of a pillar's capital. One corner has broken away down to
    // the moulding below, two layers under the slab.
    for (let z = 0; z <= 19; z++) {
        for (let x = 80; x <= 99; x++) {
            if (x - 80 + (19 - z) < 12)
                continue;
            removeColumn(plan, x, z, GROUND - 2, GROUND - 1);
        }
    }
    // The plate a statue was bolted to, with its four bolts.
    for (let z = 46; z <= 54; z++)
        for (let x = 46; x <= 54; x++)
            buildUp(plan, x, z, 2, 'metal', undefined, false);
    for (const [x, z] of [
        [47, 47],
        [53, 47],
        [47, 53],
        [53, 53],
    ]) {
        buildCell(plan, x, 2, z, 'metal', undefined, false);
    }
    // A crack runs across the slab.
    for (let i = 0; i <= 60; i++)
        removeColumn(plan, 20 + i, 80 - i, GROUND - 1, GROUND - 1);
    // Chips of the broken corner.
    for (const [x, z] of [
        [72, 12],
        [73, 12],
        [76, 26],
        [84, 30],
    ]) {
        buildCell(plan, x, 0, z, 'rock', undefined, false);
    }
}
function environmentFloorSlab(plan) {
    // Two holes broken clean through the slab, above and below the line the
    // fighters start on, so the way between them stays open.
    for (const cz of [20, 80]) {
        for (let z = cz - 6; z <= cz + 6; z++) {
            for (let x = 42; x <= 58; x++) {
                const dx = (x - 50) * 2;
                const dz = (z - cz) * 2;
                // An oval thirteen cells across and nine deep, in whole numbers.
                if (dx * dx * 9 * 9 + dz * dz * 13 * 13 > 13 * 13 * 9 * 9 * 4)
                    continue;
                removeColumn(plan, x, z, 0, GROUND - 1);
            }
        }
    }
    // Two lengths of cornice thrown across the slab. They are cover, not a
    // hazard: two layers high, so walking off one is a drop and not a fall.
    for (let z = 56; z <= 80; z++)
        for (let x = 18; x <= 22; x++)
            buildUp(plan, x, z, 2, 'rock', undefined, false);
    for (let z = 20; z <= 44; z++)
        for (let x = 77; x <= 81; x++)
            buildUp(plan, x, z, 2, 'rock', undefined, false);
    // Rubble from the holes.
    for (const [x, z] of [
        [41, 26],
        [42, 26],
        [58, 74],
        [58, 75],
        [41, 14],
        [59, 85],
    ]) {
        buildCell(plan, x, 0, z, 'rock', undefined, false);
    }
}
// ----------------------------------------------------------- entry plans ---
function planFoldedCauseway(plan, side) {
    // Two long ridges with a central gap; a low raised causeway between them.
    for (let x = 10; x <= 45; x++) {
        if (x >= 25 && x <= 30)
            continue;
        for (const z of [30, 70])
            buildUp(plan, mirrored(side, x), z, 3);
    }
    for (let x = 12; x <= 45; x++) {
        for (let z = 48; z <= 52; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'rock');
    }
    for (let x = 16; x <= 40; x += 8)
        buildCell(plan, mirrored(side, x), 0, 50, 'crystal', 'red');
}
function planEntropicScar(plan) {
    // A central vertical scar; this is a removal, so it wins over other entry
    // terrain in the same cells.
    for (let x = 44; x <= 56; x++) {
        for (let z = 25; z <= 75; z++)
            removeColumn(plan, x, z, 0, HEIGHT - 1);
    }
    // A few broken side pits.
    for (const [x, z] of [
        [18, 22],
        [18, 78],
        [82, 22],
        [82, 78],
    ]) {
        for (let dx = -2; dx <= 2; dx++)
            for (let dz = -2; dz <= 2; dz++)
                removeColumn(plan, x + dx, z + dz, 0, HEIGHT - 1);
    }
}
function planTemporalFoundation(plan, side) {
    // A raised foundation and a bridge toward the centre.
    for (let x = 10; x <= 40; x++) {
        for (let z = 38; z <= 62; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'metal');
    }
    for (let x = 15; x <= 30; x++) {
        for (let z = 45; z <= 55; z++)
            buildCell(plan, mirrored(side, x), 1, z, 'metal');
    }
    for (let x = 40; x <= 56; x++) {
        for (let z = 49; z <= 51; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'metal');
    }
    // Crystal nodes on the foundation.
    for (let x = 16; x <= 34; x += 6) {
        for (let z = 42; z <= 58; z += 8)
            buildCell(plan, mirrored(side, x), 0, z, 'crystal', 'blue');
    }
}
function planHuntersPerch(plan, side) {
    // High perches, a low covered tunnel, and side cover.
    for (const [x0, z0] of [
        [8, 20],
        [8, 74],
    ]) {
        for (let x = x0; x < x0 + 7; x++) {
            for (let z = z0; z < z0 + 7; z++)
                buildUp(plan, mirrored(side, x), z, 7);
        }
    }
    for (let x = 6; x <= 34; x++) {
        for (const z of [40, 60])
            buildUp(plan, mirrored(side, x), z, 3);
    }
    // A roof over the middle, leaving a walkable tunnel.
    for (let x = 10; x <= 30; x++) {
        for (let z = 44; z <= 56; z++)
            buildCell(plan, mirrored(side, x), 4, z, 'rock');
    }
    for (let x = 14; x <= 26; x += 6)
        buildCell(plan, mirrored(side, x), 0, 50, 'crystal', 'green');
}
function planDimensionalLattice(plan, side) {
    // Separated pillars and platforms, with one low ramp.
    const columns = [
        [12, 25, 3],
        [25, 45, 4],
        [12, 65, 3],
        [33, 55, 2],
    ];
    for (const [x0, z0, height] of columns) {
        for (let x = x0; x < x0 + 7; x++) {
            for (let z = z0; z < z0 + 7; z++)
                buildUp(plan, mirrored(side, x), z, height, 'metal');
        }
    }
    // A one-step approach to the nearest pillar.
    for (let x = 19; x <= 25; x++) {
        for (let z = 46; z <= 54; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'metal');
    }
    for (let x = 14; x <= 28; x += 7)
        buildCell(plan, mirrored(side, x), 0, 29, 'crystal', 'yellow');
}
function planParadoxWeb(plan, side) {
    // A covered corridor with crystal chambers.
    for (let x = 8; x <= 38; x++) {
        for (const z of [40, 60])
            buildUp(plan, mirrored(side, x), z, 4);
    }
    for (let x = 10; x <= 38; x++) {
        for (let z = 40; z <= 60; z++)
            buildCell(plan, mirrored(side, x), 4, z, 'rock');
    }
    for (let x = 14; x <= 32; x += 6) {
        for (let z = 44; z <= 56; z += 6)
            buildCell(plan, mirrored(side, x), 0, z, 'crystal', 'purple');
    }
}
function planEntry(plan, id, side) {
    switch (id) {
        case 'folded-causeway':
            planFoldedCauseway(plan, side);
            break;
        case 'entropic-scar':
            planEntropicScar(plan);
            break;
        case 'temporal-foundation':
            planTemporalFoundation(plan, side);
            break;
        case 'hunters-perch':
            planHuntersPerch(plan, side);
            break;
        case 'dimensional-lattice':
            planDimensionalLattice(plan, side);
            break;
        case 'paradox-web':
            planParadoxWeb(plan, side);
            break;
    }
}
function planEnvironment(plan, id) {
    switch (id) {
        case 'fallen-column':
            environmentFallenColumn(plan);
            break;
        case 'bust-pedestal':
            environmentBustPedestal(plan);
            break;
        case 'pillar-top':
            environmentPillarTop(plan);
            break;
        case 'floor-slab':
            environmentFloorSlab(plan);
            break;
    }
}
/** Apply a plan to a terrain. Removals go first, so they win over every addition. */
function applyPlan(terrain, plan) {
    for (const index of plan.remove) {
        const y = Math.floor(index / (WIDTH * DEPTH));
        const z = Math.floor(index / WIDTH) % DEPTH;
        const x = index % WIDTH;
        terrain.clear(x, y, z);
    }
    // Every addition stands on the surface the arena has here once the
    // removals are done: the floor, a drum, a neck. Layers of one plan stack on
    // that, not on each other as they are laid.
    const surfaces = new Int16Array(WIDTH * DEPTH);
    for (let z = 0; z < DEPTH; z++)
        for (let x = 0; x < WIDTH; x++)
            surfaces[z * WIDTH + x] = terrain.topSolidY(x, z) + 1;
    for (const edit of plan.add.values()) {
        if (plan.gone.has(edit.z * WIDTH + edit.x))
            continue;
        // A hole through the arena has nothing to stand on.
        const surface = surfaces[edit.z * WIDTH + edit.x];
        if (surface <= 0)
            continue;
        const y = surface + edit.layer;
        if (y >= HEIGHT)
            continue;
        terrain.set(edit.x, y, edit.z, edit.material, edit.color === undefined ? {} : { color: edit.color });
    }
}
const TEMPLATES = new Map();
/** The arena of one environment on its own, with no entry card applied. */
export function environmentTerrain(id = DEFAULT_ENVIRONMENT) {
    let template = TEMPLATES.get(id);
    if (template === undefined) {
        const plan = { remove: new Set(), gone: new Set(), add: new Map() };
        planEnvironment(plan, id);
        // Ten layers of floor under the whole arena; the environment stands on it.
        template = Terrain.flat('earth', GROUND, HEIGHT);
        applyPlan(template, plan);
        TEMPLATES.set(id, template);
    }
    return template.clone();
}
/**
 * The arena for a battle: its environment, reshaped by the entry cards in the
 * order given. The fighter on side 0 is listed first, so a later card's
 * additions overwrite an earlier one's where they meet.
 */
export function arenaTerrain(id, entries = []) {
    const terrain = environmentTerrain(id ?? DEFAULT_ENVIRONMENT);
    if (entries.length === 0)
        return terrain;
    const plan = { remove: new Set(), gone: new Set(), add: new Map() };
    for (const entry of entries)
        planEntry(plan, entry.plan, entry.owner);
    applyPlan(terrain, plan);
    return terrain;
}
