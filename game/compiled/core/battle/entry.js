import { TERRAIN_DEPTH, TERRAIN_HEIGHT, TERRAIN_WIDTH, Terrain, isqrt } from './terrain.js';
export const ENVIRONMENTS = [
    { id: 'fallen-column', name: 'Fallen Column', description: 'A broken tile with a drum of a fallen column lying along it.' },
    { id: 'bust-pedestal', name: 'Headless Bust', description: 'A broken tile off the neck of a headless bust: a low plateau rises from it.' },
    { id: 'pillar-top', name: 'Pillar Top', description: 'A broken tile off the top of a pillar, one corner sunk, a statue’s plate set in it.' },
    { id: 'floor-slab', name: 'Floor Slab', description: 'A broken tile of floor, holed through, with a length of cornice across it.' },
];
export const DEFAULT_ENVIRONMENT = 'floor-slab';
/**
 * The kind of broken piece a battle's tile is. A setup may name it; otherwise
 * it is drawn from the tile's seed, so that battles on different seeds are
 * fought on different kinds of piece.
 */
export function environmentFor(id, seed = 1) {
    if (id !== undefined) {
        const named = ENVIRONMENTS.find((environment) => environment.id === id);
        if (named)
            return named;
    }
    return ENVIRONMENTS[Math.abs(Math.floor(seed)) % ENVIRONMENTS.length] ?? ENVIRONMENTS.find((environment) => environment.id === DEFAULT_ENVIRONMENT);
}
/** The kind of broken piece for a setup, for the battle header. */
export function environmentOf(id, seed = 1) {
    return environmentFor(id, seed);
}
export const ENTRY_PLANS = {
    'folded-causeway': { id: 'folded-causeway', name: 'Folded Causeway', color: 'red', description: 'Raises two long ramparts with redoubts, a wide causeway between them, and a spur running out toward the middle, with red crystal set along it.' },
    'entropic-scar': { id: 'entropic-scar', name: 'Entropic Scar', color: 'orange', description: 'Cuts a deep scar through the middle of the arena, two side scars and four pits, taking the ground away entirely.' },
    'temporal-foundation': { id: 'temporal-foundation', name: 'Temporal Foundation', color: 'blue', description: 'Lays a broad metal foundation with a raised deck, two anchor piers, a bridge out toward the middle, and blue crystal nodes.' },
    'hunters-perch': { id: 'hunters-perch', name: "Hunter's Perch", color: 'green', description: 'Raises two high perches with stepped aprons, long walls, a covered tunnel, and green crystal.' },
    'dimensional-lattice': { id: 'dimensional-lattice', name: 'Dimensional Lattice', color: 'yellow', description: 'Raises five metal pillars of different heights linked by high walkways, with ramps up and yellow crystal.' },
    'paradox-web': { id: 'paradox-web', name: 'Paradox Web', color: 'purple', description: 'Builds a wide covered gallery over crystal chambers, with walls down each side and a lower arcade beyond.' },
};
export function entryPlanOf(id) {
    return ENTRY_PLANS[id] ?? null;
}
/** Each colour's entry plan: the one its generated cards carry. */
export const ENTRY_PLAN_OF_COLOR = {
    red: 'folded-causeway',
    orange: 'entropic-scar',
    blue: 'temporal-foundation',
    green: 'hunters-perch',
    yellow: 'dimensional-lattice',
    purple: 'paradox-web',
};
const WIDTH = TERRAIN_WIDTH;
const DEPTH = TERRAIN_DEPTH;
const HEIGHT = TERRAIN_HEIGHT;
/**
 * The layer the tile's ground stands at: a fighter on the tile's base ground
 * has its feet at this many units up. Everything else is built relative to it.
 */
export const GROUND = 10;
const BASE_TOP = GROUND - 1;
/** How far the tile's ground may rise or sink, in layers. */
const RISE = 3;
const SINK = 4;
/** Layers of stone under a piece of entry ground built over the sky. */
const FOUNDATION = 3;
const START = [
    { x: 30, z: 50 },
    { x: 70, z: 50 },
];
/** A stream of whole numbers from a seed, the same on every machine. */
function randomStream(seed) {
    let state = Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9;
    return () => {
        state = (Math.imul(state, 1103515245) + 12345) | 0;
        return (state >>> 8) % 1000;
    };
}
/** A stable whole-number hash of a cell, for ragged breaks that replay the same way. */
function cellHash(x, z, salt = 0) {
    let h = Math.imul(x + 1013, 73856093) ^ Math.imul(z + 2029, 19349663) ^ Math.imul(salt + 7919, 83492791);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
}
function at(x, z) {
    return z * WIDTH + x;
}
function inTile(x, z) {
    return x >= 0 && z >= 0 && x < WIDTH && z < DEPTH;
}
function nearStart(x, z, radius) {
    return START.some((start) => Math.abs(x - start.x) <= radius && Math.abs(z - start.z) <= radius);
}
/** The drum of a fallen column's side, stepped two layers at a time so it can be walked down. */
function drumProfile(radius) {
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
    return profile;
}
/** Lay the tile's landmark, by the kind of broken piece it is. */
function layLandmark(id, next, tile) {
    const { tops, bottoms } = tile;
    const lift = (x, z, layers) => {
        if (!inTile(x, z))
            return;
        const column = at(x, z);
        if (tops[column] < 0)
            return;
        tops[column] = Math.max(BASE_TOP - SINK, Math.min(BASE_TOP + RISE + 1, tops[column] + layers));
    };
    if (id === 'fallen-column') {
        // A drum of a giant column lying along the tile's edge, broken at both ends.
        const radius = 4 + (next() % 2);
        const profile = drumProfile(radius);
        const alongX = next() % 2 === 0;
        const side = next() % 2 === 0 ? 1 : -1;
        const length = 16 + (next() % 9);
        const centre = side > 0 ? 74 : 26;
        for (let along = -Math.floor(length / 2); along <= Math.floor(length / 2); along++) {
            const end = Math.min(along + Math.floor(length / 2), Math.floor(length / 2) - along);
            const cap = end === 0 ? 2 : end === 1 ? 4 : HEIGHT;
            for (let d = -radius - 1; d <= radius + 1; d++) {
                const x = alongX ? 50 + along : centre + d;
                const z = alongX ? centre + d : 50 + along;
                if (!inTile(x, z) || nearStart(x, z, 7))
                    continue;
                const height = Math.min(profile[Math.abs(d)] ?? 0, cap);
                if (height <= 0)
                    continue;
                const column = at(x, z);
                tops[column] = BASE_TOP + height;
                // Where the drum lies off the tile it brings its own bed.
                if (bottoms[column] < 0 || bottoms[column] > BASE_TOP - 3)
                    bottoms[column] = BASE_TOP - 3;
            }
        }
        return;
    }
    if (id === 'bust-pedestal') {
        // The neck: a low plateau with a ragged rim, across the middle of the tile.
        const radius = 8 + (next() % 3);
        const cz = 50 + (next() % 2 === 0 ? 1 : -1) * (7 + (next() % 3));
        for (let z = cz - radius - 1; z <= cz + radius + 1; z++) {
            for (let x = 50 - radius - 1; x <= 50 + radius + 1; x++) {
                if (!inTile(x, z) || nearStart(x, z, 5))
                    continue;
                const distanceSquared = (x - 50) * (x - 50) + (z - cz) * (z - cz);
                const reach = radius - 2 + (cellHash(Math.floor((x - 50) / 3), Math.floor((z - cz) / 3), 3) % 4);
                if (distanceSquared > reach * reach)
                    continue;
                if (tops[at(x, z)] < 0) {
                    // The plateau may stand a little past the tile's edge, on its own stone.
                    tops[at(x, z)] = BASE_TOP;
                    bottoms[at(x, z)] = BASE_TOP - 4;
                }
                lift(x, z, 2);
            }
        }
        return;
    }
    if (id === 'pillar-top') {
        // One corner of the slab has sunk away; a statue's plate is still bolted on.
        const cornerX = next() % 2 === 0 ? 0 : 1;
        const cornerZ = next() % 2 === 0 ? 0 : 1;
        for (let z = 0; z < DEPTH; z++) {
            for (let x = 0; x < WIDTH; x++) {
                const column = at(x, z);
                if (tops[column] < 0)
                    continue;
                const inCornerX = cornerX === 0 ? x < 50 : x >= 50;
                const inCornerZ = cornerZ === 0 ? z < 50 : z >= 50;
                if (!inCornerX || !inCornerZ)
                    continue;
                // The further into the corner, the further it has sunk.
                const into = Math.abs(x - 50) + Math.abs(z - 50);
                if (into < 18)
                    continue;
                tops[column] = Math.max(BASE_TOP - 2, tops[column] - (into > 35 ? 2 : 1));
            }
        }
        const px = 50 + (next() % 2 === 0 ? 1 : -1) * (5 + (next() % 4));
        const pz = 50 + (next() % 2 === 0 ? 1 : -1) * (6 + (next() % 4));
        for (let z = pz - 1; z <= pz + 1; z++)
            for (let x = px - 1; x <= px + 1; x++)
                lift(x, z, 2);
        return;
    }
    // A slab of floor: holed through near the middle, with a length of cornice across it.
    const hx = 50 + (next() % 2 === 0 ? 1 : -1) * (7 + (next() % 5));
    const hz = 50 + (next() % 2 === 0 ? 1 : -1) * (5 + (next() % 4));
    const radius = 2 + (next() % 2);
    for (let z = hz - radius; z <= hz + radius; z++) {
        for (let x = hx - radius; x <= hx + radius; x++) {
            if ((x - hx) * (x - hx) + (z - hz) * (z - hz) > radius * radius)
                continue;
            if (inTile(x, z) && !nearStart(x, z, 7)) {
                tops[at(x, z)] = -1;
                bottoms[at(x, z)] = -1;
            }
        }
    }
    const alongX = next() % 2 === 0;
    const side = next() % 2 === 0 ? 1 : -1;
    for (let along = -5; along <= 5; along++) {
        for (let across = -1; across <= 1; across++) {
            const x = alongX ? 50 + along : 50 + side * 13 + across;
            const z = alongX ? 50 + side * 13 + across : 50 + along;
            lift(x, z, 2);
        }
    }
}
/**
 * Generate the tile for a battle: a ragged, uneven, asymmetric piece of the
 * Tower, from its seed and the kind of broken piece it is. The two starting
 * places are kept on flat ground.
 */
export function buildTile(id, seed) {
    const next = randomStream(seed * 31 + ENVIRONMENTS.findIndex((environment) => environment.id === id) + 1);
    const inside = new Uint8Array(WIDTH * DEPTH);
    const tops = new Int16Array(WIDTH * DEPTH).fill(-1);
    const bottoms = new Int16Array(WIDTH * DEPTH).fill(-1);
    // The outline of the slab: an oval, rough at its edge.
    const cx = 50 + (next() % 11) - 5;
    const cz = 50 + (next() % 11) - 5;
    const rx = 27 + (next() % 7);
    const rz = 18 + (next() % 6);
    // A cell is on the slab when its oval distance is under a threshold that
    // varies over four-cell blocks, which makes the edge ragged. Kept in whole
    // numbers: the distance is compared as a numerator against a thousandths share.
    const ovalTimes = (x, z) => (x - cx) * (x - cx) * rz * rz + (z - cz) * (z - cz) * rx * rx;
    const ovalWhole = rx * rx * rz * rz;
    for (let z = 0; z < DEPTH; z++) {
        for (let x = 0; x < WIDTH; x++) {
            const rough = cellHash(x >> 2, z >> 2, 11) % 1000;
            if (ovalTimes(x, z) * 1000 < ovalWhole * (780 + ((rough * 360) / 1000) | 0))
                inside[at(x, z)] = 1;
        }
    }
    // Find a cell of the slab whose distance from its middle lies in a band.
    // Distances are in thousandths of the oval's edge: 1000 is the edge itself.
    const cellInBand = (low, high) => {
        for (let tries = 0; tries < 80; tries++) {
            const x = 12 + (next() % 76);
            const z = 12 + (next() % 76);
            const distance = Math.floor((ovalTimes(x, z) * 1000) / ovalWhole);
            if (distance >= low && distance <= high && (inside[at(x, z)] === 1) === (low < 1000))
                return { x, z };
        }
        return null;
    };
    const disc = (x0, z0, radius, value) => {
        for (let z = z0 - radius; z <= z0 + radius; z++) {
            for (let x = x0 - radius; x <= x0 + radius; x++) {
                if (!inTile(x, z))
                    continue;
                if ((x - x0) * (x - x0) + (z - z0) * (z - z0) > radius * radius)
                    continue;
                inside[at(x, z)] = value;
            }
        }
    };
    // Bites taken out of the edge, and lobes broken outward: the slab is not symmetrical.
    for (let bite = 0; bite < 2 + (next() % 2); bite++) {
        const atEdge = cellInBand(450, 950);
        if (atEdge)
            disc(atEdge.x, atEdge.z, 6 + (next() % 4), 0);
    }
    for (let lobe = 0; lobe < 1 + (next() % 2); lobe++) {
        const outside = cellInBand(1000, 1500);
        if (outside)
            disc(outside.x, outside.z, 5 + (next() % 4), 1);
    }
    // The starting places are on the slab, with room around them.
    for (const start of START)
        disc(start.x, start.z, 7, 1);
    for (let z = 0; z < DEPTH; z++)
        for (let x = 0; x < WIDTH; x++)
            if (inside[at(x, z)] === 1)
                tops[at(x, z)] = BASE_TOP;
    // Uneven ground: patches raised or sunk by a layer or two, away from the starts.
    for (let patch = 0; patch < 7 + (next() % 4); patch++) {
        const px = 10 + (next() % 80);
        const pz = 10 + (next() % 80);
        if (tops[at(px, pz)] < 0 || nearStart(px, pz, 8))
            continue;
        const change = [1, 1, 2, -1, -1, -2][next() % 6];
        const radius = 3 + (next() % 3);
        for (let z = pz - radius; z <= pz + radius; z++) {
            for (let x = px - radius; x <= px + radius; x++) {
                if (!inTile(x, z) || nearStart(x, z, 6))
                    continue;
                if ((x - px) * (x - px) + (z - pz) * (z - pz) > radius * radius)
                    continue;
                const column = at(x, z);
                if (tops[column] < 0)
                    continue;
                tops[column] = Math.max(BASE_TOP - SINK, Math.min(BASE_TOP + RISE, tops[column] + change));
            }
        }
    }
    // Holes broken clean through, near the edge.
    for (let hole = 0; hole < 1 + (next() % 2); hole++) {
        const spot = cellInBand(300, 800);
        if (!spot || nearStart(spot.x, spot.z, 13))
            continue;
        const radius = 1 + (next() % 2);
        for (let z = spot.z - radius; z <= spot.z + radius; z++) {
            for (let x = spot.x - radius; x <= spot.x + radius; x++) {
                if (!inTile(x, z) || nearStart(x, z, 11))
                    continue;
                if ((x - spot.x) * (x - spot.x) + (z - spot.z) * (z - spot.z) > radius * radius)
                    continue;
                tops[at(x, z)] = -1;
            }
        }
    }
    // A crack running in from the edge.
    const rim = cellInBand(600, 1000);
    if (rim && !nearStart(rim.x, rim.z, 9)) {
        let x = rim.x;
        let z = rim.z;
        const steps = 8 + (next() % 7);
        for (let step = 0; step < steps; step++) {
            if (inTile(x, z) && !nearStart(x, z, 7) && tops[at(x, z)] >= 0)
                tops[at(x, z)] = Math.max(BASE_TOP - 2, tops[at(x, z)] - 1);
            if (next() % 2 === 0)
                x += x < cx ? 1 : x > cx ? -1 : 0;
            else
                z += z < cz ? 1 : z > cz ? -1 : 0;
        }
    }
    layLandmark(id, next, { tops, bottoms });
    // The starting places are flat, and the slab has a ragged underside.
    for (let z = 0; z < DEPTH; z++) {
        for (let x = 0; x < WIDTH; x++) {
            const column = at(x, z);
            const top = tops[column];
            if (top < 0) {
                bottoms[column] = -1;
                continue;
            }
            if (nearStart(x, z, 4))
                tops[column] = BASE_TOP;
            bottoms[column] = tops[column] - 3 - (cellHash(x, z, 5) % 4);
        }
    }
    return { tops, bottoms };
}
/** An open floor under the whole arena: the ground the battle rules were first written on, for tests and tools. */
export function openFloor() {
    return Terrain.flat('earth', GROUND, HEIGHT);
}
const TILES = new Map();
/** The tile of one battle on its own, with no entry card applied. A few are kept, since battles are rebuilt often. */
export function environmentTerrain(id = DEFAULT_ENVIRONMENT, seed = 1) {
    const key = `${id}|${seed}`;
    let tile = TILES.get(key);
    if (tile === undefined) {
        const built = buildTile(id, seed);
        tile = Terrain.fromColumns(built.tops, built.bottoms, 'rock', HEIGHT);
        if (TILES.size >= 24)
            TILES.delete(TILES.keys().next().value);
        TILES.set(key, tile);
    }
    return tile.clone();
}
function index(x, y, z) {
    return (y * DEPTH + z) * WIDTH + x;
}
function protectedCell(x, z) {
    return START.some((start) => Math.abs(x - start.x) <= 4 && Math.abs(z - start.z) <= 4);
}
function removeCell(plan, x, y, z) {
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT || z < 0 || z >= DEPTH)
        return;
    plan.remove.add(index(x, y, z));
}
function removeColumn(plan, x, z, from = 0, to = HEIGHT - 1) {
    for (let y = from; y <= to; y++)
        removeCell(plan, x, y, z);
    if (from === 0 && to === HEIGHT - 1)
        plan.gone.add(z * WIDTH + x);
}
/**
 * Lay one cell `layer` levels above the ground at (x, z). An entry card may
 * not build in either starting place, so a fighter is never walled in or
 * buried where it begins.
 */
function buildCell(plan, x, layer, z, material = 'rock', color) {
    if (x < 0 || x >= WIDTH || layer < 0 || layer >= HEIGHT || z < 0 || z >= DEPTH)
        return;
    if (protectedCell(x, z))
        return;
    plan.add.set(index(x, layer, z), { x, layer, z, material, ...(color === undefined ? {} : { color }) });
}
/** Lay every layer from the ground up to `height` above it. */
function buildUp(plan, x, z, height, material = 'rock', color) {
    for (let layer = 0; layer < height; layer++)
        buildCell(plan, x, layer, z, material, color);
}
/** A block standing `height` layers over a rectangle of the ground. */
function buildBlock(plan, x0, z0, width, depth, height, material = 'rock', color) {
    for (let z = z0; z < z0 + depth; z++)
        for (let x = x0; x < x0 + width; x++)
            buildUp(plan, x, z, height, material, color);
}
function mirrored(side, x) {
    return side === 0 ? x : WIDTH - 1 - x;
}
/** Mirror a rectangle of the arena's left half onto the right for the other side. */
function mirroredX(side, x0, width) {
    return side === 0 ? x0 : WIDTH - x0 - width;
}
function planFoldedCauseway(plan, side) {
    // Two long ramparts with a central gap, each ending in a redoubt.
    for (let x = 4; x <= 46; x++) {
        if (x >= 24 && x <= 31)
            continue;
        for (const z of [28, 72])
            for (let y = 0; y < 4; y++)
                buildCell(plan, mirrored(side, x), y, z, 'rock');
    }
    for (const [x, z] of [
        [6, 28],
        [6, 72],
        [42, 28],
        [42, 72],
    ]) {
        buildBlock(plan, mirroredX(side, x - 1, 5), z - 2, 5, 5, 5, 'rock');
    }
    // A wide causeway between them, and a spur running out toward the middle.
    for (let x = 8; x <= 46; x++)
        for (let z = 46; z <= 54; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'rock');
    for (let x = 46; x <= 62; x++)
        for (let z = 48; z <= 52; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'rock');
    // Red crystal set along the causeway, and capping each rampart.
    for (let x = 10; x <= 44; x += 6) {
        buildCell(plan, mirrored(side, x), 0, 50, 'crystal', 'red');
        buildCell(plan, mirrored(side, x), 0, x % 12 === 4 ? 47 : 53, 'crystal', 'red');
    }
    for (let x = 14; x <= 38; x += 12)
        for (const z of [28, 72])
            buildCell(plan, mirrored(side, x), 4, z, 'crystal', 'red');
}
function planEntropicScar(plan) {
    // A deep scar through the middle of the arena, and two side scars: removals,
    // so they win over other entry terrain in the same cells. A narrow land
    // bridge is left in the middle of the scar, so the two halves can still be
    // crossed on foot.
    for (let x = 44; x <= 56; x++) {
        for (let z = 18; z <= 82; z++) {
            if (z >= 48 && z <= 52)
                continue;
            removeColumn(plan, x, z);
        }
    }
    // The side scars stop short of the starting places.
    for (let x = 2; x <= 22; x++) {
        for (let z = 46; z <= 54; z++)
            removeColumn(plan, x, z);
    }
    for (let x = 78; x <= 98; x++) {
        for (let z = 46; z <= 54; z++)
            removeColumn(plan, x, z);
    }
    // Four pits near the corners.
    for (const [x, z] of [
        [18, 20],
        [18, 80],
        [82, 20],
        [82, 80],
    ]) {
        for (let dx = -3; dx <= 3; dx++)
            for (let dz = -3; dz <= 3; dz++)
                if (dx * dx + dz * dz <= 10)
                    removeColumn(plan, x + dx, z + dz);
    }
}
function planTemporalFoundation(plan, side) {
    // A broad metal foundation with a raised deck, and two anchor piers.
    for (let x = 4; x <= 44; x++)
        for (let z = 30; z <= 70; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'metal');
    for (let x = 12; x <= 36; x++)
        for (let z = 40; z <= 60; z++)
            buildCell(plan, mirrored(side, x), 1, z, 'metal');
    for (let x = 18; x <= 30; x++)
        for (let z = 44; z <= 56; z++)
            buildCell(plan, mirrored(side, x), 2, z, 'metal');
    for (const z of [32, 68])
        buildBlock(plan, mirroredX(side, 7, 7), z - 3, 7, 7, 5, 'metal');
    // A bridge out toward the middle.
    for (let x = 44; x <= 62; x++)
        for (let z = 47; z <= 53; z++)
            buildCell(plan, mirrored(side, x), 0, z, 'metal');
    // Crystal nodes across the foundation.
    for (let x = 8; x <= 40; x += 4)
        for (let z = 34; z <= 66; z += 4)
            if ((x + z) % 8 === 0)
                buildCell(plan, mirrored(side, x), 0, z, 'crystal', 'blue');
}
function planHuntersPerch(plan, side) {
    // Two high perches, each with a stepped apron to climb, long walls, and a covered tunnel.
    for (const [x0, z0] of [
        [4, 14],
        [4, 78],
    ]) {
        const px = mirroredX(side, x0, 9);
        buildBlock(plan, px, z0, 9, 9, 8, 'rock');
        for (let z = z0 - 2; z < z0 + 11; z++) {
            for (let x = px - 2; x < px + 11; x++) {
                if (x >= px && x < px + 9 && z >= z0 && z < z0 + 9)
                    continue;
                buildUp(plan, x, z, 2, 'rock');
            }
        }
        for (let z = z0 - 1; z < z0 + 10; z++)
            for (let x = px - 1; x < px + 10; x++)
                if (!(x >= px && x < px + 9 && z >= z0 && z < z0 + 9))
                    buildUp(plan, x, z, 4, 'rock');
    }
    for (let x = 2; x <= 36; x++) {
        for (const z of [38, 62])
            buildUp(plan, mirrored(side, x), z, 3, 'rock');
    }
    for (let x = 8; x <= 34; x++) {
        for (let z = 42; z <= 58; z++)
            buildCell(plan, mirrored(side, x), 5, z, 'rock');
    }
    for (let x = 12; x <= 30; x += 6)
        buildCell(plan, mirrored(side, x), 0, 50, 'crystal', 'green');
    for (let x = 14; x <= 28; x += 7)
        buildCell(plan, mirrored(side, x), 6, 50, 'crystal', 'green');
}
function planDimensionalLattice(plan, side) {
    // Five metal pillars of different heights, linked by high walkways, with ramps up.
    const pillars = [
        [4, 22, 3],
        [18, 40, 5],
        [4, 62, 3],
        [30, 56, 4],
        [30, 20, 2],
        [16, 70, 4],
    ];
    for (const [x0, z0, height] of pillars)
        buildBlock(plan, mirroredX(side, x0, 9), z0, 9, 9, height, 'metal');
    // Walkways at the third level, joining the taller pillars.
    for (let x = 12; x <= 30; x++)
        for (let z = 44; z <= 48; z++)
            buildCell(plan, mirrored(side, x), 3, z, 'metal');
    for (let z = 24; z <= 62; z++)
        for (let x = 6; x <= 10; x++)
            buildCell(plan, mirrored(side, x), 3, z, 'metal');
    // A ramp up to the nearest pillar, one step at a time.
    for (let x = 12; x <= 18; x++)
        for (let z = 42; z <= 50; z++)
            buildUp(plan, mirrored(side, x), z, x - 11, 'metal');
    for (let x = 8; x <= 32; x += 8)
        buildCell(plan, mirrored(side, x), 0, 32, 'crystal', 'yellow');
    for (const [x0, z0, height] of pillars)
        buildCell(plan, mirrored(side, x0 + 4), height, z0 + 4, 'crystal', 'yellow');
}
function planParadoxWeb(plan, side) {
    // A wide covered gallery over crystal chambers, walls down each side, and a lower arcade beyond.
    for (let x = 4; x <= 44; x++) {
        for (const z of [36, 64])
            buildUp(plan, mirrored(side, x), z, 5, 'rock');
    }
    for (let x = 6; x <= 44; x++)
        for (let z = 36; z <= 64; z++)
            buildCell(plan, mirrored(side, x), 5, z, 'rock');
    for (let x = 8; x <= 42; x += 6)
        for (let z = 40; z <= 60; z += 6)
            buildCell(plan, mirrored(side, x), 0, z, 'crystal', 'purple');
    for (let x = 6; x <= 40; x += 8)
        buildCell(plan, mirrored(side, x), 6, 50, 'crystal', 'purple');
    for (let x = 46; x <= 60; x++) {
        for (const z of [44, 56])
            buildUp(plan, mirrored(side, x), z, 3, 'rock');
    }
    for (let x = 46; x <= 60; x++)
        for (let z = 44; z <= 56; z++)
            buildCell(plan, mirrored(side, x), 3, z, 'rock');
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
/**
 * Apply a plan to a terrain. Removals go first, so they win over every
 * addition. Additions stand on the ground the arena has at each cell; over
 * the sky they stand on a foundation of their own, so an entry card can build
 * out past the tile's edge.
 */
function applyPlan(terrain, plan) {
    for (const index of plan.remove) {
        const y = Math.floor(index / (WIDTH * DEPTH));
        const z = Math.floor(index / WIDTH) % DEPTH;
        const x = index % WIDTH;
        terrain.clear(x, y, z);
    }
    // The ground each addition stands on, once the removals are done.
    const surfaces = new Int16Array(WIDTH * DEPTH);
    const founded = new Set();
    for (let z = 0; z < DEPTH; z++)
        for (let x = 0; x < WIDTH; x++)
            surfaces[z * WIDTH + x] = terrain.topSolidY(x, z) + 1;
    for (const edit of plan.add.values()) {
        const column = edit.z * WIDTH + edit.x;
        if (plan.gone.has(column))
            continue;
        if (surfaces[column] > 0 || founded.has(column))
            continue;
        // Nothing to stand on here: lay a foundation of stone at the tile's ground level.
        founded.add(column);
        for (let y = GROUND - FOUNDATION; y < GROUND; y++)
            terrain.set(edit.x, y, edit.z, 'rock');
        surfaces[column] = GROUND;
    }
    for (const edit of plan.add.values()) {
        if (plan.gone.has(edit.z * WIDTH + edit.x))
            continue;
        const surface = surfaces[edit.z * WIDTH + edit.x];
        if (surface <= 0)
            continue;
        const y = surface + edit.layer;
        if (y >= HEIGHT)
            continue;
        terrain.set(edit.x, y, edit.z, edit.material, edit.color === undefined ? {} : { color: edit.color });
    }
}
/**
 * The arena for a battle: its tile, generated from the seed, reshaped by the
 * entry cards in the order given. The fighter on side 0 is listed first, so a
 * later card's additions overwrite an earlier one's where they meet.
 */
export function arenaTerrain(id, seed = 1, entries = []) {
    const terrain = environmentTerrain(environmentFor(id, seed).id, seed);
    if (entries.length === 0)
        return terrain;
    const plan = { remove: new Set(), gone: new Set(), add: new Map() };
    for (const entry of entries)
        planEntry(plan, entry.plan, entry.owner);
    applyPlan(terrain, plan);
    return terrain;
}
