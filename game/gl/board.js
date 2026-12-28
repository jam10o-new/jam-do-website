/**
 * The battle board. The arena is a piece of the Tower that has fallen away: a
 * heightfield of stone drawn with WebGL, dressed beyond its edges with the
 * masonry it broke from, with glowing edges where it drops, then sent through
 * the shared glitch shader. Fighters, health and everything that must stay
 * crisp are drawn on an aligned 2D overlay. Without WebGL the terrain and its
 * masonry are projected onto the overlay instead. Each board owns its camera.
 */
import { GLStage, MeshBuilder, STRIDE } from './stage.js';
import { Mason, STONE } from './masonry.js';
import { sunDirection } from './world.js';
import { mat4LookAt, mat4Multiply, mat4Perspective } from './mat.js';
import { FONT, HEX, T, clamp, hash, hexRgba, mix } from '../ui/theme.js';
import { drawCrystal, glyph } from '../ui/icons.js';

export const UNIT = 16;

const FOG = { color: [0.09, 0.04, 0.17], nearFarAmount: [70, 190, 0.72] };
/** Layers of floor beneath the whole arena; the fighters stand on top of it. */
const FLOOR = 10;

/**
 * The stone of each environment, by height: the floor the fighters walk on,
 * what stands above it, and (where it has one) the lowered or worked stone.
 */
const STONE_OF = {
  'fallen-column': { floor: [0.1, 0.065, 0.19], raised: [0.66, 0.5, 0.62], low: [0.07, 0.045, 0.13] },
  'bust-pedestal': { floor: [0.13, 0.085, 0.23], raised: [0.7, 0.56, 0.68], low: [0.09, 0.06, 0.16] },
  'pillar-top': { floor: [0.2, 0.14, 0.3], raised: [0.56, 0.44, 0.3], low: [0.1, 0.06, 0.18] },
  'floor-slab': { floor: [0.11, 0.075, 0.2], raised: [0.58, 0.44, 0.58], low: [0.08, 0.05, 0.14] },
};

/** The masonry each environment is dressed with beyond its edges, cached once built. */
const DRESSING = new Map();
/** A fighter's eye sits this far above its feet, in board units. */
const EYE = 1.5;
const TAU = Math.PI * 2;

export class BoardView {
  constructor(glCanvas, overlayCanvas, shell) {
    this.glCanvas = glCanvas;
    this.overlay = overlayCanvas;
    this.shell = shell;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    // The arena is a broken tile about sixty units across, so the view starts closer than for a full floor.
    this.defaultCamera = { yaw: 0.62, pitch: 0.82, zoom: 1.15, panX: 0, panZ: 0 };
    this.camera = { ...this.defaultCamera };
    /** Called after an orbit drag with the change in yaw, in radians. */
    this.onOrbit = null;
    this.terrain = null;
    this.tops = null;
    this.meshDirty = false;
    this.vertexData = null;
    this.vertexCount = 0;
    this.scene = null;
    this.viewProj = null;
    this.eye = [0, 0, 0];
    this.time = 0;
    /**
     * When set, the arena mesh is handed to this function instead of drawn on
     * the board's own WebGL canvas: the world scene draws it with the Tower in
     * one depth pass. The function returns true when that scene drew it.
     */
    this.onMesh = null;
    /** True once the world scene has taken the arena mesh for the current terrain. */
    this.meshExternal = false;
    /** Short-lived marks drawn on the board itself: sight lines, push streaks, portals, reticles. */
    this.marks = [];
    this.stage = new GLStage(glCanvas);
    this.attachControls();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(shell);
    }
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resetView() {
    this.camera = { ...this.defaultCamera };
  }

  orbit(dx, dy) {
    this.camera.yaw -= dx * 0.008;
    this.camera.pitch = clamp(this.camera.pitch + dy * 0.006, 0.22, 1.45);
  }

  panPixels(dx, dy) {
    const dist = 108 / this.camera.zoom;
    const worldPerPixel = (0.767 * dist) / Math.max(1, this.height);
    const sy = Math.sin(this.camera.yaw);
    const cy = Math.cos(this.camera.yaw);
    this.camera.panX = clamp(this.camera.panX - (dx * cy + dy * sy) * worldPerPixel, -40, 40);
    this.camera.panZ = clamp(this.camera.panZ + (dx * sy - dy * cy) * worldPerPixel, -40, 40);
  }

  pinchInfo(pointers) {
    const [a, b] = [...pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  /** True when a pointer event started on the 3D board itself, not an overlay control. */
  isBoardTarget(target) {
    return !target || target === this.shell || target === this.glCanvas || target === this.overlay;
  }

  attachControls() {
    const shell = this.shell;
    const pointers = new Map();
    let pinch = null;
    let moved = false;
    let lastTap = 0;
    let tapX = 0;
    let tapY = 0;
    shell.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button > 2) return;
      // Buttons, cards, the timeline and other overlay controls sit on top of
      // the shell; only drags that start on the board itself move the camera.
      if (!this.isBoardTarget(event.target)) return;
      try {
        shell.setPointerCapture(event.pointerId);
      } catch (error) {
        /* ignore */
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, button: event.button, type: event.pointerType });
      if (pointers.size === 1) moved = false;
      if (pointers.size === 2) pinch = this.pinchInfo(pointers);
      event.preventDefault();
    });
    shell.addEventListener('pointermove', (event) => {
      const pointer = pointers.get(event.pointerId);
      if (!pointer) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (pointers.size === 1) {
        if (pointer.button === 1 || pointer.button === 2 || event.shiftKey) this.panPixels(dx, dy);
        else {
          const beforeYaw = this.camera.yaw;
          this.orbit(dx, dy);
          if (typeof this.onOrbit === 'function') this.onOrbit(this.camera.yaw - beforeYaw, dx, dy);
        }
      } else if (pointers.size === 2) {
        const info = this.pinchInfo(pointers);
        if (pinch) {
          if (pinch.dist > 0 && info.dist > 0) this.camera.zoom = clamp(this.camera.zoom * (info.dist / pinch.dist), 0.45, 3.2);
          this.panPixels(info.mx - pinch.mx, info.my - pinch.my);
        }
        pinch = info;
      }
      event.preventDefault();
    });
    const release = (event) => {
      const pointer = pointers.get(event.pointerId);
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = null;
      if (event.type === 'pointerup' && pointer && pointer.type !== 'mouse' && !moved && pointers.size === 0) {
        const now = performance.now();
        if (now - lastTap < 350 && Math.abs(event.clientX - tapX) < 32 && Math.abs(event.clientY - tapY) < 32) {
          this.resetView();
          lastTap = 0;
        } else {
          lastTap = now;
          tapX = event.clientX;
          tapY = event.clientY;
        }
      }
    };
    shell.addEventListener('pointerup', release);
    shell.addEventListener('pointercancel', release);
    shell.addEventListener('lostpointercapture', release);
    shell.addEventListener(
      'wheel',
      (event) => {
        if (!this.isBoardTarget(event.target)) return;
        event.preventDefault();
        this.camera.zoom = clamp(this.camera.zoom * Math.exp(-event.deltaY * 0.0014), 0.45, 3.2);
      },
      { passive: false },
    );
    shell.addEventListener('dblclick', (event) => {
      if (!this.isBoardTarget(event.target)) return;
      event.preventDefault();
      this.resetView();
    });
    shell.addEventListener('contextmenu', (event) => {
      if (this.isBoardTarget(event.target)) event.preventDefault();
    });
  }

  resize() {
    const rect = this.shell.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.overlay.width = Math.max(1, Math.round(width * dpr));
    this.overlay.height = Math.max(1, Math.round(height * dpr));
    this.stage.resize(width, height, dpr);
  }

  setTerrain(meta) {
    this.terrain = { width: meta.width, depth: meta.depth, height: meta.height };
    this.tops = Int16Array.from(meta.tops);
    this.environment = STONE_OF[meta.environment] ? meta.environment : 'floor-slab';
    this.meshDirty = true;
  }

  resetTerrain(baseTops) {
    if (!this.tops || !baseTops) return;
    this.tops.set(baseTops);
    this.meshDirty = true;
  }

  applyTerrainDiff(diff) {
    if (!this.tops) return;
    for (const [index, top] of diff) this.tops[index] = top;
    this.meshDirty = true;
  }

  setScene(scene) {
    this.scene = scene;
  }

  computeViewProj() {
    const cam = this.camera;
    const aspect = this.width / this.height || 4 / 3;
    const target = [50 + cam.panX, 5, 50 + cam.panZ];
    const dist = 108 / cam.zoom;
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    this.eye = [target[0] + dist * cp * Math.sin(cam.yaw), target[1] + dist * sp, target[2] + dist * cp * Math.cos(cam.yaw)];
    const view = mat4LookAt(this.eye, target, [0, 1, 0]);
    const projection = mat4Perspective((42 * Math.PI) / 180, aspect, 0.5, 500);
    return mat4Multiply(projection, view);
  }

  projectPoint(matrix, x, y, z) {
    const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
    if (cw <= 0.001) return null;
    return { x: (cx / cw * 0.5 + 0.5) * this.width, y: (1 - (cy / cw * 0.5 + 0.5)) * this.height, w: cw };
  }

  terrainHeightAt(worldX, worldZ) {
    if (!this.tops || !this.terrain) return 10;
    const cx = Math.floor(worldX);
    const cz = Math.floor(worldZ);
    if (cx < 0 || cz < 0 || cx >= this.terrain.width || cz >= this.terrain.depth) return 10;
    const top = this.tops[cz * this.terrain.width + cx];
    return top >= 0 ? top + 1 : 10;
  }

  /** The stone colour of a cell top: the floor, what stands above it, or what was cut below it. */
  topColor(h, x, z) {
    const stone = STONE_OF[this.environment] ?? STONE_OF['floor-slab'];
    const k = clamp((h - FLOOR) / 9, 0, 1);
    const base = h < FLOOR ? stone.low : h === FLOOR ? stone.floor : stone.raised;
    // Raised stone is paler the higher it stands.
    const lift = h > FLOOR ? 1 + k * 0.25 : 1;
    const tint = ((x + z) & 1 ? 0.94 : 1) * (0.97 + ((x * 7 + z * 13) % 5) * 0.014) * lift;
    return [base[0] * tint, base[1] * tint, base[2] * tint];
  }

  /**
   * The masonry the arena broke away from, standing or lying beyond its
   * edges and below it. It is never inside the arena, so it cannot hide a
   * fighter. Built once for each environment.
   */
  dressing() {
    let data = DRESSING.get(this.environment);
    if (data !== undefined) return data;
    const m = new Mason(32768);
    // The masonry beyond the arena is lit from the same sun as the sky behind it.
    m.light = sunDirection();
    DRESS_BUILDERS[this.environment]?.(m);
    data = { vertices: m.trim(), triangles: m.triangles };
    DRESSING.set(this.environment, data);
    return data;
  }

  buildMesh() {
    if (!this.terrain || !this.tops) return;
    const width = this.terrain.width;
    const depth = this.terrain.depth;
    const tops = this.tops;
    const heights = new Int16Array(width * depth);
    for (let i = 0; i < tops.length; i++) heights[i] = tops[i] >= 0 ? tops[i] + 1 : -5;
    const b = new MeshBuilder(32768);
    const grid = [1, 0.25, 0.82, 0.5];
    const cliff = [0.2, 0.92, 1, 1];
    const groove = [0.12, 0.06, 0.2, 1];
    const floor = FLOOR;
    const strip = (x0, z0, x1, z1, h, w, color, glow) => {
      // A thin quad along a top edge, lifted a hair so it does not z-fight.
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * w * 0.5;
      const nz = (dx / len) * w * 0.5;
      const y = h + 0.03;
      b.quad([x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz], color, glow);
    };
    for (let z = 0; z < depth; z++) {
      for (let x = 0; x < width; x++) {
        const index = z * width + x;
        const h = heights[index];
        if (tops[index] < 0) continue;
        const c = this.topColor(h, x, z);
        b.quad([x, h, z], [x, h, z + 1], [x + 1, h, z + 1], [x + 1, h, z], c);
        // Beyond the arena edge there is no neighbour: the fragment's side
        // falls away to a ragged bottom, as a broken piece of the Tower would.
        const bottom = -(4 + hash(x, z, 21) * 6);
        const east = x + 1 >= width ? bottom : heights[index + 1];
        const west = x - 1 < 0 ? bottom : heights[index - 1];
        const south = z + 1 >= depth ? bottom : heights[index + width];
        const north = z - 1 < 0 ? bottom : heights[index - width];
        const wall = (a, p, q, r, s, factor) => b.quad(a, p, q, r, s, [c[0] * factor, c[1] * factor * 0.92, c[2] * factor]);
        if (east < h) wall([x + 1, east, z], [x + 1, h, z], [x + 1, h, z + 1], [x + 1, east, z + 1], 0.5);
        if (west < h) wall([x, west, z + 1], [x, h, z + 1], [x, h, z], [x, west, z], 0.36);
        if (south < h) wall([x, south, z + 1], [x, h, z + 1], [x + 1, h, z + 1], [x + 1, south, z + 1], 0.44);
        if (north < h) wall([x + 1, north, z], [x + 1, h, z], [x, h, z], [x, north, z], 0.3);
        // Stone seams across the floor, fluting along a raised drum, and a
        // bright line along every drop.
        if (this.environment === 'fallen-column' && h > floor + 3) {
          if (x % 2 === 0) strip(x + 0.5, z, x + 0.5, z + 1, h, 0.16, groove, 0);
        } else if (h === floor && x % 10 === 0) strip(x, z, x, z + 1, h, 0.08, grid, 0.3);
        if (h === floor && z % 10 === 0) strip(x, z, x + 1, z, h, 0.08, grid, 0.3);
        if (east < h) strip(x + 1, z, x + 1, z + 1, h, 0.14, cliff, 1);
        if (west < h) strip(x, z, x, z + 1, h, 0.14, cliff, 1);
        if (south < h) strip(x, z + 1, x + 1, z + 1, h, 0.14, cliff, 1);
        if (north < h) strip(x, z, x + 1, z, h, 0.14, cliff, 1);
      }
    }
    const stone = b.trim();
    const dressed = this.dressing();
    this.dressingTriangles = dressed.triangles;
    const all = new Float32Array(stone.length + dressed.vertices.length);
    all.set(stone, 0);
    all.set(dressed.vertices, stone.length);
    this.vertexData = all;
    this.vertexCount = this.vertexData.length / STRIDE;
    // The world scene takes the arena when it can draw it with the Tower;
    // otherwise the board draws it itself, with WebGL or its 2D fallback.
    this.meshExternal = false;
    if (typeof this.onMesh === 'function') this.meshExternal = this.onMesh(this.vertexData) === true;
    if (!this.meshExternal && this.stage.available) this.stage.upload(this.vertexData);
    this.meshDirty = false;
  }

  /** Build the arena mesh now if the terrain has changed, without drawing anything. */
  syncMesh() {
    if (!this.terrain || !this.tops) return;
    if (this.meshDirty || !this.vertexData) this.buildMesh();
  }

  /** Coarse projected terrain for browsers without WebGL. */
  drawFallbackTerrain(ctx, matrix) {
    if (!this.tops || !this.terrain) return;
    const width = this.terrain.width;
    const depth = this.terrain.depth;
    const tops = this.tops;
    const step = 2;
    const cells = [];
    for (let z = 0; z < depth; z += step) {
      for (let x = 0; x < width; x += step) {
        let h = -1;
        let anySolid = false;
        for (let dz = 0; dz < step && z + dz < depth; dz++) {
          for (let dx = 0; dx < step && x + dx < width; dx++) {
            const top = tops[(z + dz) * width + x + dx];
            if (top >= 0) {
              anySolid = true;
              h = Math.max(h, top + 1);
            }
          }
        }
        if (!anySolid) continue;
        const center = this.projectPoint(matrix, x + step / 2, h, z + step / 2);
        if (!center) continue;
        cells.push({ x, z, h, depth: center.w });
      }
    }
    cells.sort((a, b) => b.depth - a.depth);
    const dressed = this.dressing();
    const triangles = [];
    for (const tri of dressed.triangles) {
      const a = this.projectPoint(matrix, tri.a[0], tri.a[1], tri.a[2]);
      const p = this.projectPoint(matrix, tri.b[0], tri.b[1], tri.b[2]);
      const q = this.projectPoint(matrix, tri.c[0], tri.c[1], tri.c[2]);
      if (!a || !p || !q) continue;
      triangles.push({ depth: (a.w + p.w + q.w) / 3, a, p, q, col: tri.col });
    }
    const list = [...triangles, ...cells.map((cell) => ({ cell, depth: this.projectPoint(matrix, cell.x, cell.h, cell.z)?.w ?? 0 }))];
    list.sort((a, b) => b.depth - a.depth);
    for (const item of list) {
      if (item.cell) {
        const cell = item.cell;
        const p = [
          this.projectPoint(matrix, cell.x, cell.h, cell.z),
          this.projectPoint(matrix, cell.x + step, cell.h, cell.z),
          this.projectPoint(matrix, cell.x + step, cell.h, cell.z + step),
          this.projectPoint(matrix, cell.x, cell.h, cell.z + step),
        ];
        if (p.some((point) => point === null)) continue;
        ctx.beginPath();
        ctx.moveTo(p[0].x, p[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(p[i].x, p[i].y);
        ctx.closePath();
        // The same stone the WebGL board uses, by environment and height.
        const c = this.topColor(cell.h, cell.x, cell.z);
        ctx.fillStyle = `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
        ctx.fill();
        // A bright line along every drop, as the board draws.
        const at = this.tops[cell.z * this.terrain.width + cell.x];
        ctx.strokeStyle = at > FLOOR ? 'rgba(43,227,255,0.55)' : 'rgba(255,79,216,0.22)';
        ctx.lineWidth = at > FLOOR ? 1.2 : 0.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = `rgb(${Math.round(clamp(item.col[0], 0, 1) * 255)}, ${Math.round(clamp(item.col[1], 0, 1) * 255)}, ${Math.round(clamp(item.col[2], 0, 1) * 255)})`;
        ctx.beginPath();
        ctx.moveTo(item.a.x, item.a.y);
        ctx.lineTo(item.p.x, item.p.y);
        ctx.lineTo(item.q.x, item.q.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // ------------------------------------------------------------- overlay ---

  /** Viewport point of a fighter's crystal, for effects that belong to it. */
  fighterAnchor(index) {
    if (!this.scene || !this.scene.frame || !this.viewProj) return null;
    const fighter = this.scene.frame.fighters && this.scene.frame.fighters[index];
    if (!fighter || fighter.dead) return null;
    const p = this.projectPoint(this.viewProj, fighter.x / UNIT, fighter.y / UNIT + 1.7, fighter.z / UNIT);
    if (!p) return null;
    const rect = this.shell.getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  drawPlate(ctx, x, y, w, h) {
    const c = 3;
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + c);
    ctx.closePath();
  }

  drawFighter(ctx, entity, time) {
    const { base, top, radius, color, fighter, isPlayer } = entity;
    if (fighter.dead) {
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, radius * 0.8, radius * 0.36, 0, 0, TAU);
      ctx.fillStyle = 'rgba(20,10,34,0.8)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,170,220,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(top.x - radius * 0.5, top.y - radius * 0.5);
      ctx.lineTo(top.x + radius * 0.5, top.y + radius * 0.5);
      ctx.moveTo(top.x + radius * 0.5, top.y - radius * 0.5);
      ctx.lineTo(top.x - radius * 0.5, top.y + radius * 0.5);
      ctx.stroke();
      return;
    }
    // Ground ring.
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, radius, radius * 0.46, 0, 0, TAU);
    ctx.fillStyle = hexRgba(color, 0.2);
    ctx.fill();
    ctx.strokeStyle = isPlayer ? '#ffffff' : color;
    ctx.lineWidth = isPlayer ? 2 : 1.6;
    ctx.stroke();
    if (isPlayer) {
      ctx.save();
      ctx.setLineDash([5, 7]);
      ctx.lineDashOffset = -time * 26;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, radius * 1.45, radius * 0.66, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    // Pillar of light.
    const pillar = ctx.createLinearGradient(base.x, base.y, top.x, top.y);
    pillar.addColorStop(0, hexRgba(color, 0.05));
    pillar.addColorStop(1, hexRgba(color, 0.6));
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.strokeStyle = pillar;
    ctx.lineWidth = Math.max(3, radius * 0.36);
    ctx.lineCap = 'round';
    ctx.stroke();
    // Crystal body.
    drawCrystal(ctx, top.x, top.y, radius * 0.92, color, entity.secondary ?? null);
    if (fighter.hiddenTicks > 0) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(top.x, top.y, radius * 1.15, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (fighter.markTicks > 0) glyph(ctx, 'spark', top.x + radius * 0.95, top.y - radius * 0.95, 4.5, '#ffe36a');

    // Health plate with a trailing ghost of recent damage.
    const maxHealth = Math.max(1, fighter.maxHealth || 300);
    const share = clamp(fighter.health / maxHealth, 0, 1);
    const ghost = entity.ghost ?? share;
    const barWidth = Math.max(52, radius * 3.8);
    const barHeight = 7;
    const barX = top.x - barWidth / 2;
    const barY = top.y - radius - 20;
    this.drawPlate(ctx, barX - 1.5, barY - 1.5, barWidth + 3, barHeight + 3);
    ctx.fillStyle = 'rgba(6,3,14,0.86)';
    ctx.fill();
    ctx.strokeStyle = hexRgba(color, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
    this.drawPlate(ctx, barX, barY, barWidth, barHeight);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(barX, barY, barWidth * ghost, barHeight);
    const fill = ctx.createLinearGradient(barX, barY, barX, barY + barHeight);
    fill.addColorStop(0, mix(color, '#ffffff', 0.45));
    fill.addColorStop(1, color);
    ctx.fillStyle = fill;
    ctx.fillRect(barX, barY, barWidth * share, barHeight);
    ctx.restore();
    ctx.font = `700 11px ${FONT.ui}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3eaff';
    ctx.fillText(String(Math.max(0, fighter.health)), barX + barWidth + 6, barY + barHeight / 2 + 0.5);
    if (entity.name) {
      ctx.font = `700 11.5px ${FONT.ui}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6,3,14,0.85)';
      ctx.strokeText(entity.name, top.x, barY - 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(entity.name, top.x, barY - 8);
    }
  }

  drawEntity(ctx, entity, time) {
    if (entity.kind === 'fighter') {
      this.drawFighter(ctx, entity, time);
      return;
    }
    const { color } = entity;
    if (entity.kind === 'spire') {
      const { base, top, radius } = entity;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = hexRgba(color, 0.5);
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - radius);
      ctx.lineTo(top.x + radius, top.y);
      ctx.lineTo(top.x, top.y + radius);
      ctx.lineTo(top.x - radius, top.y);
      ctx.closePath();
      ctx.fillStyle = hexRgba(color, 0.42);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      return;
    }
    if (entity.kind === 'turret') {
      const { base, radius } = entity;
      ctx.fillStyle = hexRgba(color, 0.9);
      ctx.fillRect(base.x - radius, base.y - radius, radius * 2, radius * 2);
      ctx.strokeStyle = 'rgba(8,8,14,0.9)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(base.x - radius, base.y - radius, radius * 2, radius * 2);
      return;
    }
    if (entity.kind === 'construct') {
      const { base, top, radius, construct } = entity;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = hexRgba(color, 0.6);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - radius);
      ctx.lineTo(top.x + radius, top.y);
      ctx.lineTo(top.x, top.y + radius);
      ctx.lineTo(top.x - radius, top.y);
      ctx.closePath();
      const modeColor = construct.mode === 'sword' ? '#ff6b5e' : construct.mode === 'shield' ? '#69c7ff' : color;
      ctx.fillStyle = hexRgba(modeColor, 0.5);
      ctx.fill();
      ctx.strokeStyle = construct.tag === 'reality-bubble' ? hexRgba(color, 0.35) : modeColor;
      ctx.lineWidth = construct.tag === 'reality-bubble' ? 1 : 1.5;
      ctx.stroke();
      const share = clamp(construct.health / Math.max(1, construct.maxHealth), 0, 1);
      if (share < 1) {
        ctx.fillStyle = 'rgba(4,5,10,0.7)';
        ctx.fillRect(top.x - radius, top.y - radius - 7, radius * 2, 3);
        ctx.fillStyle = color;
        ctx.fillRect(top.x - radius, top.y - radius - 7, radius * 2 * share, 3);
      }
      if (construct.tag === 'trale-clone') {
        ctx.font = `600 10px ${FONT.ui}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f0e6a8';
        ctx.fillText('Trale clone', top.x, top.y - radius - (share < 1 ? 12 : 6));
      }
    }
  }

  /** Ground ring showing the selected card's reach around the player. */
  drawRange(ctx, range, fighterPoints, project, time) {
    if (!range) return;
    const center = fighterPoints[range.owner];
    if (!center) return;
    const radius = range.units;
    if (!(radius > 0)) return;
    const points = [];
    for (let i = 0; i < 72; i++) {
      const angle = (i / 72) * TAU;
      const point = project(center.x + Math.cos(angle) * radius, center.y - 0.84, center.z + Math.sin(angle) * radius);
      if (point) points.push(point);
    }
    if (points.length < 3) return;
    const color = HEX[range.color] || '#ffffff';
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.fillStyle = hexRgba(color, 0.09);
    ctx.fill();
    ctx.setLineDash([9, 7]);
    ctx.lineDashOffset = -time * 30;
    ctx.strokeStyle = hexRgba(color, 0.95);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    const label = project(center.x, center.y - 0.5, center.z - radius);
    if (label) {
      ctx.font = `700 11px ${FONT.ui}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6,3,14,0.85)';
      ctx.strokeText(`range ${radius}`, label.x, label.y - 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`range ${radius}`, label.x, label.y - 5);
    }
    ctx.restore();
  }

  /** Sample the arc of an in-flight card at progress 0..1. */
  arcPoint(from, to, progress, lift) {
    const t = clamp(progress, 0, 1);
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t + Math.sin(Math.PI * t) * lift, z: from.z + (to.z - from.z) * t };
  }

  /** A fighter's board-space point from a frame position, lifted to the crystal the way `fighterPoints` are. */
  boardPoint(position) {
    return { x: position.x / UNIT, y: position.y / UNIT + 0.95, z: position.z / UNIT };
  }

  /** The eye on a fighter's sight line for a board-space fighter point. */
  eyePoint(point) {
    return { x: point.x, y: point.y - 0.84 + EYE, z: point.z };
  }

  /** A point a fraction of the way from one board point to another. */
  alongPoint(from, to, fraction) {
    return {
      x: from.x + (to.x - from.x) * fraction,
      y: from.y + (to.y - from.y) * fraction,
      z: from.z + (to.z - from.z) * fraction,
    };
  }

  /**
   * Where a card's flight is stopped before its target: the first solid ground
   * on the sight line when the line is blocked, or the edge of the card's reach
   * when the target is out of range. Both are found on the anchored line from
   * the casting point to the target's application point. Null when the card
   * reaches its target.
   */
  flightLimit(from, to, item) {
    const offReach = item.withinReach === false;
    const blocked = item.sight === 'blocked';
    if (!offReach && !blocked) return null;
    let fraction = 1;
    let stop = null;
    if (blocked) {
      const hit = this.sightBlock(this.eyePoint(from), this.eyePoint(to));
      if (hit) {
        const span = Math.hypot(to.x - from.x, to.z - from.z);
        const at = span > 0 ? Math.hypot(hit.x - from.x, hit.z - from.z) / span : 0;
        if (at > 0 && at < fraction) {
          fraction = at;
          stop = this.alongPoint(from, to, at);
        }
      }
    }
    if (offReach) {
      const range = item.rangeUnits;
      const span = Math.hypot(to.x - from.x, to.z - from.z);
      if (range > 0 && span > range) {
        const at = range / span;
        if (at < fraction) {
          fraction = at;
          stop = this.alongPoint(from, to, at);
        }
      } else if (stop === null) {
        // The target lies inside the reach measured from the casting point
        // (the caster can still be out of range on the application tick):
        // keep rendering the shot, falling short as before.
        fraction = 0.72;
        stop = this.alongPoint(from, to, 0.72);
      }
    }
    return stop ? { fraction, point: stop } : null;
  }

  /**
   * Where solid ground first cuts the line of sight between two eyes, or null
   * when the line is clear. The eyes are in board units. The march follows the
   * rule the engine applies: a solid cell anywhere along the line blocks sight.
   */
  sightBlock(from, to) {
    if (!this.tops || !this.terrain) return null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.5));
    for (let i = 1; i < steps; i++) {
      const x = from.x + (dx * i) / steps;
      const y = from.y + (dy * i) / steps;
      const z = from.z + (dz * i) / steps;
      const cx = Math.floor(x);
      const cz = Math.floor(z);
      if (cx < 0 || cz < 0 || cx >= this.terrain.width || cz >= this.terrain.depth) continue;
      const top = this.tops[cz * this.terrain.width + cx];
      if (top >= 0 && top + 1 > y) return { x, y, z };
    }
    return null;
  }

  /** Put a short-lived mark on the board. `at` is where it belongs. */
  addMark(mark) {
    if (this.marks.length > 48) this.marks.shift();
    this.marks.push({ age: 0, life: mark.life ?? 0.5, ...mark });
  }

  /** A card in flight and what it is going to do, joined from the scene. */
  flights(frame) {
    const list = [];
    for (const item of frame.inFlight ?? []) {
      const info = this.scene.placed ? this.scene.placed.get(item.seq) : null;
      const teleporting = (item.kinds ?? []).some((kind) => kind === 'teleport' || kind === 'teleport-random');
      list.push({
        ...item,
        teleporting,
        needsVisibility: info ? info.needsVisibility : (item.needsVisibility ?? false),
        withinReach: info ? info.withinReach : (item.withinReach ?? null),
        sight: info ? info.sight : (item.sight ?? null),
        rangeUnits: info ? info.rangeUnits : (item.rangeUnits ?? null),
      });
    }
    return list;
  }

  /**
   * The line between a caster and its target. It shows the rule the card must
   * satisfy: a clear line glows and carries energy toward the target; one that
   * solid ground breaks stops at the obstacle; one to a hidden target is a
   * question. A card that cannot reach shows its line falling short.
   */
  drawSightLine(ctx, from, to, project, item, time) {
    const color = HEX[item.color] || '#ffffff';
    const eyeA = this.eyePoint(from);
    const eyeB = this.eyePoint(to);
    const a = project(eyeA.x, eyeA.y, eyeA.z);
    if (!a) return;
    const offReach = item.withinReach === false;
    const blocked = item.sight === 'blocked';
    const hidden = item.sight === 'hidden';
    const limit = this.flightLimit(from, to, item);
    const end = limit ? this.eyePoint(limit.point) : eyeB;
    const b = project(end.x, end.y, end.z);
    const tone = blocked || offReach ? T.bad : hidden ? T.muted : item.color && HEX[item.color] ? color : T.cyan;
    ctx.save();
    ctx.lineCap = 'round';
    if (hidden) {
      ctx.setLineDash([3, 7]);
      ctx.strokeStyle = hexRgba(tone, 0.5);
      ctx.lineWidth = 1.4;
    } else {
      ctx.strokeStyle = hexRgba(tone, 0.22);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // Energy runs along a clear line toward the target.
      ctx.setLineDash([7, 9]);
      ctx.lineDashOffset = -time * 46;
      ctx.strokeStyle = hexRgba(tone, 0.9);
      ctx.lineWidth = 1.6;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (blocked || offReach) {
      // Past the break the line is only a guess at where the target stands.
      const t = project(eyeB.x, eyeB.y, eyeB.z);
      if (t) {
        ctx.setLineDash([2, 8]);
        ctx.strokeStyle = hexRgba(tone, 0.35);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(t.x, t.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = tone;
      ctx.lineWidth = 2.4;
      ctx.shadowColor = tone;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(b.x - 7, b.y - 7);
      ctx.lineTo(b.x + 7, b.y + 7);
      ctx.moveTo(b.x + 7, b.y - 7);
      ctx.lineTo(b.x - 7, b.y + 7);
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else if (hidden) {
      ctx.font = `800 15px ${FONT.display}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = tone;
      ctx.fillText('?', b.x, b.y - 12);
    }
    ctx.restore();
    // A card with a range shows the ring it reaches from where it was cast.
    if (item.rangeUnits && !offReach) this.drawGroundRing(ctx, from.x, from.y - 0.84 + 0.06, from.z, item.rangeUnits, project, hexRgba(color, 0.28));
  }

  drawGroundRing(ctx, x, y, z, radius, project, stroke) {
    const points = [];
    for (let i = 0; i < 40; i++) {
      const angle = (i / 40) * TAU;
      const point = project(x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius);
      if (point) points.push(point);
    }
    if (points.length < 3) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 6]);
    ctx.stroke();
    ctx.restore();
  }

  /** The thing a card sends forward, drawn by what the card does. */
  drawProjectile(ctx, head, tail, item, color, pulse) {
    const kinds = item.kinds || [];
    const has = (kind) => kinds.includes(kind);
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    const r = 6.5 * pulse;
    if (has('damage') || has('paradox-strike') || has('speed-damage')) {
      // A bolt: long in the direction of travel.
      const angle = Math.atan2(head.y - tail.y, head.x - tail.x);
      ctx.translate(head.x, head.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(r * 1.9, 0);
      ctx.lineTo(0, -r * 0.7);
      ctx.lineTo(-r * 1.1, 0);
      ctx.lineTo(0, r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (has('push')) {
      // A wedge that shoves.
      const angle = Math.atan2(head.y - tail.y, head.x - tail.x);
      ctx.translate(head.x, head.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(-r * 0.8, -r);
      ctx.lineTo(-r * 0.2, 0);
      ctx.lineTo(-r * 0.8, r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (has('heal') || has('generate') || has('transmute') || has('regen-cut')) {
      // A soft orb that sheds light.
      const g = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, r * 1.5);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, color);
      g.addColorStop(1, hexRgba(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(head.x, head.y, r * 1.5, 0, TAU);
      ctx.fill();
    } else if (has('mark') || has('add-marker') || has('vulnerability-scan') || has('analyze')) {
      // A reticle that closes on its target.
      ctx.beginPath();
      ctx.rect(head.x - r, head.y - r, r * 2, r * 2);
      ctx.stroke();
      ctx.fillRect(head.x - 1.5, head.y - 1.5, 3, 3);
    } else if (has('drain-energy') || has('drain-mass') || has('harvest-chroma')) {
      // A stream that runs back to the caster is drawn as trailing beads.
      ctx.beginPath();
      ctx.arc(head.x, head.y, r * 0.7, 0, TAU);
      ctx.fill();
      ctx.stroke();
    } else if (has('destroy-terrain') || has('sinkhole') || has('build-structure') || has('build-bridge')) {
      // A heavy stone.
      ctx.beginPath();
      ctx.moveTo(head.x, head.y - r);
      ctx.lineTo(head.x + r * 0.9, head.y - r * 0.2);
      ctx.lineTo(head.x + r * 0.5, head.y + r);
      ctx.lineTo(head.x - r * 0.6, head.y + r * 0.8);
      ctx.lineTo(head.x - r * 0.9, head.y - r * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (has('teleport') || has('teleport-random')) {
      // Nothing travels: the caster folds up where they stand.
      ctx.strokeRect(head.x - r, head.y - r, r * 2, r * 2);
      ctx.strokeRect(head.x - r * 0.5, head.y - r * 0.5, r, r);
    } else {
      ctx.beginPath();
      ctx.arc(head.x, head.y, r * 0.9, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawInFlight(ctx, frame, points, project, alpha) {
    const inFlight = this.flights(frame);
    if (inFlight.length === 0) return;
    const displayTick = frame.tick + alpha;
    // A projectile's path is fixed when it is cast: it leaves where its caster
    // stood on the casting step and flies to where its target will stand on
    // the application step. It does not chase the fighters' live positions.
    const anchorsOf = (item) => {
      const from = item.origin ? this.boardPoint(item.origin) : points[item.owner];
      const to = item.destination ? this.boardPoint(item.destination) : points[item.target] ?? from;
      return { from, to };
    };
    const targeted = (item) => item.target !== undefined && item.target !== item.owner && points[item.owner] && points[item.target];
    // Every line first, so the things travelling along them sit on top.
    for (const item of inFlight) {
      if (!targeted(item)) continue;
      const { from, to } = anchorsOf(item);
      if (!from || !to) continue;
      if (item.teleporting) continue;
      this.drawSightLine(ctx, from, to, project, item, this.time);
    }
    for (const item of inFlight) {
      const { from, to } = anchorsOf(item);
      if (!from || !to) continue;
      const color = HEX[item.color] || '#ffffff';
      // A shot that cannot reach its target or cannot see it still flies, and
      // stops at the range boundary or the object it would have intersected.
      const limit = this.flightLimit(from, to, item);
      const end = limit ? limit.point : to;
      const dist = Math.hypot(end.x - from.x, end.z - from.z);
      const lift = 0.6 + Math.min(6, dist * 0.08);
      const span = Math.max(1, item.dueTick - item.fromTick);
      const progress = item.dueTick <= item.fromTick ? 1 : clamp((displayTick - item.fromTick) / span, 0, 1);
      const projectAt = (t) => {
        const at = this.arcPoint(from, end, t, lift);
        return project(at.x, at.y, at.z);
      };
      const samples = 14;
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = hexRgba(color, 0.24);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= samples; i++) {
        const p = projectAt(i / samples);
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
      const trailStart = Math.max(0, progress - 0.3);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = hexRgba(color, 0.85);
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      started = false;
      for (let i = 0; i <= 7; i++) {
        const p = projectAt(trailStart + ((progress - trailStart) * i) / 7);
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
      const head = projectAt(progress);
      if (!head) continue;
      const pulse = 0.8 + 0.2 * Math.sin(displayTick * 2.2 + item.seq);
      this.drawProjectile(ctx, head, projectAt(Math.max(0, progress - 0.08)) ?? head, item, color, pulse);
    }
  }

  /** The line of the card the player is looking at, when it is not already in flight. */
  drawInspected(ctx, points, project) {
    const seq = this.scene.inspected;
    if (seq === null || seq === undefined || !this.scene.placed) return;
    const info = this.scene.placed.get(seq);
    if (!info || info.target === info.owner || !points[info.owner] || !points[info.target]) return;
    if ((this.scene.frame.inFlight ?? []).some((item) => item.seq === seq)) return;
    this.drawSightLine(ctx, points[info.owner], points[info.target], project, info, this.time);
  }

  /** Marks left on the board by what has already happened. */
  drawMarks(ctx, project, dt) {
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const mark = this.marks[i];
      mark.age += dt;
      if (mark.age >= mark.life) {
        this.marks.splice(i, 1);
        continue;
      }
      const k = 1 - mark.age / mark.life;
      const color = HEX[mark.color] || '#ffffff';
      if (mark.kind === 'streak') {
        // A push: lines of motion behind the target, and a ghost of where it stood.
        for (let n = 0; n < 4; n++) {
          const back = this.arcPoint(mark.to, mark.from, (n + 1) * 0.12, 0);
          const p = project(back.x, back.y + 0.9, back.z);
          const q = project(mark.to.x, mark.to.y + 0.9, mark.to.z);
          if (!p || !q) continue;
          ctx.save();
          ctx.globalAlpha = k * (0.7 - n * 0.14);
          ctx.strokeStyle = color;
          ctx.lineWidth = 3 - n * 0.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
          ctx.restore();
        }
      } else if (mark.kind === 'ghost') {
        const p = project(mark.to.x, mark.to.y + 0.9, mark.to.z);
        if (p) drawCrystal(ctx, p.x, p.y, (mark.radius ?? 8) * (1 - mark.age / mark.life), color, null, { glow: false, edge: hexRgba(color, 0.6 * k) });
      } else if (mark.kind === 'portal') {
        for (const at of [mark.from, mark.to]) {
          const p = project(at.x, at.y + 0.9, at.z);
          if (!p) continue;
          const size = 10 + mark.age * 46;
          for (const [offset, tint] of [[-2.2, T.magenta], [2.2, T.cyan]]) {
            ctx.save();
            ctx.globalAlpha = k;
            ctx.strokeStyle = tint;
            ctx.lineWidth = 1.8;
            ctx.strokeRect(p.x - size + offset, p.y - size + offset, size * 2, size * 2);
            ctx.restore();
          }
        }
      } else if (mark.kind === 'reticle') {
        const p = project(mark.to.x, mark.to.y + 0.9, mark.to.z);
        if (p) {
          const size = 22 - 10 * Math.min(1, mark.age / 0.2);
          ctx.save();
          ctx.globalAlpha = Math.min(1, k * 2);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            ctx.beginPath();
            ctx.moveTo(p.x + sx * size, p.y + sy * size - sy * 7);
            ctx.lineTo(p.x + sx * size, p.y + sy * size);
            ctx.lineTo(p.x + sx * size - sx * 7, p.y + sy * size);
            ctx.stroke();
          }
          ctx.restore();
        }
      } else if (mark.kind === 'stream') {
        // A drain: what was taken runs back to the caster.
        for (let n = 0; n < 7; n++) {
          const t = ((mark.age / mark.life) * 1.4 + n / 7) % 1;
          const at = this.arcPoint(mark.from, mark.to, t, 0.5);
          const p = project(at.x, at.y + 1.0, at.z);
          if (!p) continue;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = k;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.4, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      } else if (mark.kind === 'build') {
        for (let n = 0; n < 8; n++) {
          const angle = (n / 8) * TAU + mark.age * 2;
          const radius = 0.7 * (1 - mark.age / mark.life);
          const p = project(mark.to.x + Math.cos(angle) * radius, mark.to.y + 0.2 + mark.age * 1.6, mark.to.z + Math.sin(angle) * radius);
          if (!p) continue;
          ctx.save();
          ctx.globalAlpha = k;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - 4);
          ctx.lineTo(p.x + 3, p.y);
          ctx.lineTo(p.x, p.y + 4);
          ctx.lineTo(p.x - 3, p.y);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      } else if (mark.kind === 'ground') {
        const radius = (mark.radius ?? 2) * Math.min(1, mark.age / 0.25);
        ctx.save();
        ctx.globalAlpha = k;
        this.drawGroundRing(ctx, mark.to.x, mark.to.y + 0.06, mark.to.z, radius, project, color);
        ctx.restore();
      }
    }
  }

  render(fxState = {}) {
    this.resize();
    if (!this.width || !this.height) return;
    this.time = fxState.time ?? this.time;
    const matrix = this.computeViewProj();
    this.viewProj = matrix;
    if (this.meshDirty) this.buildMesh();
    // Draw the arena here only when the world scene did not take it.
    if (!this.meshExternal && this.stage.available) {
      if (this.stage.begin(matrix, this.eye, FOG)) {
        this.stage.draw(this.vertexCount);
        this.stage.end(fxState);
      }
    }
    const ctx = this.overlay.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!this.meshExternal && !this.stage.available) this.drawFallbackTerrain(ctx, matrix);
    const scene = this.scene;
    if (!scene || !scene.frame) return;
    const { colors, names, frame, nextFrame, alpha, playerSide, range } = scene;
    const sx = (fxState.shiftX ?? 0);
    const sy = (fxState.shiftY ?? 0);
    ctx.save();
    ctx.translate(sx, sy);
    const entities = [];
    const project = (x, y, z) => this.projectPoint(matrix, x, y, z);
    const fighterPoints = [];
    const ghosts = this.ghosts || (this.ghosts = []);
    (frame.fighters || []).forEach((fighter, index) => {
      let x = fighter.x;
      let y = fighter.y;
      let z = fighter.z;
      if (nextFrame && alpha > 0 && nextFrame.fighters && nextFrame.fighters[index]) {
        const next = nextFrame.fighters[index];
        x += (next.x - x) * alpha;
        y += (next.y - y) * alpha;
        z += (next.z - z) * alpha;
      }
      const wx = x / UNIT;
      const wy = y / UNIT + 0.05;
      const wz = z / UNIT;
      fighterPoints[index] = { x: wx, y: wy + 0.9, z: wz };
      const base = project(wx, wy, wz);
      const top = project(wx, wy + 1.6, wz);
      const side = project(wx + 0.55, wy, wz);
      if (!base || !top || !side) return;
      const radius = clamp(Math.hypot(side.x - base.x, side.y - base.y) * 1.3, 6, 30);
      const share = clamp(fighter.health / Math.max(1, fighter.maxHealth || 300), 0, 1);
      const ghost = ghosts[index] === undefined ? share : ghosts[index] + (share - ghosts[index]) * 0.08;
      ghosts[index] = share > ghost ? share : ghost;
      entities.push({
        kind: 'fighter',
        depth: top.w,
        base,
        top,
        radius,
        color: HEX[colors[index]] || '#ffffff',
        secondary: scene.secondary && scene.secondary[index],
        name: names ? names[index] : '',
        fighter,
        ghost,
        isPlayer: index === playerSide,
      });
    });
    this.fighterPoints = fighterPoints;
    this.drawRange(ctx, range, fighterPoints, project, this.time);
    this.drawInFlight(ctx, frame, fighterPoints, project, alpha);
    this.drawInspected(ctx, fighterPoints, project);
    for (const spire of frame.spires || []) {
      const wx = spire.x / UNIT;
      const wz = spire.z / UNIT;
      const wy = this.terrainHeightAt(wx, wz);
      const base = project(wx, wy, wz);
      const top = project(wx, wy + 1.8, wz);
      const side = project(wx + 0.5, wy + 1.8, wz);
      if (!base || !top || !side) continue;
      entities.push({ kind: 'spire', depth: top.w, base, top, radius: clamp(Math.hypot(side.x - top.x, side.y - top.y) * 1.6, 5, 24), color: HEX[colors[spire.owner]] || '#ffffff' });
    }
    for (const turret of frame.turrets || []) {
      const wx = turret.x / UNIT;
      const wz = turret.z / UNIT;
      const base = project(wx, this.terrainHeightAt(wx, wz), wz);
      if (!base) continue;
      entities.push({ kind: 'turret', depth: base.w, base, radius: 5, color: HEX[colors[turret.owner]] || '#ffffff' });
    }
    // Area fields drawn as ground rings under everything else.
    for (const field of frame.fields || []) {
      const fx = field.x / UNIT;
      const fz = field.z / UNIT;
      const fr = Math.max(0.5, field.radius / UNIT);
      const ownerColor = HEX[colors[field.owner]] || '#ffffff';
      const points = [];
      for (let i = 0; i < 24; i++) {
        const angle = (TAU * i) / 24;
        const px = fx + Math.cos(angle) * fr;
        const pz = fz + Math.sin(angle) * fr;
        const point = project(px, this.terrainHeightAt(px, pz) + 0.06, pz);
        if (point) points.push(point);
      }
      if (points.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.closePath();
      ctx.fillStyle = hexRgba(ownerColor, field.tag === 'blueprint-fragment' ? 0.08 : 0.13);
      ctx.fill();
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = this.time * 18;
      ctx.strokeStyle = hexRgba(ownerColor, 0.6);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
    for (const construct of frame.constructs || []) {
      const wx = construct.x / UNIT;
      const wz = construct.z / UNIT;
      const wy = this.terrainHeightAt(wx, wz);
      const base = project(wx, wy, wz);
      const top = project(wx, wy + 0.8, wz);
      if (!base || !top) continue;
      entities.push({ kind: 'construct', depth: base.w, base, top, radius: clamp(4 + (construct.radius / UNIT) * 4, 5, 24), color: HEX[colors[construct.owner]] || '#ffffff', construct });
    }
    entities.sort((a, b) => b.depth - a.depth);
    for (const entity of entities) this.drawEntity(ctx, entity, this.time);
    this.drawMarks(ctx, project, fxState.dt ?? 0.016);
    ctx.restore();
  }
}

// ------------------------------------------------------------- dressing ---

/**
 * What lies beyond each environment's edges: the rest of the piece it broke
 * from. Coordinates are board units, with the arena spanning 0..100 and its
 * floor top at layer 10. The camera looks from the high x, high z corner, so
 * the far edges (x < 0, z < 0) and the space below the arena are what shows.
 */
const DRESS_BUILDERS = {
  /** The capital and the plinth of the column, lying beyond its drums, and other fragments nearby. */
  'fallen-column'(m) {
    // The capital, snapped off at the far end of the column.
    m.box({ x: 50, y: -3, z: -13, hx: 14, hy: 4, hz: 5, col: STONE.marble, top: STONE.pale });
    m.shaft({ x: 50, y: 1, z: -8, r: 8.5, length: 5, axis: 'z', col: STONE.marble, brokenTop: 0.3, segments: 16, flutes: 12 });
    m.rubble({ x: 50, y: -4, z: -3, inner: 2, outer: 16, count: 14, seed: 3, min: 0.4, max: 1.3 });
    // The plinth the column stood on, toppled to the far side.
    m.box({ x: -16, y: -6, z: 46, hx: 10, hy: 5, hz: 18, col: STONE.dark, top: STONE.marble, yaw: 0.12 });
    m.box({ x: -16, y: 4, z: 46, hx: 8.5, hy: 1.2, hz: 16, col: STONE.marble, yaw: 0.12 });
    // Fragments of the floor it fell through. They lie low, under the arena's
  // floor level, so they stay below its far edge and leave the sky to the Tower.
    m.slab({ x: -34, y: -9, z: -18, hx: 26, hz: 20, thickness: 2, col: STONE.dark, top: STONE.rubble, seams: 6, yaw: 0.4, pitch: 0.18, chip: 0.5 });
    m.slab({ x: 86, y: -12, z: -34, hx: 30, hz: 16, thickness: 2, col: STONE.dark, top: STONE.rubble, seams: 7, roll: -0.12, chip: 0.3 });
    m.column({ x: 108, y: -10, z: -18, r: 2.2, height: 14, col: STONE.marble, broken: 0.55 });
    m.rubble({ x: 20, y: -2, z: -14, inner: 0, outer: 26, count: 10, seed: 5, min: 0.3, max: 1.1 });
  },
  /** Shoulders, chest and pedestal under the neck, far enough below to be in the fog. */
  'bust-pedestal'(m) {
    for (const side of [-1, 1]) {
      m.ellipsoid({ x: 50 + side * 50, y: -30, z: 50, rx: 54, ry: 20, rz: 60, col: STONE.pale });
    }
    m.lathe({ x: 50, z: 50, col: STONE.pale, segments: 22 }, [
      [64, -74],
      [70, -56],
      [66, -40],
      [58, -30],
      [46, -22],
      [36, -18],
    ]);
    m.box({ x: 50, y: -86, z: 50, hx: 66, hy: 6, hz: 66, col: STONE.dark, top: STONE.marble });
    m.box({ x: 50, y: -74, z: 50, hx: 62, hy: 2, hz: 62, col: STONE.marble });
    // A fold of the toga has broken away and lies nearby.
    m.slab({ x: -28, y: -7, z: -16, hx: 22, hz: 14, thickness: 2.4, col: STONE.dark, top: STONE.pale, pitch: 0.2, yaw: 0.5, chip: 0.6 });
  },
  /** The capital under the slab, and the shaft going down out of sight. */
  'pillar-top'(m) {
    m.lathe({ x: 50, z: 50, col: STONE.marble, segments: 24 }, [
      [70, -4],
      [70, -7],
      [64, -11],
      [50, -17],
      [44, -21],
    ]);
    // The four scrolls of the capital, rolling under the slab's edges.
    for (const z of [-6, 106]) m.shaft({ x: -4, y: -19, z, r: 7, length: 108, axis: 'x', col: STONE.pale, segments: 10, flutes: 0, drums: 1 });
    m.shaft({ x: 50, y: -104, z: 50, r: 40, length: 84, axis: 'y', col: STONE.marble, segments: 22, flutes: 14, drums: 4 });
    // Fragments of other pillars' tops drifting nearby.
    m.slab({ x: -30, y: -8, z: -20, hx: 24, hz: 22, thickness: 3, col: STONE.dark, top: STONE.marble, seams: 8, yaw: 0.3, pitch: 0.1 });
    m.lathe({ x: -30, z: -20, col: STONE.marble, segments: 14 }, [
      [12, -1],
      [15, -4],
      [11, -8],
    ]);
    m.column({ x: 124, y: -14, z: -10, r: 2.6, height: 16, col: STONE.marble, capital: 'ionic' });
  },
  /** The slabs this one fell with, tilted and drifting, some still carrying their columns. */
  'floor-slab'(m) {
    m.slab({ x: -36, y: -12, z: 18, hx: 30, hz: 26, thickness: 3, col: STONE.dark, top: STONE.rubble, seams: 6, yaw: 0.3, pitch: 0.12, chip: 0.4 });
    m.slab({ x: 142, y: -8, z: -22, hx: 34, hz: 30, thickness: 3, col: STONE.dark, top: STONE.rubble, seams: 7, roll: -0.1, chip: 0.3 });
    m.slab({ x: 18, y: -18, z: -46, hx: 40, hz: 28, thickness: 3, col: STONE.dark, top: STONE.rubble, seams: 8, pitch: -0.18, chip: 0.5 });
    m.slab({ x: 92, y: -5, z: -42, hx: 22, hz: 18, thickness: 2.4, col: STONE.dark, top: STONE.rubble, seams: 5, yaw: 0.8 });
    m.slab({ x: -26, y: -4, z: 86, hx: 24, hz: 22, thickness: 2.4, col: STONE.dark, top: STONE.rubble, seams: 5, yaw: 0.5 });
    m.column({ x: -40, y: -9, z: 14, r: 2.4, height: 15, col: STONE.marble, capital: 'ionic', broken: 0.3 });
    m.column({ x: 150, y: -5, z: -30, r: 2.6, height: 18, col: STONE.marble });
    m.column({ x: 8, y: -15, z: -50, r: 2.2, height: 12, col: STONE.marble, broken: 0.6 });
    m.rubble({ x: 50, y: -3, z: -10, inner: 0, outer: 30, count: 12, seed: 9, min: 0.3, max: 1.2 });
  },
};
