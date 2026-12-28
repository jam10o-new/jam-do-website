export const TERRAIN_WIDTH = 100;
export const TERRAIN_DEPTH = 100;
/** Ten layers of floor, then room above it for a giant fallen column and what entry cards build on top. */
export const TERRAIN_HEIGHT = 28;
export const UNIT = 16;
export const UNIT_HALF = UNIT / 2;
export const MATERIALS = {
    empty: { solid: false, mass: 0, chroma: 0, color: null },
    earth: { solid: true, mass: 1, chroma: 0, color: null },
    rock: { solid: true, mass: 2, chroma: 0, color: null },
    crystal: { solid: true, mass: 1, chroma: 5, color: 'purple' },
    metal: { solid: true, mass: 3, chroma: 0, color: null },
};
const MATERIAL_INDEX = {
    empty: 0,
    earth: 1,
    rock: 2,
    crystal: 3,
    metal: 4,
};
const MATERIAL_BY_INDEX = ['empty', 'earth', 'rock', 'crystal', 'metal'];
const COLOR_INDEX = { purple: 0, red: 1, blue: 2, green: 3, yellow: 4, orange: 5 };
const COLOR_BY_INDEX = ['purple', 'red', 'blue', 'green', 'yellow', 'orange'];
/** Exact integer square root, matching the battle's arithmetic. */
export function isqrt(n) {
    if (n <= 0)
        return 0;
    let x = n;
    let y = Math.floor((x + 1) / 2);
    while (y < x) {
        x = y;
        y = Math.floor((x + Math.floor(n / x)) / 2);
    }
    return x;
}
/** Solid cell counts are shared by every clone of the same base grid. */
const BASE_SOLID_COUNTS = new WeakMap();
/** Base chroma indices are shared by every clone of the same base grid. */
const BASE_CHROMA_CELLS = new WeakMap();
function baseChromaCells(chroma) {
    let cells = BASE_CHROMA_CELLS.get(chroma);
    if (cells === undefined) {
        const found = [];
        for (let index = 0; index < chroma.length; index++)
            if (chroma[index] > 0)
                found.push(index);
        cells = found;
        BASE_CHROMA_CELLS.set(chroma, cells);
    }
    return cells;
}
/**
 * A layered voxel terrain. Cells are addressed by integer world-unit
 * coordinates. A cell at y = 0 occupies the vertical range [0, 1).
 *
 * The immutable base grid is shared by every clone; edits live in a small
 * overlay. Cloning a terrain therefore copies only the cells that have been
 * changed, which matters because the battle rebuilds a timeline many times.
 */
export class Terrain {
    width;
    depth;
    height;
    /** The highest solid cell currently present. Updated conservatively. */
    highestSolidY = -1;
    #baseSolid;
    #baseMaterial;
    #baseMass;
    #baseChroma;
    #baseColor;
    #overlay;
    /** Chroma-bearing overlay cells, so a local affinity scan never walks empty rock. */
    #chromaOverlay;
    constructor(options = {}) {
        this.width = options.width ?? TERRAIN_WIDTH;
        this.depth = options.depth ?? TERRAIN_DEPTH;
        this.height = options.height ?? TERRAIN_HEIGHT;
        if (options.base !== undefined) {
            this.#baseSolid = options.base.solid;
            this.#baseMaterial = options.base.material;
            this.#baseMass = options.base.mass;
            this.#baseChroma = options.base.chroma;
            this.#baseColor = options.base.color;
        }
        else {
            const cells = this.width * this.depth * this.height;
            this.#baseSolid = new Uint8Array(cells);
            this.#baseMaterial = new Uint8Array(cells);
            this.#baseMass = new Uint16Array(cells);
            this.#baseChroma = new Uint16Array(cells);
            this.#baseColor = new Uint8Array(cells).fill(255);
        }
        this.#overlay = new Map();
        this.#chromaOverlay = new Map();
    }
    /** A flat floor at the bottom of the arena. */
    static flat(material = 'earth', top = 1, height) {
        const terrain = new Terrain({ height: height ?? Math.max(1, top) });
        const spec = MATERIALS[material];
        for (let y = 0; y < top; y++) {
            for (let z = 0; z < terrain.depth; z++) {
                for (let x = 0; x < terrain.width; x++) {
                    const index = terrain.index(x, y, z);
                    terrain.#baseSolid[index] = 1;
                    terrain.#baseMaterial[index] = MATERIAL_INDEX[material];
                    terrain.#baseMass[index] = spec.mass;
                    terrain.#baseChroma[index] = spec.chroma;
                    terrain.#baseColor[index] = spec.color === null ? 255 : COLOR_INDEX[spec.color];
                }
            }
        }
        terrain.highestSolidY = top - 1;
        return terrain;
    }
    /**
     * A terrain made of solid columns, each from a bottom layer to a top layer,
     * or empty where the top is -1. The columns go straight into the shared
     * base grid, so clones of the terrain share them. This is how an arena
     * tile is built: a broken slab with an uneven top and underside.
     */
    static fromColumns(tops, bottoms, material = 'rock', height = TERRAIN_HEIGHT) {
        const terrain = new Terrain({ height });
        const spec = MATERIALS[material];
        let highest = -1;
        for (let z = 0; z < terrain.depth; z++) {
            for (let x = 0; x < terrain.width; x++) {
                const column = z * terrain.width + x;
                const top = tops[column] ?? -1;
                if (top < 0)
                    continue;
                const bottom = Math.max(0, Math.min(top, bottoms[column] ?? top));
                for (let y = bottom; y <= Math.min(top, height - 1); y++) {
                    const index = terrain.index(x, y, z);
                    terrain.#baseSolid[index] = 1;
                    terrain.#baseMaterial[index] = MATERIAL_INDEX[material];
                    terrain.#baseMass[index] = spec.mass;
                    terrain.#baseChroma[index] = spec.chroma;
                    terrain.#baseColor[index] = spec.color === null ? 255 : COLOR_INDEX[spec.color];
                }
                if (top > highest)
                    highest = top;
            }
        }
        terrain.highestSolidY = highest;
        return terrain;
    }
    clone() {
        const terrain = new Terrain({
            width: this.width,
            depth: this.depth,
            height: this.height,
            base: {
                solid: this.#baseSolid,
                material: this.#baseMaterial,
                mass: this.#baseMass,
                chroma: this.#baseChroma,
                color: this.#baseColor,
            },
        });
        terrain.#overlay = new Map(this.#overlay);
        terrain.#chromaOverlay = new Map(this.#chromaOverlay);
        terrain.highestSolidY = this.highestSolidY;
        return terrain;
    }
    /** Solid cells in the immutable base grid, for measuring how much arena remains. */
    baseSolidCells() {
        let count = BASE_SOLID_COUNTS.get(this.#baseSolid);
        if (count === undefined) {
            count = 0;
            for (let index = 0; index < this.#baseSolid.length; index++)
                if (this.#baseSolid[index] === 1)
                    count += 1;
            BASE_SOLID_COUNTS.set(this.#baseSolid, count);
        }
        return count;
    }
    index(x, y, z) {
        return (y * this.depth + z) * this.width + x;
    }
    inBounds(x, y, z) {
        return x >= 0 && y >= 0 && z >= 0 && x < this.width && y < this.height && z < this.depth;
    }
    isSolid(x, y, z) {
        if (!this.inBounds(x, y, z))
            return false;
        const index = this.index(x, y, z);
        const edit = this.#overlay.get(index);
        return edit === undefined ? this.#baseSolid[index] === 1 : edit.solid;
    }
    materialAt(x, y, z) {
        if (!this.inBounds(x, y, z))
            return 'empty';
        const index = this.index(x, y, z);
        const edit = this.#overlay.get(index);
        if (edit !== undefined)
            return edit.material;
        return MATERIAL_BY_INDEX[this.#baseMaterial[index]] ?? 'empty';
    }
    massAt(x, y, z) {
        if (!this.inBounds(x, y, z))
            return 0;
        const index = this.index(x, y, z);
        const edit = this.#overlay.get(index);
        return edit === undefined ? this.#baseMass[index] : edit.mass;
    }
    chromaAt(x, y, z) {
        if (!this.inBounds(x, y, z))
            return 0;
        const index = this.index(x, y, z);
        const edit = this.#overlay.get(index);
        return edit === undefined ? this.#baseChroma[index] : edit.chroma;
    }
    colorAt(x, y, z) {
        if (!this.inBounds(x, y, z))
            return null;
        const index = this.index(x, y, z);
        const edit = this.#overlay.get(index);
        const colorIndex = edit === undefined ? this.#baseColor[index] : edit.colorIndex;
        return colorIndex === 255 ? null : (COLOR_BY_INDEX[colorIndex] ?? null);
    }
    set(x, y, z, material, options = {}) {
        if (!this.inBounds(x, y, z))
            return;
        const index = this.index(x, y, z);
        const spec = MATERIALS[material];
        const color = options.color === undefined ? spec.color : options.color;
        this.#overlay.set(index, {
            solid: spec.solid,
            material,
            mass: spec.mass,
            chroma: spec.chroma,
            colorIndex: color === null || color === undefined ? 255 : (COLOR_INDEX[color] ?? 255),
        });
        if (spec.chroma > 0)
            this.#chromaOverlay.set(index, spec.chroma);
        else
            this.#chromaOverlay.delete(index);
        if (spec.solid && y > this.highestSolidY)
            this.highestSolidY = y;
    }
    clear(x, y, z) {
        if (!this.inBounds(x, y, z))
            return;
        const index = this.index(x, y, z);
        this.#overlay.set(index, {
            solid: false,
            material: 'empty',
            mass: 0,
            chroma: 0,
            colorIndex: 255,
        });
        this.#chromaOverlay.delete(index);
    }
    /** The solid cells in one column, as a 32-bit mask. */
    columnMask(x, z) {
        let mask = 0;
        for (let y = 0; y < this.height; y++)
            if (this.isSolid(x, y, z))
                mask |= 1 << y;
        return mask;
    }
    /** Highest solid y in a column, or -1. */
    topSolidY(x, z) {
        for (let y = this.height - 1; y >= 0; y--)
            if (this.isSolid(x, y, z))
                return y;
        return -1;
    }
    /** The first solid cell at or below `y` in cell coordinates, or -1. */
    floorBelow(x, z, y) {
        for (let cell = Math.min(this.height - 1, Math.floor(y)); cell >= 0; cell--) {
            if (this.isSolid(x, cell, z))
                return cell;
        }
        return -1;
    }
    /** The first solid cell strictly above `y` in cell coordinates, or -1. */
    ceilingAbove(x, z, y) {
        for (let cell = Math.max(0, Math.floor(y) + 1); cell < this.height; cell++) {
            if (this.isSolid(x, cell, z))
                return cell;
        }
        return -1;
    }
    /** The walkable surface under a point, in subunits. Respects tunnels and overhangs. */
    supportY(x, z, y) {
        const feet = Math.floor((y + UNIT - 1) / UNIT) - 1;
        for (let cell = Math.min(this.height - 1, Math.max(0, feet)); cell >= 0; cell--) {
            if (this.isSolid(x, cell, z))
                return (cell + 1) * UNIT;
        }
        return -1;
    }
    /** The walkable surface at a world cell, in subunits: top solid + one cell, or -1 for a hole. */
    surfaceY(x, z) {
        const top = this.topSolidY(x, z);
        return top < 0 ? -1 : (top + 1) * UNIT;
    }
    /** Whether a terrain-space point (subunits) is inside a solid cell. */
    solidAtPoint(point) {
        return this.isSolid(Math.floor(point.x / UNIT), Math.floor(point.y / UNIT), Math.floor(point.z / UNIT));
    }
    /**
     * A 3D line-of-sight test. The endpoints are not checked; every cell the
     * segment passes through between them is. A solid cell blocks sight.
     */
    lineOfSight(from, to) {
        if (this.highestSolidY < 0)
            return true;
        const ceiling = (this.highestSolidY + 1) * UNIT;
        if (from.y >= ceiling && to.y >= ceiling)
            return true;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dz = to.z - from.z;
        const distance = isqrt(dx * dx + dy * dy + dz * dz);
        if (distance === 0)
            return true;
        const steps = Math.max(1, Math.floor(distance / UNIT_HALF));
        for (let i = 1; i < steps; i++) {
            const x = from.x + Math.floor((dx * i) / steps);
            const y = from.y + Math.floor((dy * i) / steps);
            const z = from.z + Math.floor((dz * i) / steps);
            if (this.solidAtPoint({ x, y, z }))
                return false;
        }
        return true;
    }
    /**
     * Walk solid Mass cells outward from a point, nearest ring first, and stop as
     * soon as `visit` returns false. This replaces a full bounding-box scan and
     * sort: extraction usually needs a handful of cells, not the whole volume.
     */
    #walkMass(origin, radius, exclude, visit) {
        const limit = radius * radius;
        const originCellX = Math.floor(origin.x / UNIT);
        const originCellZ = Math.floor(origin.z / UNIT);
        const maxRing = Math.floor((radius + UNIT - 1) / UNIT) + 1;
        for (let ring = 0; ring <= maxRing; ring++) {
            const ringCells = [];
            const minX = Math.max(0, originCellX - ring);
            const maxX = Math.min(this.width - 1, originCellX + ring);
            const minZ = Math.max(0, originCellZ - ring);
            const maxZ = Math.min(this.depth - 1, originCellZ + ring);
            const addColumn = (x, z) => {
                const columnTop = this.topSolidY(x, z);
                if (columnTop < 0)
                    return;
                // The solid cells nearest the origin's height come first.
                const from = Math.min(columnTop, Math.floor(origin.y / UNIT) + 20);
                for (let y = from; y >= 0; y--) {
                    const mass = this.massAt(x, y, z);
                    if (mass <= 0)
                        continue;
                    const dx = x * UNIT + UNIT_HALF - origin.x;
                    const dy = y * UNIT + UNIT_HALF - origin.y;
                    const dz = z * UNIT + UNIT_HALF - origin.z;
                    const distanceSquared = dx * dx + dy * dy + dz * dz;
                    if (distanceSquared > limit)
                        continue;
                    if (exclude !== undefined) {
                        const ex = x * UNIT + UNIT_HALF - exclude.x;
                        const ey = y * UNIT + UNIT_HALF - exclude.y;
                        const ez = z * UNIT + UNIT_HALF - exclude.z;
                        if (ex * ex + ey * ey + ez * ez < UNIT * UNIT)
                            continue;
                    }
                    ringCells.push({ x, y, z, material: this.materialAt(x, y, z), mass, distanceSquared });
                }
            };
            for (let x = minX; x <= maxX; x++) {
                addColumn(x, minZ);
                if (maxZ !== minZ)
                    addColumn(x, maxZ);
            }
            for (let z = minZ + 1; z < maxZ; z++) {
                addColumn(minX, z);
                if (maxX !== minX)
                    addColumn(maxX, z);
            }
            ringCells.sort((a, b) => a.distanceSquared - b.distanceSquared || a.y - b.y || a.z - b.z || a.x - b.x);
            for (const cell of ringCells) {
                if (!visit(cell))
                    return;
            }
        }
    }
    /** Every solid cell with Mass within a radius (subunits), nearest first. */
    massCells(origin, radius, exclude) {
        const cells = [];
        this.#walkMass(origin, radius, exclude, (cell) => {
            cells.push(cell);
            return true;
        });
        return cells;
    }
    /** Chroma values by colour in a radius. */
    chromaColorTotals(origin, radius) {
        const totals = new Map();
        const limit = radius * radius;
        const plane = this.width * this.depth;
        const visit = (index, value) => {
            if (value <= 0)
                return;
            const x = index % this.width;
            const z = Math.floor(index / this.width) % this.depth;
            const y = Math.floor(index / plane);
            const dx = x * UNIT + UNIT_HALF - origin.x;
            const dy = y * UNIT + UNIT_HALF - origin.y;
            const dz = z * UNIT + UNIT_HALF - origin.z;
            if (dx * dx + dy * dy + dz * dz > limit)
                return;
            const color = this.colorAt(x, y, z);
            if (color === null)
                return;
            totals.set(color, (totals.get(color) ?? 0) + value);
        };
        // Base chroma is shared by every clone and is normally absent; overlay
        // chroma is sparse, so the scan touches only cells that can matter.
        for (const index of baseChromaCells(this.#baseChroma)) {
            if (!this.#overlay.has(index))
                visit(index, this.#baseChroma[index]);
        }
        for (const [index, value] of this.#chromaOverlay)
            visit(index, value);
        return totals;
    }
    /** The dominant chroma colour in a radius, weighted by chroma value. */
    dominantChromaColor(origin, radius) {
        const totals = this.chromaColorTotals(origin, radius);
        let best = null;
        let bestValue = 0;
        for (const [color, value] of totals) {
            if (value > bestValue) {
                best = color;
                bestValue = value;
            }
        }
        return best;
    }
    /** How much Mass is available within a radius. */
    massInRadius(origin, radius, exclude) {
        return this.massCells(origin, radius, exclude).reduce((sum, cell) => sum + cell.mass, 0);
    }
    /** Whether at least `needed` Mass is within a radius, stopping as soon as it is. */
    massAvailable(origin, radius, needed, exclude) {
        if (needed <= 0)
            return 0;
        let total = 0;
        this.#walkMass(origin, radius, exclude, (cell) => {
            total += cell.mass;
            return total < needed;
        });
        return total;
    }
    /** Whether at least `needed` Chromatic Mass is within a radius. */
    chromaticMassAvailable(origin, radius, needed, exclude) {
        if (needed <= 0)
            return 0;
        let total = 0;
        this.#walkMass(origin, radius, exclude, (cell) => {
            if (cell.material !== 'crystal' && cell.material !== 'metal')
                return true;
            total += Math.max(1, Math.floor(cell.mass / 2));
            return total < needed;
        });
        return total;
    }
    /**
     * Consume Mass from the nearest cells first. One point of Mass removes one
     * unit of material mass. Returns how much was actually consumed. A cell that
     * reaches zero Mass is cleared.
     */
    consumeMass(origin, radius, amount, exclude) {
        let remaining = amount;
        this.#walkMass(origin, radius, exclude, (cell) => {
            if (remaining <= 0)
                return false;
            const available = this.massAt(cell.x, cell.y, cell.z);
            const take = Math.min(available, remaining);
            remaining -= take;
            if (available - take <= 0)
                this.clear(cell.x, cell.y, cell.z);
            else {
                const index = this.index(cell.x, cell.y, cell.z);
                const edit = this.#overlay.get(index) ?? this.#baseCell(index);
                this.#overlay.set(index, { ...edit, mass: available - take });
            }
            return remaining > 0;
        });
        return amount - remaining;
    }
    #baseCell(index) {
        const material = MATERIAL_BY_INDEX[this.#baseMaterial[index]] ?? 'empty';
        return {
            solid: this.#baseSolid[index] === 1,
            material,
            mass: this.#baseMass[index],
            chroma: this.#baseChroma[index],
            colorIndex: this.#baseColor[index],
        };
    }
    /** How much Chromatic Mass the terrain holds in a radius. */
    chromaticMassInRadius(origin, radius, exclude) {
        let total = 0;
        for (const cell of this.massCells(origin, radius, exclude)) {
            if (cell.material === 'crystal' || cell.material === 'metal')
                total += Math.max(1, Math.floor(cell.mass / 2));
        }
        return total;
    }
    /**
     * Consume Chromatic Mass from nearby crystal/metal. This is a separate
     * resource from Mass and is not destroyed by ordinary Mass consumption.
     */
    consumeChromaticMass(origin, radius, amount, exclude) {
        let remaining = amount;
        for (const cell of this.massCells(origin, radius, exclude)) {
            if (remaining <= 0)
                break;
            if (cell.material !== 'crystal' && cell.material !== 'metal')
                continue;
            const available = Math.max(1, Math.floor(cell.mass / 2));
            const take = Math.min(available, remaining);
            remaining -= take;
            const nextMass = Math.max(0, cell.mass - Math.floor((take + 1) / 2));
            if (nextMass <= 0)
                this.clear(cell.x, cell.y, cell.z);
            else {
                const index = this.index(cell.x, cell.y, cell.z);
                const edit = this.#overlay.get(index) ?? this.#baseCell(index);
                this.#overlay.set(index, { ...edit, mass: nextMass });
            }
        }
        return amount - remaining;
    }
    /**
     * Harvest chroma from nearby chroma-bearing cells. This is explicit: Mass
     * consumption and terrain destruction do not release chroma. The chroma is
     * drained without removing the terrain.
     */
    harvestChroma(origin, radius, amount) {
        let remaining = amount;
        const colors = [];
        const cells = this.massCells(origin, radius).filter((cell) => this.chromaAt(cell.x, cell.y, cell.z) > 0);
        for (const cell of cells) {
            if (remaining <= 0)
                break;
            const available = this.chromaAt(cell.x, cell.y, cell.z);
            const take = Math.min(available, remaining);
            remaining -= take;
            const index = this.index(cell.x, cell.y, cell.z);
            const edit = this.#overlay.get(index) ?? this.#baseCell(index);
            this.#overlay.set(index, { ...edit, chroma: available - take });
            if (available - take > 0)
                this.#chromaOverlay.set(index, available - take);
            else
                this.#chromaOverlay.delete(index);
            const color = this.colorAt(cell.x, cell.y, cell.z);
            if (color !== null)
                colors.push(color);
        }
        return { amount: amount - remaining, colors };
    }
    /** Remove solid cells in a sphere. Returns the number of cells removed. */
    destroy(center, radius) {
        let removed = 0;
        const minX = Math.max(0, Math.floor((center.x - radius) / UNIT));
        const maxX = Math.min(this.width - 1, Math.floor((center.x + radius) / UNIT));
        const minY = Math.max(0, Math.floor((center.y - radius) / UNIT));
        const maxY = Math.min(this.height - 1, Math.floor((center.y + radius) / UNIT));
        const minZ = Math.max(0, Math.floor((center.z - radius) / UNIT));
        const maxZ = Math.min(this.depth - 1, Math.floor((center.z + radius) / UNIT));
        const limit = radius * radius;
        for (let y = minY; y <= maxY; y++) {
            for (let z = minZ; z <= maxZ; z++) {
                for (let x = minX; x <= maxX; x++) {
                    if (!this.isSolid(x, y, z))
                        continue;
                    const dx = x * UNIT + UNIT_HALF - center.x;
                    const dy = y * UNIT + UNIT_HALF - center.y;
                    const dz = z * UNIT + UNIT_HALF - center.z;
                    if (dx * dx + dy * dy + dz * dz > limit)
                        continue;
                    this.clear(x, y, z);
                    removed += 1;
                }
            }
        }
        return removed;
    }
    /**
     * Remove up to `cells` solid cells scattered through a sphere. The choice is
     * deterministic from the cell coordinates and the salt, so a replay is
     * stable. Returns the number removed.
     */
    scatter(center, radius, cells, salt) {
        const minX = Math.max(0, Math.floor((center.x - radius) / UNIT));
        const maxX = Math.min(this.width - 1, Math.floor((center.x + radius) / UNIT));
        const minY = Math.max(0, Math.floor((center.y - radius) / UNIT));
        const maxY = Math.min(this.height - 1, Math.floor((center.y + radius) / UNIT));
        const minZ = Math.max(0, Math.floor((center.z - radius) / UNIT));
        const maxZ = Math.min(this.depth - 1, Math.floor((center.z + radius) / UNIT));
        const spanX = maxX - minX + 1;
        const spanY = maxY - minY + 1;
        const spanZ = maxZ - minZ + 1;
        const volume = spanX * spanY * spanZ;
        if (volume <= 0 || cells <= 0)
            return 0;
        const limit = radius * radius;
        const attempts = Math.min(volume, cells * 160 + 80);
        let removed = 0;
        let seed = (Math.imul(salt + 1, 2654435761) ^ 0x9e3779b9) >>> 0;
        for (let attempt = 0; attempt < attempts && removed < cells; attempt++) {
            // A deterministic hash stream picks cells across the sphere's box; solid
            // hits inside the sphere are cleared at once, so repeats are rejected.
            seed = (seed + attempt * 0 + 1) >>> 0;
            let hash = Math.imul(seed ^ (attempt * 40503), 2246822507);
            hash = Math.imul(hash ^ (hash >>> 16), 3266489909);
            const pick = ((hash ^ (hash >>> 13)) >>> 0) % volume;
            const x = minX + (pick % spanX);
            const yz = Math.floor(pick / spanX);
            const y = minY + (yz % spanY);
            const z = minZ + Math.floor(yz / spanY);
            if (!this.isSolid(x, y, z))
                continue;
            const dx = x * UNIT + UNIT_HALF - center.x;
            const dy = y * UNIT + UNIT_HALF - center.y;
            const dz = z * UNIT + UNIT_HALF - center.z;
            if (dx * dx + dy * dy + dz * dz > limit)
                continue;
            this.clear(x, y, z);
            removed += 1;
        }
        return removed;
    }
    /**
     * Remove up to `cells` solid cells from a horizontal ring around a point:
     * cells whose ground distance lies between `inner` and `outer`. A fighter
     * that stands still wears a moat; one that moves under fire leaves a road.
     * The choice is deterministic from the cell coordinates and the salt.
     */
    ringScatter(center, inner, outer, cells, salt) {
        const candidates = [];
        const minX = Math.max(0, Math.floor((center.x - outer) / UNIT));
        const maxX = Math.min(this.width - 1, Math.floor((center.x + outer) / UNIT));
        const minZ = Math.max(0, Math.floor((center.z - outer) / UNIT));
        const maxZ = Math.min(this.depth - 1, Math.floor((center.z + outer) / UNIT));
        const innerSquared = inner * inner;
        const outerSquared = outer * outer;
        const feet = Math.floor(center.y / UNIT);
        for (let z = minZ; z <= maxZ; z++) {
            for (let x = minX; x <= maxX; x++) {
                const dx = x * UNIT + UNIT_HALF - center.x;
                const dz = z * UNIT + UNIT_HALF - center.z;
                const flat = dx * dx + dz * dz;
                if (flat < innerSquared || flat > outerSquared)
                    continue;
                const y = this.floorBelow(x, z, feet);
                if (y < 0)
                    continue;
                let hash = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (salt * 2654435761);
                hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
                hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
                candidates.push({ x, y, z, score: (hash ^ (hash >>> 16)) >>> 0 });
            }
        }
        candidates.sort((a, b) => a.score - b.score || a.y - b.y || a.z - b.z || a.x - b.x);
        let removed = 0;
        for (const cell of candidates) {
            if (removed >= cells)
                break;
            this.clear(cell.x, cell.y, cell.z);
            removed += 1;
        }
        return removed;
    }
    /** Build one solid cell. */
    build(x, y, z, material = 'metal') {
        this.set(x, y, z, material);
    }
}
