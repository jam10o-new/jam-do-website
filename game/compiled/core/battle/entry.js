import { Terrain } from './terrain.js';
export const ENTRY_CARDS = {
    red: { id: 'entry-red', name: 'Folded Causeway', color: 'red', soulCost: 1 },
    orange: { id: 'entry-orange', name: 'Entropic Scar', color: 'orange', soulCost: 1 },
    blue: { id: 'entry-blue', name: 'Temporal Foundation', color: 'blue', soulCost: 1 },
    green: { id: 'entry-green', name: "Hunter's Perch", color: 'green', soulCost: 1 },
    yellow: { id: 'entry-yellow', name: 'Dimensional Lattice', color: 'yellow', soulCost: 1 },
    purple: { id: 'entry-purple', name: 'Paradox Web', color: 'purple', soulCost: 1 },
};
const WIDTH = 100;
const DEPTH = 100;
const HEIGHT = 20;
const GROUND = 10;
const START = [
    { x: 30, z: 50 },
    { x: 70, z: 50 },
];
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
function removeColumn(plan, x, z, from = 0, to = GROUND - 1) {
    for (let y = from; y <= to; y++)
        removeCell(plan, x, y, z);
}
function buildCell(plan, x, y, z, material = 'rock', color) {
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT || z < 0 || z >= DEPTH)
        return;
    if (y >= GROUND && protectedCell(x, z))
        return;
    plan.add.set(index(x, y, z), { x, y, z, material, ...(color === undefined ? {} : { color }) });
}
function mirrored(side, x) {
    return side === 0 ? x : WIDTH - 1 - x;
}
function planRed(plan, side) {
    // Two long ridges with a central gap; a low raised causeway between them.
    for (let x = 10; x <= 45; x++) {
        if (x >= 25 && x <= 30)
            continue;
        for (const z of [30, 70]) {
            for (let y = GROUND; y < GROUND + 3; y++)
                buildCell(plan, mirrored(side, x), y, z, 'rock');
        }
    }
    for (let x = 12; x <= 45; x++) {
        for (let z = 48; z <= 52; z++)
            buildCell(plan, mirrored(side, x), GROUND, z, 'rock');
    }
    for (let x = 16; x <= 40; x += 8)
        buildCell(plan, mirrored(side, x), GROUND, 50, 'crystal', 'red');
}
function planOrange(plan) {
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
function planBlue(plan, side) {
    // A raised foundation and a bridge toward the centre.
    for (let x = 10; x <= 40; x++) {
        for (let z = 38; z <= 62; z++)
            buildCell(plan, mirrored(side, x), GROUND, z, 'metal');
    }
    for (let x = 15; x <= 30; x++) {
        for (let z = 45; z <= 55; z++)
            buildCell(plan, mirrored(side, x), GROUND + 1, z, 'metal');
    }
    for (let x = 40; x <= 56; x++) {
        for (let z = 49; z <= 51; z++)
            buildCell(plan, mirrored(side, x), GROUND, z, 'metal');
    }
    // Crystal nodes on the foundation.
    for (let x = 16; x <= 34; x += 6) {
        for (let z = 42; z <= 58; z += 8)
            buildCell(plan, mirrored(side, x), GROUND, z, 'crystal', 'blue');
    }
}
function planGreen(plan, side) {
    // High perches, a low covered tunnel, and side cover.
    for (const [x0, z0] of [
        [8, 20],
        [8, 74],
    ]) {
        for (let x = x0; x < x0 + 7; x++) {
            for (let z = z0; z < z0 + 7; z++) {
                for (let y = GROUND; y < GROUND + 7; y++)
                    buildCell(plan, mirrored(side, x), y, z, 'rock');
            }
        }
    }
    for (let x = 6; x <= 34; x++) {
        for (const z of [40, 60]) {
            for (let y = GROUND; y < GROUND + 3; y++)
                buildCell(plan, mirrored(side, x), y, z, 'rock');
        }
    }
    // A roof over the middle, leaving a walkable tunnel.
    for (let x = 10; x <= 30; x++) {
        for (let z = 44; z <= 56; z++)
            buildCell(plan, mirrored(side, x), GROUND + 4, z, 'rock');
    }
    for (let x = 14; x <= 26; x += 6)
        buildCell(plan, mirrored(side, x), GROUND, 50, 'crystal', 'green');
}
function planYellow(plan, side) {
    // Separated pillars and platforms, with one low ramp.
    const columns = [
        [12, 25, 3],
        [25, 45, 4],
        [12, 65, 3],
        [33, 55, 2],
    ];
    for (const [x0, z0, height] of columns) {
        for (let x = x0; x < x0 + 7; x++) {
            for (let z = z0; z < z0 + 7; z++) {
                for (let y = GROUND; y < GROUND + height; y++)
                    buildCell(plan, mirrored(side, x), y, z, 'metal');
            }
        }
    }
    // A one-step approach to the nearest pillar.
    for (let x = 19; x <= 25; x++) {
        for (let z = 46; z <= 54; z++)
            buildCell(plan, mirrored(side, x), GROUND, z, 'metal');
    }
    for (let x = 14; x <= 28; x += 7)
        buildCell(plan, mirrored(side, x), GROUND, 29, 'crystal', 'yellow');
}
function planPurple(plan, side) {
    // A covered corridor with crystal chambers.
    for (let x = 8; x <= 38; x++) {
        for (const z of [40, 60]) {
            for (let y = GROUND; y < GROUND + 4; y++)
                buildCell(plan, mirrored(side, x), y, z, 'rock');
        }
    }
    for (let x = 10; x <= 38; x++) {
        for (let z = 40; z <= 60; z++)
            buildCell(plan, mirrored(side, x), GROUND + 4, z, 'rock');
    }
    for (let x = 14; x <= 32; x += 6) {
        for (let z = 44; z <= 56; z += 6)
            buildCell(plan, mirrored(side, x), GROUND, z, 'crystal', 'purple');
    }
}
function planEntry(plan, color, side) {
    switch (color) {
        case 'red':
            planRed(plan, side);
            break;
        case 'orange':
            planOrange(plan);
            break;
        case 'blue':
            planBlue(plan, side);
            break;
        case 'green':
            planGreen(plan, side);
            break;
        case 'yellow':
            planYellow(plan, side);
            break;
        case 'purple':
            planPurple(plan, side);
            break;
    }
}
/**
 * Build the arena from two entry cards. The base is twenty solid ground layers
 * with twelve layers of air above it. Removals from either card win over all
 * additions.
 */
const TEMPLATES = new Map();
function buildEntry(terrain, colors) {
    const plan = { remove: new Set(), add: new Map() };
    planEntry(plan, colors[0], 0);
    planEntry(plan, colors[1], 1);
    for (const index of plan.remove) {
        const y = Math.floor(index / (WIDTH * DEPTH));
        const z = Math.floor(index / WIDTH) % DEPTH;
        const x = index % WIDTH;
        terrain.clear(x, y, z);
    }
    for (const [index, edit] of plan.add) {
        if (plan.remove.has(index))
            continue;
        terrain.set(edit.x, edit.y, edit.z, edit.material, edit.color === undefined ? {} : { color: edit.color });
    }
    return terrain;
}
export function entryTerrain(colors, base) {
    if (base !== undefined)
        return buildEntry(base, colors);
    const key = `${colors[0]}|${colors[1]}`;
    let template = TEMPLATES.get(key);
    if (template === undefined) {
        template = buildEntry(Terrain.flat('earth', GROUND, HEIGHT), colors);
        TEMPLATES.set(key, template);
    }
    return template.clone();
}
