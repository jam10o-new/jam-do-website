/**
 * The clouds that ring the Tower.
 *
 * They are real places in the battle's world: each one circles the Tower's
 * axis at its own height and distance, and the camera looks at them from
 * wherever it stands, so a cloud passes in front of the Tower or behind it
 * as it goes round. A cloud is drawn the way cumulus looks: a flat, shaded
 * base with lit heads piled on top, built once as a sprite and then turned
 * with the sun so its bright side always faces the sun.
 *
 * Part of every cloud has come apart into voxels: the same shape rebuilt as
 * blocks, on one side of a boundary that drifts across the cloud. From time
 * to time the voxel part glitches: its rows slide out of line and split into
 * red and cyan. The soft part of the cloud is never touched, so the clouds
 * read as real clouds that are breaking down in places.
 */
import { WORLD } from '../gl/world.js';
import { hash } from './theme.js';

const TAU = Math.PI * 2;
const SPRITE_W = 360;
const SPRITE_H = 240;
/** The side of one voxel in a cloud sprite, in sprite pixels. */
const VOXEL = 9;

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/** One soft disc of cloud. `stops` are the gradient's colour stops from the centre out. */
function disc(ctx, x, y, r, stops) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** Rebuild a cloud sprite as blocks: each covered cell becomes a cube with a lit top and a shaded side. */
function voxelize(soft) {
  const ctx = soft.getContext('2d');
  let data;
  try {
    data = ctx.getImageData(0, 0, SPRITE_W, SPRITE_H).data;
  } catch (error) {
    return null;
  }
  const vox = makeCanvas(SPRITE_W, SPRITE_H);
  const vc = vox.getContext('2d');
  for (let y = 0; y < SPRITE_H; y += VOXEL) {
    for (let x = 0; x < SPRITE_W; x += VOXEL) {
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      let samples = 0;
      for (let dy = 1; dy < VOXEL; dy += 2) {
        for (let dx = 1; dx < VOXEL; dx += 2) {
          const i = ((y + dy) * SPRITE_W + (x + dx)) * 4;
          alpha += data[i + 3] ?? 0;
          red += data[i] ?? 0;
          green += data[i + 1] ?? 0;
          blue += data[i + 2] ?? 0;
          samples += 1;
        }
      }
      const cover = alpha / samples / 255;
      if (cover < 0.34) continue;
      const shade = (f) => `rgb(${Math.min(255, Math.round((red / samples) * f))}, ${Math.min(255, Math.round((green / samples) * f))}, ${Math.min(255, Math.round((blue / samples) * f))})`;
      vc.globalAlpha = Math.min(1, cover * 1.4);
      // The front of the block, a lit top edge and a shaded right edge: a cube.
      vc.fillStyle = shade(0.92);
      vc.fillRect(x, y + 2, VOXEL - 1, VOXEL - 3);
      vc.fillStyle = shade(1.22);
      vc.fillRect(x, y, VOXEL - 1, 2);
      vc.fillStyle = shade(0.62);
      vc.fillRect(x + VOXEL - 3, y + 2, 2, VOXEL - 3);
    }
  }
  return vox;
}

function tint(source, color) {
  const out = makeCanvas(SPRITE_W, SPRITE_H);
  const ctx = out.getContext('2d');
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SPRITE_W, SPRITE_H);
  return out;
}

/** Build one cloud: soft, voxel, and the two tinted copies of the voxels the glitch needs. */
function buildSprite(seed) {
  const soft = makeCanvas(SPRITE_W, SPRITE_H);
  const ctx = soft.getContext('2d');
  const puffs = [];
  const count = 24 + Math.floor(hash(seed, 1, 1) * 14);
  const base = SPRITE_H * 0.74;
  for (let i = 0; i < count; i++) {
    const u = (i + hash(seed, i, 2) * 0.9) / count;
    const bump = 1 - (2 * u - 1) ** 2;
    const height = SPRITE_H * (0.1 + 0.5 * bump * (0.55 + hash(seed, i, 3) * 0.45));
    puffs.push({
      x: SPRITE_W * (0.1 + 0.8 * u),
      y: base - height * (0.3 + hash(seed, i, 4) * 0.7),
      r: SPRITE_W * (0.055 + 0.05 * (0.4 + 0.6 * bump)) * (0.7 + hash(seed, i, 5) * 0.6),
    });
  }
  // Heads at the top go down first, so the lower heads overlap them: volume.
  puffs.sort((a, b) => a.y - b.y);
  for (const p of puffs) disc(ctx, p.x - p.r * 0.12, p.y + p.r * 0.28, p.r * 1.02, [[0, 'rgba(74,44,112,0.5)'], [0.6, 'rgba(74,44,112,0.26)'], [1, 'rgba(74,44,112,0)']]);
  for (const p of puffs) disc(ctx, p.x, p.y, p.r * 0.92, [[0, 'rgba(216,188,224,0.74)'], [0.55, 'rgba(190,158,208,0.4)'], [1, 'rgba(190,158,208,0)']]);
  for (const p of puffs) disc(ctx, p.x + p.r * 0.3, p.y - p.r * 0.36, p.r * 0.58, [[0, 'rgba(255,243,238,0.86)'], [0.5, 'rgba(255,228,224,0.38)'], [1, 'rgba(255,228,224,0)']]);
  // The flat, shaded base.
  ctx.save();
  ctx.translate(SPRITE_W / 2, base);
  ctx.scale(1, 0.2);
  disc(ctx, 0, 0, SPRITE_W * 0.4, [[0, 'rgba(58,32,92,0.6)'], [0.7, 'rgba(58,32,92,0.3)'], [1, 'rgba(58,32,92,0)']]);
  ctx.restore();
  const voxel = voxelize(soft);
  return {
    soft,
    voxel,
    red: voxel ? tint(voxel, 'rgba(255, 40, 90, 0.78)') : null,
    cyan: voxel ? tint(voxel, 'rgba(40, 230, 255, 0.78)') : null,
  };
}

export class CloudLayer {
  constructor(count = 26) {
    this.clouds = [];
    for (let i = 0; i < count; i++) {
      // Clouds higher than the battle camera can stand are free to circle far
      // out; low ones hug the Tower, so none of them drifts over the arena.
      const high = hash(i, 11, 1) < 0.45;
      this.clouds.push({
        seed: i + 1,
        ring: high ? 26 + hash(i, 12, 1) * 70 : 18 + hash(i, 13, 1) * 9,
        height: high ? 100 + hash(i, 14, 1) * 100 : 6 + hash(i, 15, 1) * 56,
        angle: hash(i, 16, 1) * TAU,
        speed: (0.012 + hash(i, 17, 1) * 0.02) * (hash(i, 18, 1) < 0.5 ? 1 : -1),
        size: 20 + hash(i, 19, 1) * 30,
        voxelSide: hash(i, 20, 1) < 0.5 ? 1 : -1,
        voxelAt: 0.36 + hash(i, 21, 1) * 0.28,
        burstPeriod: 2.6 + hash(i, 22, 1) * 5,
        phase: hash(i, 23, 1) * 10,
        sprite: null,
      });
    }
    this.built = 0;
  }

  /** Where a cloud stands at this moment. */
  position(cloud, time) {
    const t = WORLD.tower;
    const a = cloud.angle + time * cloud.speed;
    return [t.x + Math.cos(a) * cloud.ring, cloud.height + Math.sin(time * 0.1 + cloud.phase) * 1.5, t.z + Math.sin(a) * cloud.ring];
  }

  /** How strongly a cloud is glitching: a short burst now and then, rising and falling. */
  burst(cloud, time) {
    const u = ((time + cloud.phase) % cloud.burstPeriod) / cloud.burstPeriod;
    return u < 0.07 ? Math.sin((u / 0.07) * Math.PI) : 0;
  }

  /**
   * Draw the clouds on one side of the Tower. `layer` is 'far' for those
   * behind it and 'near' for those in front. `project` maps a world point to
   * the screen and `unit` is how many pixels one world unit spans at a depth
   * of one.
   */
  render(ctx, project, eye, time, layer, unit, width, height, sunX) {
    if (!ctx) return;
    const t = WORLD.tower;
    const items = [];
    for (const cloud of this.clouds) {
      const [x, y, z] = this.position(cloud, time);
      const p = project(x, y, z);
      if (!p) continue;
      const towerDistance = Math.hypot(eye[0] - t.x, eye[1] - y, eye[2] - t.z);
      const near = Math.hypot(eye[0] - x, eye[1] - y, eye[2] - z) < towerDistance;
      if ((layer === 'near') !== near) continue;
      const w = (cloud.size * unit) / p.w;
      const h = (w * SPRITE_H) / SPRITE_W;
      if (p.x + w < -60 || p.x - w > width + 60 || p.y + h < -60 || p.y - h > height + 60) continue;
      items.push({ cloud, p, w, h, depth: p.w });
    }
    items.sort((a, b) => b.depth - a.depth);
    for (const item of items) this.draw(ctx, item, time, sunX);
  }

  draw(ctx, { cloud, p, w, h }, time, sunX) {
    // Clouds are built a few at a time so the first frame does not stall.
    if (!cloud.sprite) {
      if (this.built >= 3) return;
      cloud.sprite = buildSprite(cloud.seed);
      this.built += 1;
    }
    const s = cloud.sprite;
    const x = p.x - w / 2;
    const y = p.y - h / 2;
    ctx.save();
    // Turn the cloud so its lit side faces the sun, wherever the sun is on screen.
    const mirrored = sunX !== null && sunX < p.x;
    if (mirrored) {
      ctx.translate(p.x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-p.x, 0);
    }
    const burst = this.burst(cloud, time);
    if (!s.voxel) {
      ctx.drawImage(s.soft, x, y, w, h);
      ctx.restore();
      return;
    }
    // The boundary between the soft cloud and its voxels drifts slowly across it.
    const edge = cloud.voxelAt + Math.sin(time * 0.25 + cloud.phase) * 0.07;
    const split = x + w * edge;
    const [softRect, voxelRect] = cloud.voxelSide > 0 ? [[x, split - x], [split, x + w - split]] : [[split, x + w - split], [x, split - x]];
    ctx.beginPath();
    ctx.rect(softRect[0], y - 1, softRect[1], h + 2);
    ctx.clip();
    ctx.drawImage(s.soft, x, y, w, h);
    ctx.restore();
    ctx.save();
    if (mirrored) {
      ctx.translate(p.x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-p.x, 0);
    }
    ctx.beginPath();
    ctx.rect(voxelRect[0], y - 1, voxelRect[1], h + 2);
    ctx.clip();
    if (burst <= 0.01) {
      ctx.drawImage(s.voxel, x, y, w, h);
    } else {
      // The voxels come apart: rows slide sideways and split into red and cyan.
      const strips = 10;
      const stripH = SPRITE_H / strips;
      for (let i = 0; i < strips; i++) {
        const slide = (hash(cloud.seed, i, Math.floor(time * 26)) - 0.5) * w * 0.14 * burst;
        const sy = y + (i * h) / strips;
        const sourceY = i * stripH;
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.6 * burst;
        ctx.drawImage(s.red, 0, sourceY, SPRITE_W, stripH, x + slide - 5 * burst, sy, w, (h / strips) * 1.01);
        ctx.drawImage(s.cyan, 0, sourceY, SPRITE_W, stripH, x + slide + 5 * burst, sy, w, (h / strips) * 1.01);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.drawImage(s.voxel, 0, sourceY, SPRITE_W, stripH, x + slide, sy, w, (h / strips) * 1.01);
      }
      // A seam of light where the cloud is breaking down.
      ctx.globalAlpha = burst;
      ctx.fillStyle = 'rgba(43,227,255,0.9)';
      ctx.fillRect(split - 1, y + h * 0.12, 2, h * 0.72);
      ctx.fillStyle = 'rgba(255,61,131,0.7)';
      ctx.fillRect(split + (cloud.voxelSide > 0 ? 2 : -4), y + h * 0.12, 2, h * 0.72);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}
