/**
 * The crumbling Tower of the match. It is built from the same masonry as the
 * battle arenas, baked into vertex-coloured triangles and drawn with WebGL
 * through the shared glitch shader; the overlay draws the fighters standing on
 * its tiers as crystals with a bar of life pips.
 */
import { GLStage, STRIDE } from './stage.js';
import { Mason, buildPlaza, buildTower } from './masonry.js';
import { sunDirection } from './world.js';
import { mat4LookAt, mat4Multiply, mat4Perspective } from './mat.js';
import { FONT, HEX, clamp, hexRgba } from '../ui/theme.js';
import { drawCrystal, glyph } from '../ui/icons.js';

const TAU = Math.PI * 2;
const FOG = { color: [0.1, 0.04, 0.18], nearFarAmount: [16, 34, 0.5] };

export class TowerView {
  constructor(glCanvas, overlayCanvas, shell) {
    this.glCanvas = glCanvas;
    this.overlay = overlayCanvas;
    this.shell = shell;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.maxLevel = -1;
    this.state = null;
    this.meshDirty = true;
    this.vertexCount = 0;
    this.vertexData = null;
    this.triangles = [];
    this.currentYaw = -0.55;
    this.tierHeight = 1.02;
    this.baseRadius = 2.42;
    this.radiusStep = 0.17;
    this.leanStep = 0.15;
    this.leanCurve = 0.006;
    this.viewProj = null;
    this.eye = [0, 0, 0];
    this.time = 0;
    this.stage = new GLStage(glCanvas);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(shell);
    }
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.setMaxLevel(6);
  }

  resize() {
    if (!this.shell) return;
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

  setState(state) {
    this.state = state;
    this.setMaxLevel(Number.isFinite(Number(state?.maxTowerLevel)) ? Number(state.maxTowerLevel) : 6);
  }

  setMaxLevel(level) {
    const next = Math.max(0, Math.min(12, Math.floor(Number(level) || 0)));
    if (next === this.maxLevel && this.triangles.length > 0) return;
    this.maxLevel = next;
    this.buildTower();
  }

  floorY(level) {
    return 0.16 + level * this.tierHeight;
  }

  radiusAt(level) {
    return Math.max(1.0, this.baseRadius - level * this.radiusStep);
  }

  leanAt(level) {
    return level * this.leanStep + level * level * this.leanCurve;
  }

  leanZAt(level) {
    return level * 0.025;
  }

  buildTower() {
    // The Tower is built from the same masonry as the arenas: fluted drums,
    // columns with capitals, and slab floors with neon inlays. Without WebGL
    // every triangle is projected by hand each frame, so it is built coarser.
    const m = new Mason(65536);
    m.light = sunDirection();
    buildPlaza(m, { x: 0.2, z: 0, radius: 3.15, coarse: !this.stage.available });
    this.tiers = buildTower(m, {
      levels: this.maxLevel + 1,
      tierHeight: this.tierHeight,
      base: this.floorY(0),
      radius: (level) => this.radiusAt(level),
      lean: (level) => [this.leanAt(level), this.leanZAt(level)],
      coarse: !this.stage.available,
    });
    this.vertexData = m.trim();
    this.vertexCount = this.vertexData.length / STRIDE;
    this.triangles = m.triangles;
    this.stage.upload(this.vertexData);
    this.meshDirty = false;
  }

  computeCamera(time) {
    const aspect = this.width / this.height || 1.8;
    const yaw = -0.55 + Math.sin((time || 0) * 0.22) * 0.16;
    this.currentYaw = yaw;
    const pitch = 0.2;
    const target = [0.55, 3.45, 0];
    const dist = aspect < 1.15 ? 21.5 : 18.6;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    this.eye = [target[0] + dist * cp * Math.sin(yaw), target[1] + dist * sp, target[2] + dist * cp * Math.cos(yaw)];
    const view = mat4LookAt(this.eye, target, [0, 1, 0]);
    const projection = mat4Perspective((39 * Math.PI) / 180, aspect, 0.5, 80);
    return mat4Multiply(projection, view);
  }

  projectPoint(matrix, x, y, z) {
    const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
    if (cw <= 0.001) return null;
    return { x: (cx / cw * 0.5 + 0.5) * this.width, y: (1 - (cy / cw * 0.5 + 0.5)) * this.height, w: cw };
  }

  /** Where each player's crystal was last drawn, in viewport coordinates. */
  markers() {
    return this.markerPoints || new Map();
  }

  drawFallback(ctx, matrix) {
    const list = [];
    for (const tri of this.triangles) {
      const a = this.projectPoint(matrix, tri.a[0], tri.a[1], tri.a[2]);
      const p = this.projectPoint(matrix, tri.b[0], tri.b[1], tri.b[2]);
      const q = this.projectPoint(matrix, tri.c[0], tri.c[1], tri.c[2]);
      if (!a || !p || !q) continue;
      list.push({ depth: (a.w + p.w + q.w) / 3, a, p, q, col: tri.col });
    }
    list.sort((x, y) => y.depth - x.depth);
    for (const tri of list) {
      ctx.fillStyle = `rgb(${Math.round(clamp(tri.col[0], 0, 1) * 255)}, ${Math.round(clamp(tri.col[1], 0, 1) * 255)}, ${Math.round(clamp(tri.col[2], 0, 1) * 255)})`;
      ctx.beginPath();
      ctx.moveTo(tri.a.x, tri.a.y);
      ctx.lineTo(tri.p.x, tri.p.y);
      ctx.lineTo(tri.q.x, tri.q.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawPlayer(ctx, info, time) {
    const { base, top, radius, color, secondary, player, maxLives } = info;
    const dead = player.eliminated === true;
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, radius, radius * 0.46, 0, 0, TAU);
    ctx.fillStyle = dead ? 'rgba(20,10,34,0.74)' : hexRgba(color, 0.26);
    ctx.fill();
    ctx.strokeStyle = player.isYou ? '#ffffff' : dead ? 'rgba(190,170,220,0.55)' : color;
    ctx.lineWidth = player.isYou ? 2 : 1.6;
    ctx.stroke();
    if (player.isYou && !dead) {
      ctx.save();
      ctx.setLineDash([5, 7]);
      ctx.lineDashOffset = -time * 26;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, radius * 1.5, radius * 0.7, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (dead) {
      ctx.strokeStyle = 'rgba(210,190,235,0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(top.x - radius * 0.55, top.y - radius * 0.55);
      ctx.lineTo(top.x + radius * 0.55, top.y + radius * 0.55);
      ctx.moveTo(top.x + radius * 0.55, top.y - radius * 0.55);
      ctx.lineTo(top.x - radius * 0.55, top.y + radius * 0.55);
      ctx.stroke();
    } else {
      const pillar = ctx.createLinearGradient(base.x, base.y, top.x, top.y);
      pillar.addColorStop(0, hexRgba(color, 0.05));
      pillar.addColorStop(1, hexRgba(color, 0.6));
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = pillar;
      ctx.lineWidth = Math.max(2, radius * 0.36);
      ctx.lineCap = 'round';
      ctx.stroke();
      drawCrystal(ctx, top.x, top.y, radius * 0.92, color, secondary);
    }
    // Name and Tower level.
    ctx.font = `700 11.5px ${FONT.ui}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(6,3,14,0.85)';
    const nameY = top.y - radius - 27;
    const label = `${player.name}  L${player.towerLevel}`;
    ctx.strokeText(label, top.x, nameY);
    ctx.fillStyle = dead ? '#b3a3d6' : '#ffffff';
    ctx.fillText(label, top.x, nameY);
    if (player.isAuctioneer) glyph(ctx, 'star', top.x + radius * 1.25, top.y - radius * 1.25, 4.5, '#ffd23f');
    // Life pips: one per life, lost ones left as outlines.
    const lives = Math.max(0, Number(player.lives) || 0);
    const total = Math.max(1, maxLives);
    const pipW = Math.max(3, Math.min(6, (radius * 3.8) / total));
    const gap = 1.4;
    const rowW = total * pipW + (total - 1) * gap;
    let x = top.x - rowW / 2;
    const y = top.y - radius - 19;
    for (let i = 0; i < total; i++) {
      ctx.beginPath();
      ctx.rect(x, y, pipW, 4.5);
      if (i < lives) {
        ctx.fillStyle = dead ? '#5f6374' : i >= total - 2 && lives <= 2 ? '#ff3d63' : color;
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(243,234,255,0.28)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      x += pipW + gap;
    }
  }

  drawOverlayState(ctx, matrix, time) {
    const state = this.state;
    const points = new Map();
    if (!state || !Array.isArray(state.players)) {
      this.markerPoints = points;
      return;
    }
    const maxLives = Math.max(1, Number(state.maxLives) || 12);
    const maxLevel = Math.max(0, Number(state.maxTowerLevel) || this.maxLevel);
    const cameraAngle = Math.PI / 2 - this.currentYaw;
    const byLevel = new Map();
    for (const player of state.players) {
      const level = Math.max(0, Math.min(maxLevel, Number(player.towerLevel) || 0));
      const list = byLevel.get(level) ?? [];
      list.push(player);
      byLevel.set(level, list);
    }
    const markers = [];
    for (const [level, list] of byLevel) {
      const ordered = [...list].sort((a, b) => Number(a.id) - Number(b.id));
      const span = ordered.length <= 1 ? 0 : ordered.length === 2 ? 0.72 : 0.6;
      ordered.forEach((player, index) => {
        const angle = cameraAngle + (index - (ordered.length - 1) / 2) * span;
        const radius = this.radiusAt(level) * (level === 0 ? 1.16 : 1.04) + 0.24;
        const x = this.leanAt(level) + Math.cos(angle) * radius;
        const z = this.leanZAt(level) + Math.sin(angle) * radius;
        const y = this.floorY(level) + 0.03;
        const base = this.projectPoint(matrix, x, y, z);
        const top = this.projectPoint(matrix, x, y + 0.66, z);
        const side = this.projectPoint(matrix, x + 0.26, y, z);
        if (!base || !top || !side) return;
        const drawRadius = clamp(Math.hypot(side.x - base.x, side.y - base.y) * 1.3, 5, 15);
        markers.push({ depth: base.w, base, top, radius: drawRadius, color: HEX[player.primary] || '#ffffff', secondary: player.secondary ? HEX[player.secondary] : null, player, maxLives });
        points.set(player.id, { x: top.x, y: top.y - drawRadius - 8 });
      });
    }
    markers.sort((a, b) => b.depth - a.depth);
    for (const marker of markers) this.drawPlayer(ctx, marker, time);
    this.markerPoints = points;
  }

  render(fxState = {}) {
    this.resize();
    if (!this.width || !this.height) return;
    this.time = fxState.time ?? this.time;
    const matrix = this.computeCamera(this.time);
    this.viewProj = matrix;
    if (this.stage.available) {
      if (this.meshDirty) this.stage.upload(this.vertexData);
      if (this.stage.begin(matrix, this.eye, FOG)) {
        this.stage.draw(this.vertexCount);
        this.stage.end({ ...fxState, vignette: 0.3, scan: 0.1 });
      }
    }
    const ctx = this.overlay.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!this.stage.available) this.drawFallback(ctx, matrix);
    this.drawOverlayState(ctx, matrix, this.time);
  }
}
