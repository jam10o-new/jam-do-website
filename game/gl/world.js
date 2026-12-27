/**
 * The world the game takes place in, and the Tower standing in it.
 *
 * Every scene is the same world, in the battle's own units (one cell of the
 * arena is one unit). The arena a duel is fought on lies at the origin. The
 * Tower stands beyond the arena's far side, its plaza touching the arena's
 * edge, and the sun hangs at a fixed bearing. The battle board looks at the
 * arena from one point; this view draws the rest of the world from that same
 * point with a wider lens, so the Tower is where it should be behind the
 * arena, and orbits with the board when the player turns it. The fighter
 * select and Tower views orbit the Tower on a slow cinematic camera instead.
 *
 * The Tower is built from the same masonry as the arenas (see `masonry.js`)
 * and baked once; only the camera moves. Without WebGL its triangles are
 * projected onto a 2D canvas a few times a second.
 */
import { GLStage, STRIDE } from './stage.js';
import { Mason, buildPlaza, buildTower, STONE } from './masonry.js';
import { mat4LookAt, mat4Multiply, mat4Perspective } from './mat.js';
import { clamp } from '../ui/theme.js';

/** Where everything stands. Coordinates are battle units; y is up. */
export const WORLD = {
  /** The arena spans this far from the origin on each side; its floor top is at `floor`. */
  arena: { half: 50, floor: 10 },
  /** The Tower's axis, and the stack above it. */
  tower: { x: 0, z: -78, plaza: 30, levels: 11, tierHeight: 9, base: 0.6, radius0: 22, radiusStep: 1.3, lean: 0.9 },
  /** The sun: a bearing in radians around the Tower (0 looks toward +z) and its height. */
  sun: { bearing: 2.95, elevation: 0.4 },
  /** The sky's colour where things fade with distance. */
  haze: [0.17, 0.06, 0.26],
};

export function towerRadius(level) {
  const t = WORLD.tower;
  return Math.max(t.radius0 * 0.32, t.radius0 - level * t.radiusStep);
}

export function towerLean(level) {
  return [WORLD.tower.x + level * WORLD.tower.lean * 0.3 + level * level * 0.04, WORLD.tower.z + level * 0.14];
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
export function camera(eye, target, fov, fog = [120, 420, 0.9]) {
  return { eye, target, fov, fog };
}

/** The battle camera: where the board stands and looks, in world units, with a wider lens to show the sky. */
export function battleCamera(board) {
  const cam = board.camera;
  const zoom = 108 / cam.zoom;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const half = WORLD.arena.half;
  const target = [cam.panX, 5, cam.panZ];
  const eye = [target[0] + zoom * cp * Math.sin(cam.yaw), target[1] + zoom * sp, target[2] + zoom * cp * Math.cos(cam.yaw)];
  void half;
  return camera(eye, target, (84 * Math.PI) / 180, [140, 520, 0.92]);
}

/** The cinematic camera: a slow orbit of the Tower, looking up at it from its foot. */
export function orbitCamera(time, view) {
  const t = WORLD.tower;
  const spec = view === 'match' ? { dist: 96, height: 9, aim: 46, fov: 60, speed: 0.021 } : { dist: 78, height: 6, aim: 44, fov: 64, speed: 0.03 };
  const angle = time * spec.speed + 0.9;
  const eye = [t.x + Math.sin(angle) * spec.dist, spec.height + Math.sin(time * 0.07) * 0.6, t.z + Math.cos(angle) * spec.dist];
  return camera(eye, [t.x + 2, spec.aim, t.z], (spec.fov * Math.PI) / 180, [90, 340, 0.9]);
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
    });
    // The slab the arena lies on: the arena itself is drawn by the battle board
    // on top of this, so it shows only from the cinematic camera.
    const h = WORLD.arena.half;
    m.slab({ x: 0, y: WORLD.arena.floor - 14, z: 0, hx: h, hz: h, thickness: 13.6, col: STONE.dark, top: [0.09, 0.06, 0.17], seams: 10 });
    this.vertexData = m.trim();
    this.vertexCount = this.vertexData.length / STRIDE;
    this.triangles = m.triangles;
    if (this.stage.available) this.stage.upload(this.vertexData);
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
    const view = mat4LookAt(cam.eye, cam.target, [0, 1, 0]);
    const projection = mat4Perspective(cam.fov, aspect, 0.5, 900);
    this.viewProj = mat4Multiply(projection, view);
  }

  render(cam, time, fx = {}) {
    this.resize();
    if (!this.width || !this.height) return;
    this.look(cam);
    if (this.stage.available) {
      if (this.stage.begin(this.viewProj, this.eye, { color: WORLD.haze, nearFarAmount: this.fog })) {
        this.stage.draw(this.vertexCount);
        this.stage.end({ ...fx, glitch: (fx.glitch ?? 0) * 0.6, vignette: 0.1, scan: 0.04 });
      }
      return;
    }
    // Without WebGL the projection is a costly sort, so it is refreshed a few
    // times a second rather than every frame.
    if (Math.abs(time - this.lastFallback) < 0.12) return;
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
