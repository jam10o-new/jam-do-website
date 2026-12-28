/**
 * Masonry of the Tower, as triangles.
 *
 * Everything the Tower is made of comes from here: fluted column drums, the
 * capitals they carry, floor slabs with their seams, and the busts that stood
 * under them. The battle board dresses its fallen fragments with these, the
 * match view builds the Tower from them, and the backdrop shows the whole
 * Tower from its foot. Stone is lit warm pink where the light falls and
 * violet in shade, baked into vertex colours because the scene shader is
 * unlit. Every triangle is also recorded so a browser without WebGL can
 * project the same shapes onto a 2D canvas.
 */
import { MeshBuilder } from './stage.js';
import { hash } from '../ui/theme.js';

const TAU = Math.PI * 2;
/** The direction the light comes from when a view names none. Faces turned to it are warm; the rest fall into violet. */
const LIGHT = unit([-0.5, 0.62, 0.6]);

/** Palette of the Tower's stone, as 0..1 triples. */
export const STONE = {
  marble: [0.86, 0.64, 0.76],
  pale: [0.9, 0.76, 0.86],
  dark: [0.3, 0.18, 0.42],
  drum: [0.24, 0.13, 0.36],
  rubble: [0.62, 0.46, 0.62],
  bronze: [0.78, 0.6, 0.3],
  groove: [0.2, 0.1, 0.3],
  seam: [0.32, 0.16, 0.46],
  rim: [1, 0.31, 0.85],
  rimTop: [0.17, 0.89, 1],
};

export function unit(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

export function scaleCol(col, f) {
  return [clamp01(col[0] * f), clamp01(col[1] * f), clamp01(col[2] * f)];
}

function clamp01(n) {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function mixCol(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Add two vectors, with optional scales: a*sa + b*sb + c*sc. */
export function add(...vectors) {
  const out = [0, 0, 0];
  for (const v of vectors) {
    out[0] += v[0];
    out[1] += v[1];
    out[2] += v[2];
  }
  return out;
}

export function mul(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

/** The normal of a planar polygon (Newell's method), normalised. */
export function normalOf(points) {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return unit([nx, ny, nz]);
}

/** A rotation basis from yaw (around y), pitch (around x) and roll (around z), in radians. */
export function basis(yaw = 0, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  // Local axes are rolled, then pitched, then yawed, in that order.
  const turn = (v) => {
    const rolled = [v[0] * cr - v[1] * sr, v[0] * sr + v[1] * cr, v[2]];
    const pitched = [rolled[0], rolled[1] * cp - rolled[2] * sp, rolled[1] * sp + rolled[2] * cp];
    return [pitched[0] * cy + pitched[2] * sy, pitched[1], -pitched[0] * sy + pitched[2] * cy];
  };
  return { x: turn([1, 0, 0]), y: turn([0, 1, 0]), z: turn([0, 0, 1]) };
}

export class Mason {
  constructor(capacity = 16384) {
    this.b = new MeshBuilder(capacity);
    this.triangles = [];
    // Darkens everything built, for a Tower that sits behind other content.
    this.tone = 1;
    // Where the light comes from. A view with a visible sun sets this to the sun's direction.
    this.light = LIGHT;
    // When set, every point is moved through this before it is drawn: a shear
    // that tilts a tier's columns and drum to follow the Tower's lean.
    this.warp = null;
  }

  get count() {
    return this.b.length / 7;
  }

  trim() {
    return this.b.trim();
  }

  tri(a, p, q, col, glow = 0, record = true) {
    if (this.warp) {
      a = this.warp(a);
      p = this.warp(p);
      q = this.warp(q);
    }
    const toned = this.tone === 1 ? col : scaleCol(col, this.tone);
    this.b.tri(a, p, q, toned, glow);
    if (record) this.triangles.push({ a, b: p, c: q, col: toned });
  }

  quad(a, p, q, r, col, glow = 0, record = true) {
    this.b.quad(a, p, q, r, col, glow);
    if (record) this.triangles.push({ a, b: p, c: r, col }, { a: p, b: q, c: r, col });
  }

  /** A flat polygon with any number of corners, shaded by the way it faces. */
  face(points, col, glow = 0, record = true, flip = false) {
    const n = normalOf(points);
    const l = this.light;
    const lit = Math.max(0, n[0] * l[0] + n[1] * l[1] + n[2] * l[2]);
    const k = flip ? 1 - lit : lit;
    // Warm and bright where the light lands; cool violet in shade.
    const warm = mixCol(scaleCol(col, 0.58), mixCol(col, [1, 0.82, 0.9], 0.35), k);
    const shaded = mixCol(warm, [col[0] * 0.45 + 0.05, col[1] * 0.4 + 0.02, col[2] * 0.55 + 0.1], (1 - k) * 0.5);
    for (let i = 1; i < points.length - 1; i++) this.tri(points[0], points[i], points[i + 1], shaded, glow, record);
  }

  /**
   * A box centred over (x, y, z): y is its base. Half sizes hx, hy, hz; yaw,
   * pitch and roll turn it. `top` colours the top face on its own.
   */
  box(o) {
    const { x, y, z, hx, hy, hz } = o;
    const { x: bx, y: by, z: bz } = basis(o.yaw ?? 0, o.pitch ?? 0, o.roll ?? 0);
    const corner = (sx, sy, sz) => {
      const local = [sx * hx, sy * 2 * hy, sz * hz];
      return [x + bx[0] * local[0] + by[0] * local[1] + bz[0] * local[2], y + bx[1] * local[0] + by[1] * local[1] + bz[1] * local[2], z + bx[2] * local[0] + by[2] * local[1] + bz[2] * local[2]];
    };
    const col = o.col ?? STONE.marble;
    const record = o.record ?? true;
    const glow = o.glow ?? 0;
    const b000 = corner(-1, 0, -1);
    const b100 = corner(1, 0, -1);
    const b110 = corner(1, 0, 1);
    const b010 = corner(-1, 0, 1);
    const t001 = corner(-1, 1, -1);
    const t101 = corner(1, 1, -1);
    const t111 = corner(1, 1, 1);
    const t011 = corner(-1, 1, 1);
    this.face([t001, t101, t111, t011], o.top ?? col, glow, record);
    this.face([b000, b010, b110, b100], scaleCol(col, 0.5), 0, record);
    this.face([b000, b100, t101, t001], col, 0, record);
    this.face([b100, b110, t111, t101], col, 0, record);
    this.face([b110, b010, t011, t111], col, 0, record);
    this.face([b010, b000, t001, t011], col, 0, record);
  }

  /**
   * A surface of revolution around the y axis at (x, z). `profile` is a list
   * of [radius, height] from bottom to top. A radius of zero closes it.
   */
  lathe(o, profile) {
    const { x, z } = o;
    const segments = o.segments ?? 20;
    const col = o.col ?? STONE.marble;
    const record = o.record ?? true;
    const yaw = o.yaw ?? 0;
    for (let ring = 0; ring < profile.length - 1; ring++) {
      const [r0, y0] = profile[ring];
      const [r1, y1] = profile[ring + 1];
      if (r0 === 0 && r1 === 0) continue;
      for (let i = 0; i < segments; i++) {
        if (o.skip?.(ring, i)) continue;
        const a0 = (i / segments) * TAU + yaw;
        const a1 = ((i + 1) / segments) * TAU + yaw;
        const p00 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0];
        const p10 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
        const p11 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
        const p01 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1];
        if (r0 === 0) this.face([p00, p11, p01], col, 0, record);
        else if (r1 === 0) this.face([p00, p10, p11], col, 0, record);
        else this.face([p00, p10, p11, p01], col, 0, record);
      }
    }
    // Close the ends with discs when asked.
    if (o.cap === true) {
      const [rb, yb] = profile[0];
      const [rt, yt] = profile[profile.length - 1];
      if (rb > 0) this.disc(x, yb, z, rb, col, segments, record, true);
      if (rt > 0) this.disc(x, yt, z, rt, col, segments, record, false);
    }
  }

  /** A flat disc at height y. `down` faces it downward. */
  disc(x, y, z, r, col, segments = 20, record = true, down = false) {
    const points = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * TAU;
      points.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]);
    }
    this.face(down ? points.reverse() : points, col, 0, record);
  }

  /** A flattened sphere, for the shoulders and chest of a bust. */
  ellipsoid(o) {
    const { x, y, z } = o;
    const rx = o.rx;
    const ry = o.ry;
    const rz = o.rz;
    const around = o.around ?? 14;
    const layers = o.layers ?? 7;
    const col = o.col ?? STONE.pale;
    const record = o.record ?? true;
    const point = (a, b) => [x + Math.cos(a) * Math.cos(b) * rx, y + Math.sin(b) * ry, z + Math.sin(a) * Math.cos(b) * rz];
    for (let layer = 0; layer < layers; layer++) {
      const b0 = -Math.PI / 2 + (layer / layers) * Math.PI;
      const b1 = -Math.PI / 2 + ((layer + 1) / layers) * Math.PI;
      for (let i = 0; i < around; i++) {
        const a0 = (i / around) * TAU;
        const a1 = ((i + 1) / around) * TAU;
        const p00 = point(a0, b0);
        const p10 = point(a1, b0);
        const p11 = point(a1, b1);
        const p01 = point(a0, b1);
        if (layer === 0) this.face([p00, p11, p01], col, 0, record);
        else if (layer === layers - 1) this.face([p00, p10, p11], col, 0, record);
        else this.face([p00, p10, p11, p01], col, 0, record);
      }
    }
  }

  /**
   * A column shaft along an axis: 'y' stands up, 'z' and 'x' lie down. Built
   * from drums with joints between them, fluted, and broken at either end.
   */
  shaft(o) {
    const axis = o.axis ?? 'y';
    const r = o.r;
    const length = o.length;
    const segments = o.segments ?? 18;
    const flutes = o.flutes ?? 12;
    const col = o.col ?? STONE.marble;
    const record = o.record ?? true;
    const drums = o.drums ?? Math.max(1, Math.round(length / (r * 4)));
    const drumLength = length / drums;
    // Points are built along y, then laid along the axis.
    const place = (px, py, pz) => {
      if (axis === 'y') return [o.x + px, o.y + py, o.z + pz];
      if (axis === 'z') return [o.x + px, o.y + pz, o.z + py];
      return [o.x + py, o.y + pz, o.z + px];
    };
    for (let drum = 0; drum < drums; drum++) {
      const y0 = drum * drumLength;
      const y1 = (drum + 1) * drumLength - (drums > 1 ? r * 0.12 : 0);
      const brokenBottom = drum === 0 ? (o.brokenBottom ?? 0) : 0;
      const brokenTop = drum === drums - 1 ? (o.brokenTop ?? 0) : 0;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * TAU;
        const a1 = ((i + 1) / segments) * TAU;
        // A broken end is ragged: each segment ends at its own height.
        const rag0 = brokenTop * r * hash(i, drum, 11) * 1.2;
        const rag1 = brokenTop * r * hash(i + 1, drum, 11) * 1.2;
        const low0 = brokenBottom * r * hash(i, drum, 13) * 1.2;
        const low1 = brokenBottom * r * hash(i + 1, drum, 13) * 1.2;
        const p00 = place(Math.cos(a0) * r, y0 + low0, Math.sin(a0) * r);
        const p10 = place(Math.cos(a1) * r, y0 + low1, Math.sin(a1) * r);
        const p11 = place(Math.cos(a1) * r, y1 - rag1, Math.sin(a1) * r);
        const p01 = place(Math.cos(a0) * r, y1 - rag0, Math.sin(a0) * r);
        this.face([p00, p10, p11, p01], col, 0, record);
        // The fluting: a groove down the middle of each segment, a little inside the stone.
        if (flutes > 0 && i % Math.max(1, Math.floor(segments / flutes)) === 0) {
          const am = a0 + (a1 - a0) * 0.5;
          const half = (a1 - a0) * 0.16;
          const inset = r * 0.965;
          const g00 = place(Math.cos(am - half) * inset, y0 + low0 + r * 0.1, Math.sin(am - half) * inset);
          const g10 = place(Math.cos(am + half) * inset, y0 + low0 + r * 0.1, Math.sin(am + half) * inset);
          const g11 = place(Math.cos(am + half) * inset, y1 - rag0 - r * 0.1, Math.sin(am + half) * inset);
          const g01 = place(Math.cos(am - half) * inset, y1 - rag0 - r * 0.1, Math.sin(am - half) * inset);
          this.quad(g00, g10, g11, g01, STONE.groove, 0, record);
        }
      }
      // The joint between drums: a thin darker ring.
      if (drum < drums - 1) {
        for (let i = 0; i < segments; i++) {
          const a0 = (i / segments) * TAU;
          const a1 = ((i + 1) / segments) * TAU;
          const rr = r * 1.015;
          this.quad(place(Math.cos(a0) * rr, y1, Math.sin(a0) * rr), place(Math.cos(a1) * rr, y1, Math.sin(a1) * rr), place(Math.cos(a1) * rr, y1 + r * 0.12, Math.sin(a1) * rr), place(Math.cos(a0) * rr, y1 + r * 0.12, Math.sin(a0) * rr), scaleCol(col, 0.55), 0, record);
        }
      }
    }
    // The broken end shows the rough core of the stone.
    if ((o.brokenTop ?? 0) > 0) {
      const core = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * TAU;
        const rag = o.brokenTop * r * hash(i, drums - 1, 11) * 1.2;
        core.push(place(Math.cos(a) * r, length - rag, Math.sin(a) * r));
      }
      this.face(core, mixCol(col, STONE.dark, 0.5), 0, record);
    }
  }

  /**
   * A whole standing column: a square plinth, a round base, a fluted shaft in
   * drums, and a capital. `capital` is 'doric' (a flaring echinus under a
   * square abacus), 'ionic' (scrolls at the sides) or 'none' for a shaft that
   * snapped off. `broken` is how much of the top is missing, 0..1.
   */
  column(o) {
    const { x, y, z } = o;
    const r = o.r;
    const height = o.height;
    const col = o.col ?? STONE.marble;
    const record = o.record ?? true;
    const broken = o.broken ?? 0;
    const capital = broken > 0 ? 'none' : (o.capital ?? 'doric');
    const baseHeight = r * 0.5;
    const capitalHeight = capital === 'none' ? 0 : r * 1.1;
    const shaftHeight = Math.max(r, height * (1 - broken) - baseHeight - capitalHeight);
    this.box({ x, y, z, hx: r * 1.5, hy: baseHeight / 2, hz: r * 1.5, col: scaleCol(col, 0.92), record });
    this.lathe({ x, z, col: scaleCol(col, 1.05), record, cap: false, segments: o.coarse ? 8 : 20 }, [
      [r * 1.35, y + baseHeight],
      [r * 1.35, y + baseHeight + r * 0.12],
      [r * 1.12, y + baseHeight + r * 0.34],
      [r * 1.04, y + baseHeight + r * 0.5],
    ]);
    const shaftY = y + baseHeight + r * 0.5;
    this.shaft({ x, y: shaftY, z, r: r * 0.96, length: shaftHeight, axis: 'y', col, brokenTop: broken > 0 ? 0.35 : 0, flutes: o.flutes ?? 12, record, drums: o.drums, segments: o.coarse ? 8 : 18 });
    if (capital === 'none') return shaftY + shaftHeight;
    const top = shaftY + shaftHeight;
    const ringSegments = o.coarse ? 8 : 20;
    if (capital === 'ionic') {
      // Two scrolls under the abacus, lying along x.
      for (const side of [-1, 1]) {
        this.shaft({ x: x + side * r * 1.25, y: top - r * 0.1, z, r: r * 0.55, length: r * 0.9, axis: 'z', col: scaleCol(col, 1.08), segments: 10, flutes: 0, record, drums: 1 });
      }
      this.lathe({ x, z, col: scaleCol(col, 1.02), record, segments: ringSegments }, [
        [r * 1.0, top],
        [r * 1.3, top + r * 0.5],
        [r * 1.3, top + r * 0.6],
      ]);
    } else {
      this.lathe({ x, z, col: scaleCol(col, 1.04), record, segments: ringSegments }, [
        [r * 0.98, top],
        [r * 1.05, top + r * 0.15],
        [r * 1.32, top + r * 0.55],
        [r * 1.42, top + r * 0.68],
      ]);
    }
    this.box({ x, y: top + r * 0.68, z, hx: r * 1.6, hy: r * 0.21, hz: r * 1.6, col: scaleCol(col, 1.1), record });
    return top + r * 0.68 + r * 0.42;
  }

  /**
   * A floor slab: a thick box with a seam grid cut into its top, and one
   * corner broken off. `seams` is the spacing of the seams.
   */
  slab(o) {
    const { x, y, z, hx, hz } = o;
    const thickness = o.thickness ?? 1;
    const col = o.col ?? STONE.dark;
    const record = o.record ?? true;
    const yaw = o.yaw ?? 0;
    const { x: bx, z: bz } = basis(yaw);
    const corner = (sx, sy, sz) => [x + bx[0] * sx * hx + bz[0] * sz * hz, y + sy * thickness, z + bx[2] * sx * hx + bz[2] * sz * hz];
    const at = (sx, sz) => [x + bx[0] * sx + bz[0] * sz, y + thickness + 0.012, z + bx[2] * sx + bz[2] * sz];
    const chip = o.chip ?? 0;
    // The top, with a corner knocked off: a pentagon when chipped.
    const top = [corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1)];
    if (chip > 0) top.push(corner(1 - chip, 1, 1), corner(-1, 1, 1 - chip * 0.4));
    else top.push(corner(-1, 1, 1));
    this.face(top, o.top ?? scaleCol(col, 1.35), 0, record);
    this.face([corner(-1, 0, -1), corner(-1, 0, 1), corner(1, 0, 1), corner(1, 0, -1)], scaleCol(col, 0.5), 0, record);
    this.face([corner(-1, 0, -1), corner(1, 0, -1), corner(1, 1, -1), corner(-1, 1, -1)], col, 0, record);
    this.face([corner(1, 0, -1), corner(1, 0, 1), corner(1, 1, 1), corner(1, 1, -1)], col, 0, record);
    this.face([corner(1, 0, 1), corner(-1, 0, 1), corner(-1, 1, 1), corner(1, 1, 1)], col, 0, record);
    this.face([corner(-1, 0, 1), corner(-1, 0, -1), corner(-1, 1, -1), corner(-1, 1, 1)], col, 0, record);
    // Seams: thin darker lines across the top.
    const seams = o.seams ?? 0;
    if (seams > 0) {
      const n = Math.max(1, Math.floor((hx * 2) / seams));
      const m = Math.max(1, Math.floor((hz * 2) / seams));
      const w = 0.035;
      for (let i = 1; i < n; i++) {
        const sx = -hx + (i * hx * 2) / n;
        this.quad(at(sx - w, -hz), at(sx + w, -hz), at(sx + w, hz), at(sx - w, hz), STONE.seam, 0, record);
      }
      for (let j = 1; j < m; j++) {
        const sz = -hz + (j * hz * 2) / m;
        this.quad(at(-hx, sz - w), at(hx, sz - w), at(hx, sz + w), at(-hx, sz + w), STONE.seam, 0, record);
      }
    }
  }

  /**
   * A headless bust on its pedestal: the chest, the shoulders, and the neck
   * cut flat where the head was. The top of the neck is at y + height.
   */
  bust(o) {
    const { x, y, z } = o;
    const scale = o.scale ?? 1;
    const col = o.col ?? STONE.pale;
    const record = o.record ?? true;
    // Pedestal.
    this.box({ x, y, z, hx: 1.6 * scale, hy: 0.5 * scale, hz: 1.6 * scale, col: scaleCol(col, 0.9), record });
    this.box({ x, y: y + 1 * scale, z, hx: 1.4 * scale, hy: 0.15 * scale, hz: 1.4 * scale, col: scaleCol(col, 1.05), record });
    const chestY = y + 1.3 * scale;
    // The chest tapers up into the shoulders.
    this.lathe({ x, z, col, record, segments: 16 }, [
      [1.35 * scale, chestY],
      [1.45 * scale, chestY + 0.6 * scale],
      [1.55 * scale, chestY + 1.6 * scale],
      [1.9 * scale, chestY + 2.4 * scale],
      [1.7 * scale, chestY + 2.9 * scale],
    ]);
    // Shoulders: two flattened masses at the ends of the collar.
    for (const side of [-1, 1]) {
      this.ellipsoid({ x: x + side * 1.55 * scale, y: chestY + 2.75 * scale, z, rx: 1.05 * scale, ry: 0.7 * scale, rz: 0.95 * scale, col, record });
    }
    // The collar between them, and the neck rising from it, cut flat on top.
    this.lathe({ x, z, col: scaleCol(col, 1.04), record, segments: 16, cap: true }, [
      [1.25 * scale, chestY + 2.6 * scale],
      [1.0 * scale, chestY + 3.05 * scale],
      [0.72 * scale, chestY + 3.4 * scale],
      [0.7 * scale, chestY + 3.4 * scale + 0.9 * scale],
    ]);
    return chestY + 3.4 * scale + 0.9 * scale;
  }

  /** A scatter of small broken blocks around a centre, for rubble. */
  rubble(o) {
    const count = o.count ?? 12;
    const col = o.col ?? STONE.rubble;
    for (let i = 0; i < count; i++) {
      const angle = hash(i, 1, o.seed ?? 1) * TAU;
      const radius = (o.inner ?? 1) + hash(i, 2, o.seed ?? 1) * ((o.outer ?? 3) - (o.inner ?? 1));
      const size = (o.min ?? 0.08) + hash(i, 3, o.seed ?? 1) * ((o.max ?? 0.25) - (o.min ?? 0.08));
      this.box({
        x: (o.x ?? 0) + Math.cos(angle) * radius,
        y: (o.y ?? 0) + (hash(i, 4, o.seed ?? 1) < 0.2 ? size * 0.5 : 0),
        z: (o.z ?? 0) + Math.sin(angle) * radius,
        hx: size,
        hy: size * (0.4 + hash(i, 5, o.seed ?? 1) * 0.4),
        hz: size * (0.6 + hash(i, 6, o.seed ?? 1) * 0.6),
        yaw: hash(i, 7, o.seed ?? 1) * Math.PI,
        pitch: (hash(i, 8, o.seed ?? 1) - 0.5) * 0.5,
        roll: (hash(i, 9, o.seed ?? 1) - 0.5) * 0.5,
        col: scaleCol(hash(i, 10, o.seed ?? 1) < 0.4 ? STONE.dark : col, 0.7 + hash(i, 11, o.seed ?? 1) * 0.45),
        record: o.record ?? true,
      });
    }
  }
}

// ----------------------------------------------------------------- tower ---

/**
 * The Tower, built from the same masonry as the fallen fragments: each tier
 * is a fluted drum ringed by a colonnade that carries a slab floor with a
 * neon inlay. Columns go missing and snap toward the crown, and the upper
 * drums are broken away, so the Tower reads as crumbling.
 *
 * `o` describes the stack: `levels` tiers of `tierHeight` from `base`, with
 * the radius shrinking by `radiusStep` per tier and the centres leaning by
 * `lean(i)`. Returns where each tier's floor and rim are, for overlays.
 */
export function buildTower(m, o) {
  const levels = Math.max(1, o.levels);
  const H = o.tierHeight;
  // Columns, ledges and inlays are sized for a tier about one unit tall; a
  // Tower built to another scale grows them with its tiers.
  const detail = o.detail ?? 1;
  const segments = o.coarse ? 6 : 20;
  const columns = o.coarse ? 4 : 12;
  const decayedFrom = Math.max(2, levels - 2);
  const tiers = [];
  for (let level = 0; level < levels; level++) {
    const y0 = o.base + level * H;
    const y1 = o.base + (level + 1) * H;
    const c0 = o.lean(level);
    const c1 = o.lean(level + 1);
    const r0 = o.radius(level);
    const r1 = o.radius(level + 1);
    const top = level === levels - 1;
    const decayed = level >= decayedFrom;
    tiers.push({ y: y0, y1, x: c0[0], z: c0[1], radius: r0, rim: r1 });

    // Each tier leans: its top sits further over than its bottom, by the
    // shift from c0 to c1. The drum and the columns follow that lean, so a
    // column rises from the floor it stands on to the floor it carries.
    const span = Math.max(1e-6, y1 - y0);
    m.warp = ([x, y, z]) => {
      const k = Math.min(1, Math.max(0, (y - y0) / span));
      return [x + (c1[0] - c0[0]) * k, y, z + (c1[1] - c0[1]) * k];
    };
    // The core drum, fluted, with broken top sections up high.
    if (!(top && o.ruined === true)) {
      m.shaft({ x: c0[0], y: y0, z: c0[1], r: r0 * 0.76, length: H * (top ? 0.55 : 1), axis: 'y', col: STONE.drum, segments, flutes: o.coarse ? 0 : Math.floor(segments / 2), drums: 1, brokenTop: decayed ? 0.3 : top ? 0.6 : 0 });
    }

    // The colonnade. Columns keep their proportion to the tier, and stand far
    // enough in that the slab above them covers them.
    for (let i = 0; i < columns; i++) {
      const angle = (i / columns) * TAU + level * 0.13;
      const roll = hash(level, i, 7);
      const missingChance = top ? 0.36 : decayed ? 0.18 : 0.03;
      if (roll < missingChance) continue;
      const broken = level >= 1 && roll < missingChance + 0.25;
      const columnR = r0 * 0.062 * (level === 0 ? 1.15 : 1);
      // Stand far enough in that the slab above, whose rim is narrower up
      // high, still covers the column's capital.
      const covered = r1 * 1.065 - columnR * 1.7;
      const radius = Math.min(r0 * 0.9, covered);
      const x = c0[0] + Math.cos(angle) * radius;
      const z = c0[1] + Math.sin(angle) * radius;
      m.column({
        x,
        y: y0 + 0.15 * detail,
        z,
        r: columnR,
        height: H - 0.23 * detail,
        capital: broken ? 'none' : (i + level) % 2 === 0 ? 'doric' : 'ionic',
        broken: broken ? 0.45 : 0,
        col: STONE.marble,
        flutes: o.coarse ? 0 : 9,
        record: o.record ?? true,
      });
    }
    m.warp = null;

    // The floor slab on top of the tier: a ring with seams, and a neon inlay
    // along its rim. Crumbled gaps up high.
    const ledgeR = r1 * 1.065;
    const ledgeSegments = o.coarse ? 10 : 18;
    // How wide the lit inlay along each rim is. A Tower seen from far off needs a wider one to read.
    const rimWidth = o.rimWidth ?? 0.05 * detail;
    for (let i = 0; i < ledgeSegments; i++) {
      if (top && hash(level, i, 5) < 0.24) continue;
      const a0 = (i / ledgeSegments) * TAU;
      const a1 = ((i + 1) / ledgeSegments) * TAU;
      const inner = r1 * 0.72;
      const p = (a, r, y) => [c1[0] + Math.cos(a) * r, y, c1[1] + Math.sin(a) * r];
      // The outer face of the slab.
      m.face([p(a0, ledgeR, y1 - 0.15 * detail), p(a1, ledgeR, y1 - 0.15 * detail), p(a1, ledgeR, y1), p(a0, ledgeR, y1)], STONE.marble, 0, o.record ?? true);
      // Its top.
      m.face([p(a0, inner, y1), p(a0, ledgeR, y1), p(a1, ledgeR, y1), p(a1, inner, y1)], STONE.pale, 0, o.record ?? true);
      // The neon line inlaid along the rim.
      const rimCol = top ? STONE.rimTop : STONE.rim;
      m.quad(p(a0, ledgeR - rimWidth * 1.1, y1 + 0.006 * detail), p(a1, ledgeR - rimWidth * 1.1, y1 + 0.006 * detail), p(a1, ledgeR - 0.004 * detail, y1 + 0.006 * detail), p(a0, ledgeR - 0.004 * detail, y1 + 0.006 * detail), rimCol, 1, o.record ?? true);
      // A seam across the slab every few segments.
      if (i % 3 === 0) m.quad(p(a0, inner, y1 + 0.004 * detail), p(a0, inner + 0.012 * detail, y1 + 0.004 * detail), p(a0, ledgeR - 0.06 * detail, y1 + 0.004 * detail), p(a0 - (0.012 * detail) / Math.max(0.2 * detail, inner), ledgeR - 0.06 * detail, y1 + 0.004 * detail), STONE.seam, 0, o.record ?? true);
    }
  }
  return tiers;
}

/** The plaza at the Tower's foot: a round plinth with neon rings inlaid, and fallen drums and slabs around it. */
export function buildPlaza(m, o) {
  const { x, z, radius } = o;
  // Fallen pieces around the base grow with the plaza.
  const k = o.scale ?? 1;
  const segments = o.coarse ? 14 : 24;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    const p = (a, r, y) => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
    const plinth = [0.3, 0.17, 0.44];
    const lit = 0.62 + 0.36 * Math.max(0, Math.cos((a0 + a1) / 2 - 2.2));
    m.face([p(a0, radius, -0.12 * k), p(a1, radius, -0.12 * k), p(a1, radius * 0.96, 0.08 * k), p(a0, radius * 0.96, 0.08 * k)], scaleCol(plinth, lit), 0, o.record ?? true);
    m.face([p(a0, 0, 0.081 * k), p(a0, radius * 0.96, 0.081 * k), p(a1, radius * 0.96, 0.081 * k)], scaleCol(plinth, 1.25), 0, o.record ?? true);
  }
  for (const [ring, col] of [[0.96, STONE.rim], [0.8, STONE.rimTop], [0.48, STONE.rim]]) {
    const n = o.coarse ? 20 : 48;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      const r = radius * ring;
      m.quad([x + Math.cos(a0) * (r - 0.03 * k), 0.086 * k, z + Math.sin(a0) * (r - 0.03 * k)], [x + Math.cos(a1) * (r - 0.03 * k), 0.086 * k, z + Math.sin(a1) * (r - 0.03 * k)], [x + Math.cos(a1) * (r + 0.03 * k), 0.086 * k, z + Math.sin(a1) * (r + 0.03 * k)], [x + Math.cos(a0) * (r + 0.03 * k), 0.086 * k, z + Math.sin(a0) * (r + 0.03 * k)], col, 1, false);
    }
  }
  // Fallen drums and broken slabs around the base.
  const count = o.coarse ? 3 : 11;
  const base = 0.08 * k;
  for (let i = 0; i < count; i++) {
    const angle = hash(i, 21, 2) * TAU;
    const dist = radius * (1.02 + hash(i, 22, 2) * 0.36);
    const px = x + Math.cos(angle) * dist;
    const pz = z + Math.sin(angle) * dist;
    const r = (0.16 + hash(i, 23, 2) * 0.16) * k;
    if (i % 3 === 0) {
      m.slab({ x: px, y: base, z: pz, hx: r * 2.4, hz: r * 1.7, thickness: r * 0.9, col: STONE.dark, top: STONE.rubble, seams: r, yaw: hash(i, 24, 2) * Math.PI, chip: 0.4, record: o.record ?? true });
    } else {
      m.shaft({ x: px - r * 1.4, y: base + r, z: pz, r, length: r * 2.8, axis: hash(i, 25, 2) < 0.5 ? 'x' : 'z', col: STONE.marble, segments: o.coarse ? 8 : 12, flutes: 6, brokenTop: 0.2, brokenBottom: 0.2, record: o.record ?? true });
    }
  }
  m.rubble({ x, z, y: base, inner: radius * 0.98, outer: radius * 1.4, count: o.coarse ? 3 : 16, seed: 4, min: 0.05 * k, max: 0.14 * k, record: o.record ?? true });
}
