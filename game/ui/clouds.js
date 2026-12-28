/**
 * The clouds that ring the Tower.
 *
 * They are real places in the battle's world: each one circles the Tower's
 * axis at its own height and distance, and the camera looks at them from
 * wherever it stands, so a cloud passes in front of the Tower or behind it
 * as it goes round. There are four kinds, each built the way it looks:
 *
 * - cumulus: a flat, shaded base with lit heads piled on top;
 * - storm clouds: the same piled far higher, on a dark base;
 * - stratus: long, thin sheets that gather into decks the Tower rises through;
 * - cirrus: high, thin streaks.
 *
 * Each shape is built once as a sprite (a few of each kind, shared) and turned
 * so its bright side faces the sun. Part of every cloud has come apart into
 * voxels: the same shape rebuilt as blocks on one side of a boundary that
 * drifts across it. From time to time the voxel part glitches: its rows slide
 * out of line and split into red and cyan. The soft part is never touched, so
 * the clouds read as real clouds that are breaking down in places.
 */
import { WORLD } from '../gl/world.js';
import { hash } from './theme.js';

const TAU = Math.PI * 2;
/** The most clouds drawn on one side of the Tower in a frame. */
const MAX_DRAWN = 44;

/** The kinds of cloud: the size of a sprite, how it is drawn, and the side of one of its voxels. */
const KINDS = {
  cumulus: { w: 360, h: 240, cell: 9, tinted: true },
  storm: { w: 440, h: 400, cell: 10, tinted: true },
  stratus: { w: 720, h: 140, cell: 12, tinted: false },
  cirrus: { w: 520, h: 220, cell: 10, tinted: false },
};

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/** One soft disc of cloud. `stops` are the gradient's colour stops from the centre out. */
function disc(ctx, x, y, r, stops, squash = 1, turn = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.scale(1, squash);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Cauliflower heads along a flat base. `tall` piles them higher for a storm cloud. */
function buildCumulus(kind, seed) {
  const { w, h } = KINDS[kind];
  const soft = makeCanvas(w, h);
  const ctx = soft.getContext('2d');
  const tall = kind === 'storm';
  const puffs = [];
  const count = tall ? 44 : 24 + Math.floor(hash(seed, 1, 1) * 14);
  const base = h * (tall ? 0.86 : 0.74);
  for (let i = 0; i < count; i++) {
    const u = (i + hash(seed, i, 2) * 0.9) / count;
    const bump = 1 - (2 * u - 1) ** 2;
    const rise = tall ? 0.75 : 0.5;
    const height = h * (0.1 + rise * bump * (0.5 + hash(seed, i, 3) * 0.5));
    puffs.push({
      x: w * (0.1 + 0.8 * u),
      y: base - height * (0.25 + hash(seed, i, 4) * 0.75),
      r: w * (0.05 + 0.05 * (0.4 + 0.6 * bump)) * (0.7 + hash(seed, i, 5) * 0.6) * (tall ? 1.25 : 1),
    });
  }
  // Heads at the top go down first, so the lower heads overlap them: volume.
  puffs.sort((a, b) => a.y - b.y);
  const shade = tall ? '58,30,96' : '74,44,112';
  for (const p of puffs) disc(ctx, p.x - p.r * 0.12, p.y + p.r * 0.28, p.r * 1.02, [[0, `rgba(${shade},0.52)`], [0.6, `rgba(${shade},0.26)`], [1, `rgba(${shade},0)`]]);
  for (const p of puffs) disc(ctx, p.x, p.y, p.r * 0.92, [[0, 'rgba(216,188,224,0.74)'], [0.55, 'rgba(190,158,208,0.4)'], [1, 'rgba(190,158,208,0)']]);
  for (const p of puffs) disc(ctx, p.x + p.r * 0.3, p.y - p.r * 0.36, p.r * 0.58, [[0, 'rgba(255,243,238,0.86)'], [0.5, 'rgba(255,228,224,0.38)'], [1, 'rgba(255,228,224,0)']]);
  // The flat, shaded base.
  disc(ctx, w / 2, base, w * (tall ? 0.46 : 0.4), [[0, 'rgba(48,24,84,0.66)'], [0.7, 'rgba(48,24,84,0.3)'], [1, 'rgba(48,24,84,0)']], 0.2);
  return soft;
}

/** Long, thin sheets: a deck of cloud the Tower rises through. */
function buildStratus(kind, seed) {
  const { w, h } = KINDS[kind];
  const soft = makeCanvas(w, h);
  const ctx = soft.getContext('2d');
  const sheets = 5 + Math.floor(hash(seed, 1, 1) * 4);
  for (let i = 0; i < sheets; i++) {
    const y = h * (0.2 + hash(seed, i, 2) * 0.6);
    const length = w * (0.5 + hash(seed, i, 3) * 0.45);
    const x = w * 0.5 + (hash(seed, i, 4) - 0.5) * (w - length);
    const thick = h * (0.1 + hash(seed, i, 5) * 0.12);
    const tone = 0.3 + hash(seed, i, 6) * 0.25;
    // The body of the sheet.
    disc(ctx, x, y, length / 2, [[0, `rgba(196,166,216,${tone})`], [0.7, `rgba(176,146,200,${tone * 0.5})`], [1, 'rgba(176,146,200,0)']], (thick * 2) / length);
    // Its lit top edge and shaded underside.
    disc(ctx, x + length * 0.02, y - thick * 0.9, length / 2, [[0, `rgba(255,236,232,${tone * 0.9})`], [0.8, 'rgba(255,236,232,0)']], (thick * 0.5) / length);
    disc(ctx, x, y + thick * 1.1, length / 2, [[0, `rgba(70,40,110,${tone * 0.8})`], [0.8, 'rgba(70,40,110,0)']], (thick * 0.6) / length);
  }
  return soft;
}

/** High streaks: thin fibres swept sideways, a few hooked at the end. */
function buildCirrus(kind, seed) {
  const { w, h } = KINDS[kind];
  const soft = makeCanvas(w, h);
  const ctx = soft.getContext('2d');
  const strokes = 16 + Math.floor(hash(seed, 1, 1) * 10);
  for (let i = 0; i < strokes; i++) {
    const y = h * (0.15 + hash(seed, i, 2) * 0.7);
    const length = w * (0.3 + hash(seed, i, 3) * 0.6);
    const x = w * 0.5 + (hash(seed, i, 4) - 0.5) * (w - length);
    const thin = h * (0.012 + hash(seed, i, 5) * 0.03);
    const alpha = 0.14 + hash(seed, i, 6) * 0.3;
    const tilt = (hash(seed, i, 7) - 0.5) * 0.16;
    disc(ctx, x, y, length / 2, [[0, `rgba(255,238,244,${alpha})`], [0.6, `rgba(240,214,236,${alpha * 0.5})`], [1, 'rgba(240,214,236,0)']], (thin * 2) / length, tilt);
    if (hash(seed, i, 8) < 0.4) {
      // A hook at one end.
      disc(ctx, x + length * 0.46, y - thin * 3, thin * 7, [[0, `rgba(255,238,244,${alpha})`], [1, 'rgba(255,238,244,0)']], 0.45, tilt + 0.9);
    }
  }
  return soft;
}

const BUILDERS = { cumulus: buildCumulus, storm: buildCumulus, stratus: buildStratus, cirrus: buildCirrus };

/** Rebuild a cloud sprite as blocks: each covered cell becomes a cube with a lit top and a shaded side. */
function voxelize(soft, cell) {
  const w = soft.width;
  const h = soft.height;
  let data;
  try {
    data = soft.getContext('2d').getImageData(0, 0, w, h).data;
  } catch (error) {
    return null;
  }
  const vox = makeCanvas(w, h);
  const vc = vox.getContext('2d');
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      let samples = 0;
      for (let dy = 1; dy < cell; dy += 2) {
        for (let dx = 1; dx < cell; dx += 2) {
          const i = ((y + dy) * w + (x + dx)) * 4;
          alpha += data[i + 3] ?? 0;
          red += data[i] ?? 0;
          green += data[i + 1] ?? 0;
          blue += data[i + 2] ?? 0;
          samples += 1;
        }
      }
      const cover = alpha / samples / 255;
      if (cover < 0.3) continue;
      const shade = (f) => `rgb(${Math.min(255, Math.round((red / samples) * f))}, ${Math.min(255, Math.round((green / samples) * f))}, ${Math.min(255, Math.round((blue / samples) * f))})`;
      vc.globalAlpha = Math.min(1, cover * 1.5);
      // The front of the block, a lit top edge and a shaded right edge: a cube.
      vc.fillStyle = shade(0.92);
      vc.fillRect(x, y + 2, cell - 1, cell - 3);
      vc.fillStyle = shade(1.22);
      vc.fillRect(x, y, cell - 1, 2);
      vc.fillStyle = shade(0.62);
      vc.fillRect(x + cell - 3, y + 2, 2, cell - 3);
    }
  }
  vc.globalAlpha = 1;
  return vox;
}

function tint(source, color) {
  const out = makeCanvas(source.width, source.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, source.width, source.height);
  return out;
}

/** Build one cloud shape of a kind: soft, voxel, and (lazily) the tinted voxels the glitch needs. */
function buildSprite(kind, seed) {
  const soft = BUILDERS[kind](kind, seed);
  const voxel = voxelize(soft, KINDS[kind].cell);
  return { kind, soft, voxel, red: null, cyan: null };
}

/** The shapes, a few of each kind, shared by all the clouds. */
const SHAPES = new Map();
function shapeOf(kind, variant) {
  const key = `${kind}:${variant}`;
  let shape = SHAPES.get(key);
  if (!shape) {
    shape = buildSprite(kind, variant * 17 + kind.length * 3 + 1);
    SHAPES.set(key, shape);
  }
  return shape;
}

export class CloudLayer {
  constructor() {
    this.clouds = [];
    const add = (kind, count, place) => {
      for (let i = 0; i < count; i++) {
        const seed = this.clouds.length + 1;
        const spot = place(i, seed);
        // A little over half the clouds have come apart in one place, and where
        // they have it is a small share of the cloud: a sixth to a third of a
        // cumulus, and less of a storm cloud's mass or a long stratus sheet,
        // where the same share would be a wall of blocks.
        const shareRange = kind === 'stratus' ? [0.05, 0.1] : kind === 'storm' ? [0.08, 0.16] : [0.16, 0.34];
        const voxelShare = hash(seed, 24, 1) < 0.55 ? 0 : shareRange[0] + hash(seed, 21, 1) * (shareRange[1] - shareRange[0]);
        this.clouds.push({
          kind,
          variant: Math.floor(hash(seed, 30, 1) * 3),
          ring: spot.ring,
          height: spot.height,
          // A low, wide cloud drifts along the far side of the Tower only, so
          // its edge never hangs over the arena.
          farSide: spot.farSide === true,
          angle: hash(seed, 16, 1) * TAU,
          speed: (0.006 + hash(seed, 17, 1) * 0.014) * (2000 / (spot.ring + 400)) * (hash(seed, 18, 1) < 0.5 ? 1 : -1),
          size: spot.size,
          voxelSide: hash(seed, 20, 1) < 0.5 ? 1 : -1,
          voxelShare,
          burstPeriod: 2.2 + hash(seed, 22, 1) * 5,
          phase: hash(seed, 23, 1) * 10,
          seed,
        });
      }
    };
    // The Tower is four and a half thousand units tall and its base five
    // arenas across, so the clouds that ring it are large and far. Every ring
    // stays inside the orbit the cinematic camera follows, so that camera
    // never flies through a cloud; anything that drifts close to a lens fades
    // out instead.
    //
    // No cloud dips below the height a battle camera can reach. A duel's
    // camera never rises above about 240 units and always looks down, so
    // nothing above that height can come between it and the arena: the clouds
    // never cover a battle, however the board is turned.
    add('cumulus', 24, (i, seed) => ({ ring: 840 + hash(seed, 12, 1) * 280, height: 1900 + hash(seed, 14, 1) * 1400, size: 440 + hash(seed, 19, 1) * 480 }));
    add('cumulus', 20, (i, seed) => ({ ring: 1320 + hash(seed, 12, 1) * 1680, height: 700 + hash(seed, 14, 1) * 2400, size: 600 + hash(seed, 19, 1) * 600 }));
    // Storm clouds stand further out on dark bases.
    add('storm', 14, (i, seed) => ({ ring: 1280 + hash(seed, 12, 1) * 1720, height: 420 + hash(seed, 14, 1) * 600, size: 1400 + hash(seed, 19, 1) * 1000 }));
    // Decks of stratus at fixed heights, all the way up: the Tower rises through them.
    const decks = [380, 880, 1640, 2440, 3360, 4280];
    add('stratus', 34, (i, seed) => {
      const low = decks[i % decks.length] < 1400;
      return {
        ring: low ? 2360 + hash(seed, 12, 1) * 520 : 600 + hash(seed, 12, 1) * 1800,
        height: decks[i % decks.length] + (hash(seed, 14, 1) - 0.5) * 200,
        size: (low ? 2200 : 3000) + hash(seed, 19, 1) * (low ? 1200 : 3000),
        farSide: low,
      };
    });
    // Cirrus, high and far.
    add('cirrus', 22, (i, seed) => ({ ring: 1800 + hash(seed, 12, 1) * 2800, height: 3800 + hash(seed, 14, 1) * 3400, size: 2600 + hash(seed, 19, 1) * 2400 }));
    this.ready = false;
  }

  /** Where a cloud stands at this moment. */
  position(cloud, time) {
    const t = WORLD.tower;
    // A cloud on the far side sways along that half of its ring instead of
    // going all the way round.
    const a = cloud.farSide ? Math.PI + Math.sin(time * cloud.speed * 6 + cloud.phase) * 1.15 : cloud.angle + time * cloud.speed;
    return [t.x + Math.cos(a) * cloud.ring, cloud.height + Math.sin(time * 0.1 + cloud.phase) * 1.5, t.z + Math.sin(a) * cloud.ring];
  }

  /** How strongly a cloud is glitching: a short burst now and then, rising and falling. */
  burst(cloud, time) {
    const u = ((time + cloud.phase) % cloud.burstPeriod) / cloud.burstPeriod;
    return u < 0.07 ? Math.sin((u / 0.07) * Math.PI) : 0;
  }

  /**
   * Draw the clouds on one side of the scene. `layer` is 'far' for clouds that
   * belong behind what is drawn there and 'near' for those in front. With no
   * arena on show (`arena` null) the Tower is what they pass behind or in
   * front of. With an arena on show, `arena` is the distance from the camera
   * to the arena's centre, and only a cloud nearer than the arena is drawn in
   * front of it: the arena is drawn in the 3D scene, and a cloud behind it
   * must be hidden by it, not laid over it. `project` maps a world point to
   * the screen and `unit` is how many pixels one world unit spans at a depth
   * of one.
   */
  render(ctx, project, eye, time, layer, unit, width, height, sunX, arena = null) {
    if (!ctx) return;
    const t = WORLD.tower;
    const items = [];
    for (const cloud of this.clouds) {
      const [x, y, z] = this.position(cloud, time);
      const p = project(x, y, z);
      if (!p) continue;
      const towerDistance = Math.hypot(eye[0] - t.x, eye[1] - y, eye[2] - t.z);
      const distance = Math.hypot(eye[0] - x, eye[1] - y, eye[2] - z);
      // The arena reaches about seventy units out from its centre, so a cloud
      // only stands in front of it well inside that.
      const near = arena === null ? distance < towerDistance : distance < arena - 120;
      if ((layer === 'near') !== near) continue;
      // Clouds fade out as they reach the lens, and again into the haze far off.
      const fade = Math.min(1, Math.max(0, (distance - 900) / 1400)) * Math.min(1, Math.max(0, 1 - (distance - 9000) / 7000));
      if (fade <= 0.01) continue;
      const shape = shapeOf(cloud.kind, cloud.variant);
      const w = (cloud.size * unit) / p.w;
      const h = (w * shape.soft.height) / shape.soft.width;
      if (p.x + w < -60 || p.x - w > width + 60 || p.y + h < -60 || p.y - h > height + 60) continue;
      items.push({ cloud, shape, p, w, h, depth: p.w, fade });
    }
    items.sort((a, b) => b.depth - a.depth);
    // The nearest clouds are the ones that matter; the rest are small and far.
    for (const item of items.slice(0, MAX_DRAWN)) this.draw(ctx, item, time, sunX);
  }

  draw(ctx, { cloud, shape, p, w, h, fade }, time, sunX) {
    const s = shape;
    const x = p.x - w / 2;
    const y = p.y - h / 2;
    const spriteW = s.soft.width;
    const spriteH = s.soft.height;
    // Where a sprite column falls on screen: the cloud is split by drawing
    // two rectangles of the sprite, which needs no clipping.
    const column = (left, width) => [(left * spriteW) / w, (width * spriteW) / w];
    ctx.save();
    // Turn the cloud so its lit side faces the sun, wherever the sun is on screen.
    const mirrored = sunX !== null && sunX < p.x;
    if (mirrored) {
      ctx.translate(p.x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-p.x, 0);
    }
    ctx.globalAlpha = fade * 0.92;
    // Where the cloud has kept together, or has no voxel form, it is drawn whole.
    const share = cloud.voxelShare ?? 0.3;
    if (!s.voxel || share <= 0) {
      ctx.drawImage(s.soft, x, y, w, h);
      ctx.restore();
      return;
    }
    // The boundary between the soft cloud and its voxels drifts slowly across it.
    const burst = this.burst(cloud, time);
    const drift = Math.sin(time * 0.25 + cloud.phase) * 0.04;
    const split = cloud.voxelSide > 0 ? x + w * (1 - share + drift) : x + w * (share + drift);
    const [softRect, voxelRect] = cloud.voxelSide > 0 ? [[x, split - x], [split, x + w - split]] : [[split, x + w - split], [x, split - x]];
    const [softSource, softSourceWidth] = column(softRect[0], softRect[1]);
    ctx.drawImage(s.soft, softSource, 0, softSourceWidth, spriteH, softRect[0], y, softRect[1], h);
    const [voxelSource, voxelSourceWidth] = column(voxelRect[0], voxelRect[1]);
    if (burst <= 0.01) {
      ctx.drawImage(s.voxel, voxelSource, 0, voxelSourceWidth, spriteH, voxelRect[0], y, voxelRect[1], h);
      ctx.restore();
      return;
    }
    // The voxels come apart: rows slide sideways and split into red and cyan.
    const strips = 10;
    const stripH = spriteH / strips;
    if (KINDS[cloud.kind].tinted && !s.red) {
      s.red = tint(s.voxel, 'rgba(255, 40, 90, 0.78)');
      s.cyan = tint(s.voxel, 'rgba(40, 230, 255, 0.78)');
    }
    const rowHeight = h / strips;
    for (let i = 0; i < strips; i++) {
      const slide = (hash(cloud.seed, i, Math.floor(time * 26)) - 0.5) * w * 0.14 * burst;
      const sy = y + i * rowHeight;
      if (s.red) {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.6 * burst * fade;
        ctx.drawImage(s.red, voxelSource, i * stripH, voxelSourceWidth, stripH, voxelRect[0] + slide - 5 * burst, sy, voxelRect[1], rowHeight * 1.01);
        ctx.drawImage(s.cyan, voxelSource, i * stripH, voxelSourceWidth, stripH, voxelRect[0] + slide + 5 * burst, sy, voxelRect[1], rowHeight * 1.01);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = fade * 0.92;
      }
      ctx.drawImage(s.voxel, voxelSource, i * stripH, voxelSourceWidth, stripH, voxelRect[0] + slide, sy, voxelRect[1], rowHeight * 1.01);
    }
    // A seam of light where the cloud is breaking down.
    ctx.globalAlpha = burst * fade;
    ctx.fillStyle = 'rgba(43,227,255,0.9)';
    ctx.fillRect(split - 1, y + h * 0.12, 2, h * 0.72);
    ctx.fillStyle = 'rgba(255,61,131,0.7)';
    ctx.fillRect(split + (cloud.voxelSide > 0 ? 2 : -4), y + h * 0.12, 2, h * 0.72);
    ctx.restore();
  }

}
