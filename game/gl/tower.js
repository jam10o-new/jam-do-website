/**
 * The Tower of the match: the same Tower the fighter select and the battles
 * show, seen close enough to stand on. It is not drawn here. The world view
 * draws the real Tower, the plaza and the clouds through the camera this view
 * chooses (`cameraWorld`); this view draws only the overlay, the players
 * standing on its tiers as crystals with a bar of life pips, and reports
 * where each stands so the auction lots can orbit them.
 */
import { WORLD, camera, towerLean, towerRadius } from './world.js';
import { FONT, HEX, clamp, hexRgba } from '../ui/theme.js';
import { drawCrystal, glyph } from '../ui/icons.js';

const TAU = Math.PI * 2;

export class TowerView {
  constructor(world, overlayCanvas, shell) {
    this.world = world;
    this.overlay = overlayCanvas;
    this.shell = shell;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.maxLevel = -1;
    this.state = null;
    this.currentYaw = -0.55;
    this.viewProj = null;
    this.eye = [0, 0, 0];
    /** The camera the world is last seen through in the match, for the sky and clouds to share. */
    this.worldCamera = null;
    this.time = 0;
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
  }

  setState(state) {
    this.state = state;
    this.setMaxLevel(Number.isFinite(Number(state?.maxTowerLevel)) ? Number(state.maxTowerLevel) : 6);
  }

  setMaxLevel(level) {
    this.maxLevel = Math.max(0, Math.min(WORLD.tower.levels - 1, Math.floor(Number(level) || 0)));
  }

  /** The height of the floor a player at this Tower level stands on. */
  floorY(level) {
    return WORLD.tower.base + level * WORLD.tower.tierHeight;
  }

  /** The radius of the Tower's rim at that floor. */
  radiusAt(level) {
    return towerRadius(level) * 1.065;
  }

  /**
   * The camera the match is seen through: the real Tower from a little above
   * its foot, far enough back that the tiers players can reach fill the view
   * and the rest of it rises out of the top. The world view draws the Tower
   * through it, and the sky and clouds are placed by the same camera.
   */
  cameraWorld(time = this.time) {
    const aspect = this.width / this.height || 1.8;
    const yaw = -0.55 + Math.sin((time || 0) * 0.22) * 0.16;
    this.currentYaw = yaw;
    const pitch = 0.2;
    // Aim a tier and a half up: the floor everyone starts on stays in view
    // below the players, and the Tower carries on up out of the top.
    const aim = 1.6;
    const crown = towerLean(aim);
    const target = [crown[0], this.floorY(aim), crown[1]];
    const dist = aspect < 1.15 ? 3100 : 2650;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    this.eye = [target[0] + dist * cp * Math.sin(yaw), target[1] + dist * sp, target[2] + dist * cp * Math.cos(yaw)];
    return camera(this.eye, target, (39 * Math.PI) / 180, [2600, 16000, 0.9]);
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
        const radius = this.radiusAt(level) * (level === 0 ? 1.1 : 1.0) + 9;
        const centre = towerLean(level);
        const x = centre[0] + Math.cos(angle) * radius;
        const z = centre[1] + Math.sin(angle) * radius;
        const y = this.floorY(level) + 1;
        const base = this.projectPoint(matrix, x, y, z);
        const top = this.projectPoint(matrix, x, y + 24, z);
        const side = this.projectPoint(matrix, x + 9.5, y, z);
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

  /**
   * Draw the players over the Tower. The Tower itself is the world's, drawn
   * by the backdrop through `worldCamera`, which this sets; the overlay only
   * needs the same projection to know where each tier is on screen.
   */
  render(fxState = {}) {
    this.resize();
    if (!this.width || !this.height || !this.world) return;
    this.time = fxState.time ?? this.time;
    this.worldCamera = this.cameraWorld(this.time);
    this.world.look(this.worldCamera);
    const matrix = this.world.viewProj;
    this.viewProj = matrix;
    const ctx = this.overlay.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.drawOverlayState(ctx, matrix, this.time);
  }
}
