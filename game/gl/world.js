/**
 * The world the game takes place in, and the Tower standing in it.
 *
 * Every scene is the same world, in the battle's own units (one cell of the
 * arena is one unit). The arena a duel is fought on lies at the origin. The
 * Tower stands just beyond the arena's far side, its plaza touching the
 * arena's edge, and the sun hangs at a fixed bearing. The battle board looks
 * at the arena from one point; this view draws the rest of the world from
 * that same point through the same lens, so the Tower is exactly where the
 * world put it behind the arena, and swings with the board when the player
 * turns, tilts or zooms it. The arena itself is drawn as part of this same
 * scene, in one depth-tested pass with the Tower: the board hands over its
 * arena mesh (`setArena`) and this view draws it with the Tower, so masonry
 * beyond the arena's edges and the Tower behind it hide each other by depth
 * instead of by which canvas is in front. The fighter select and Tower views
 * circle the Tower from far enough back to see it whole: a needle rising
 * through the clouds.
 *
 * The Tower is built from the same masonry as the arenas (see `masonry.js`)
 * and baked once; only the camera moves. Without WebGL its triangles are
 * projected onto a 2D canvas a few times a second.
 */
import { GLStage, STRIDE } from './stage.js';
import { Mason, buildPlaza, buildTower, STONE } from './masonry.js';
import { mat4LookAt, mat4Multiply, mat4Perspective } from './mat.js';
import { clamp } from '../ui/theme.js';

/**
 * Where everything stands. Coordinates are battle units; y is up. One unit
 * is one cell of the arena, about a metre and a half.
 */
export const WORLD = {
  /** The arena spans this far from the origin on each side; its floor top is at `floor`. */
  arena: { half: 50, floor: 10 },
  /**
   * The Tower, and the stack above it. A duel's arena is a chip off it: the
   * base is five arenas across and the Tower rises over four thousand units,
   * so from the arena it fills the sky. Its plaza reaches to the arena's far
   * edge, and its axis stands that far beyond it.
   */
  tower: { x: 0, z: -410, plaza: 360, levels: 16, tierHeight: 260, base: 1, radius0: 260, radiusStep: 12.5, lean: 1, spire: 620 },
  /** The sun: a bearing in radians around the Tower (0 looks toward +z) and its height. */
  sun: { bearing: 2.95, elevation: 0.4 },
  /** The sky's colour where things fade with distance. */
  haze: [0.17, 0.06, 0.26],
};

export function towerRadius(level) {
  const t = WORLD.tower;
  return Math.max(t.radius0 * 0.3, t.radius0 - level * t.radiusStep);
}

export function towerLean(level) {
  return [WORLD.tower.x + level * 16 * WORLD.tower.lean + level * level * 1.6, WORLD.tower.z + level * 2.4];
}

/** The height of the Tower's top, including the spire. */
export function towerTop() {
  const t = WORLD.tower;
  return t.base + t.levels * t.tierHeight + t.spire;
}

/** The direction the sun lies in, from anywhere: a unit vector. */
export function sunDirection() {
  const { bearing, elevation } = WORLD.sun;
  return [Math.sin(bearing) * Math.cos(elevation), Math.sin(elevation), Math.cos(bearing) * Math.cos(elevation)];
}

/**
 * A camera looking from `eye` at `target` with a vertical field of view in
 * radians. `fog` is [near, far, amount]: how much of the haze takes things
 * back with distance.
 */
export function camera(eye, target, fov, fog = [3000, 16000, 0.9]) {
  return { eye, target, fov, fog };
}

/**
 * The battle camera: exactly where the board stands, what it looks at and its
 * lens, in world units. The arena sits at the origin, so the board's arena
 * coordinates shift by half an arena. Sharing the lens as well as the place
 * keeps the occlusion honest: whatever the arena hides on the board hides the
 * same thing in the sky, and the Tower beyond it is where the world put it.
 */
export function battleCamera(board) {
  const cam = board.camera;
  const distance = 108 / cam.zoom;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const target = [cam.panX, 5, cam.panZ];
  const eye = [target[0] + distance * cp * Math.sin(cam.yaw), target[1] + distance * sp, target[2] + distance * cp * Math.cos(cam.yaw)];
  // The arena is a hundred units away and clear; the Tower behind it is hundreds to thousands, and hazes with distance.
  return camera(eye, target, (42 * Math.PI) / 180, [260, 9000, 0.88]);
}

/**
 * The cinematic camera: a slow orbit far enough from the Tower to see it
 * whole, from a little above its foot, looking up so it rises through the
 * frame.
 */
export function orbitCamera(time, view) {
  const t = WORLD.tower;
  const spec = view === 'match' ? { dist: 5600, height: 280, aim: 2250, fov: 60, speed: 0.011 } : { dist: 5200, height: 260, aim: 2250, fov: 58, speed: 0.014 };
  const angle = time * spec.speed + 0.9;
  const eye = [t.x + Math.sin(angle) * spec.dist, spec.height + Math.sin(time * 0.07) * 16, t.z + Math.cos(angle) * spec.dist];
  return camera(eye, [t.x + 60, spec.aim, t.z], (spec.fov * Math.PI) / 180, [3000, 16000, 0.9]);
}

export class WorldView {
  constructor(canvas) {
    this.canvas = canvas;
    this.stage = new GLStage(canvas);
    this.ctx = this.stage.available ? null : canvas.getContext('2d');
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.viewProj = null;
    this.eye = [0, 0, 0];
    this.lastFallback = -1;
    /** The arena mesh drawn with the Tower, as last set; null when no duel is on show. */
    this.arenaData = null;
    this.build();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  build() {
    const m = new Mason(262144);
    // The backdrop sits behind panels and cards, so its stone is darker than the Tower's in the match.
    m.tone = 0.78;
    // The stone is lit from the sun the sky shows, so the Tower's lit side turns with the camera.
    m.light = sunDirection();
    const coarse = !this.stage.available;
    const t = WORLD.tower;
    buildPlaza(m, { x: t.x, z: t.z, radius: t.plaza, coarse, scale: t.plaza / 3.15 });
    buildTower(m, {
      levels: t.levels,
      tierHeight: t.tierHeight,
      base: t.base,
      radius: (level) => towerRadius(level),
      lean: (level) => towerLean(level),
      coarse,
      detail: t.tierHeight / 1.02,
      rimWidth: 3.4,
    });
    // The needle at the top: a spire tapering to a lit point.
    const crown = towerLean(t.levels);
    const crownY = t.base + t.levels * t.tierHeight;
    m.lathe({ x: crown[0], z: crown[1], col: STONE.pale, segments: coarse ? 8 : 12 }, [
      [towerRadius(t.levels) * 0.9, crownY - 2],
      [towerRadius(t.levels) * 0.62, crownY + t.spire * 0.25],
      [towerRadius(t.levels) * 0.36, crownY + t.spire * 0.55],
      [towerRadius(t.levels) * 0.14, crownY + t.spire * 0.85],
      [0, crownY + t.spire],
    ]);
    m.disc(crown[0], crownY + t.spire, crown[1], towerRadius(t.levels) * 0.3, STONE.rimTop, 10, true);
    // The arena is a broken tile that brings its own underside; it is joined to
    // this scene when a duel is on show.
    // The world without an arena, kept so an arena can be joined to it.
    this.staticData = m.trim();
    this.vertexData = this.staticData;
    this.staticCount = this.staticData.length / STRIDE;
    this.arenaCount = 0;
    this.vertexCount = this.staticCount;
    this.triangles = m.triangles;
    if (this.stage.available) this.stage.upload(this.vertexData);
  }

  /**
   * Put an arena's mesh into this scene, or take it out with null. The arena
   * is drawn with the Tower in the same pass, under the same depth test and
   * the same camera, so the two share one 3D scene. Returns true when WebGL
   * draws it; the board then leaves the arena to this view.
   */
  setArena(data) {
    const next = data ?? null;
    if (next === this.arenaData) return this.stage.available;
    this.arenaData = next;
    if (next === null || this.staticData.length === 0) {
      this.vertexData = this.staticData;
      this.arenaCount = 0;
    } else {
      // The board builds its arena in arena coordinates, from 0 to 100 on each
      // side. In the world the arena is centred on the origin, so the mesh
      // moves by half an arena: without this the stone would lie fifty units
      // from the fighters standing on it.
      const shifted = new Float32Array(next.length);
      shifted.set(next);
      for (let i = 0; i < shifted.length; i += STRIDE) {
        shifted[i] -= WORLD.arena.half;
        shifted[i + 2] -= WORLD.arena.half;
      }
      const combined = new Float32Array(this.staticData.length + shifted.length);
      combined.set(this.staticData, 0);
      combined.set(shifted, this.staticData.length);
      this.vertexData = combined;
      this.arenaCount = shifted.length / STRIDE;
    }
    this.vertexCount = this.vertexData.length / STRIDE;
    if (this.stage.available) this.stage.upload(this.vertexData);
    return this.stage.available;
  }

  resize() {
    const w = Math.max(1, window.innerWidth || 360);
    const h = Math.max(1, window.innerHeight || 640);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w === this.width && h === this.height && dpr === this.dpr) return;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    if (this.stage.available) this.stage.resize(w, h, dpr);
    else {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.lastFallback = -1;
  }

  /** Where a world point lands on the screen, or null when it is behind the camera. */
  project(x, y, z) {
    const matrix = this.viewProj;
    if (!matrix) return null;
    const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
    if (cw <= 0.05) return null;
    return { x: (cx / cw * 0.5 + 0.5) * this.width, y: (1 - (cy / cw * 0.5 + 0.5)) * this.height, w: cw };
  }

  /** Set the camera without drawing, so other layers can project through it. */
  look(cam) {
    const aspect = this.width / this.height || 1.8;
    this.eye = cam.eye;
    this.fog = cam.fog;
    this.view = mat4LookAt(cam.eye, cam.target, [0, 1, 0]);
    this.aspect = aspect;
    this.nearProjection = mat4Perspective(cam.fov, aspect, 0.5, 1600);
    this.farProjection = mat4Perspective(cam.fov, aspect, 20, 60000);
    this.viewProj = mat4Multiply(this.nearProjection, this.view);
  }

  render(cam, time, fx = {}) {
    this.resize();
    if (!this.width || !this.height) return;
    this.look(cam);
    if (this.stage.available) {
      // The Tower stands hundreds to thousands of units off and the arena a
      // hundred. Under one near and far plane the arena's depth would be too
      // coarse to draw, so each gets its own projection: the Tower first,
      // then a clean depth for the arena, which from a duel's camera is always
      // in front of the Tower. Both are the same scene and the same camera.
      if (this.stage.begin(mat4Multiply(this.farProjection, this.view), this.eye, { color: WORLD.haze, nearFarAmount: this.fog })) {
        this.stage.draw(0, this.staticCount);
        if (this.arenaCount > 0) {
          this.stage.clearDepth();
          this.stage.setViewProj(this.viewProj);
          this.stage.draw(this.staticCount, this.arenaCount);
        }
        this.stage.end({ ...fx, glitch: (fx.glitch ?? 0) * 0.6, vignette: 0.1, scan: 0.04 });
      }
      return;
    }
    // Without WebGL the projection is a costly sort, so it is refreshed a few
    // times a second rather than every frame, and triangles too small to see
    // are left out.
    if (Math.abs(time - this.lastFallback) < 0.2) return;
    this.lastFallback = time;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const list = [];
    const [near, far, amount] = this.fog;
    for (const tri of this.triangles) {
      const a = this.project(tri.a[0], tri.a[1], tri.a[2]);
      const p = this.project(tri.b[0], tri.b[1], tri.b[2]);
      const q = this.project(tri.c[0], tri.c[1], tri.c[2]);
      if (!a || !p || !q) continue;
      if (Math.max(a.x, p.x, q.x) < 0 || Math.min(a.x, p.x, q.x) > this.width) continue;
      // Twice the area, in square pixels.
      const area = Math.abs((p.x - a.x) * (q.y - a.y) - (q.x - a.x) * (p.y - a.y));
      if (area < 2.5) continue;
      list.push({ depth: (a.w + p.w + q.w) / 3, a, p, q, col: tri.col });
    }
    list.sort((x, y) => y.depth - x.depth);
    for (const tri of list) {
      const d = clamp(((tri.depth - near) / Math.max(1, far - near)) * amount, 0, 1);
      const mixInto = (c, f) => Math.round(clamp(c + (f - c) * d, 0, 1) * 255);
      ctx.fillStyle = `rgb(${mixInto(tri.col[0], WORLD.haze[0])}, ${mixInto(tri.col[1], WORLD.haze[1])}, ${mixInto(tri.col[2], WORLD.haze[2])})`;
      ctx.beginPath();
      ctx.moveTo(tri.a.x * this.dpr, tri.a.y * this.dpr);
      ctx.lineTo(tri.p.x * this.dpr, tri.p.y * this.dpr);
      ctx.lineTo(tri.q.x * this.dpr, tri.q.y * this.dpr);
      ctx.closePath();
      ctx.fill();
    }
  }
}
