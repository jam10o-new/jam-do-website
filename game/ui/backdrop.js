/**
 * The sky over the battle's world, shared by every view.
 *
 * Nothing here is decoration pasted behind the game: the sun hangs at a fixed
 * bearing, the stars are fixed in the sky, and the clouds ring the Tower. All
 * of it is seen through the same camera as the scene in front: in a duel the
 * battle board's own camera, so the Tower stands where it should beyond the
 * arena and swings with the board when the player turns it; elsewhere a slow
 * orbit of the Tower. The Tower itself is drawn by the world view on a canvas
 * over this one. Clouds behind it are drawn here and clouds in front of it on
 * a third canvas, so a cloud passes behind or in front of the Tower as it
 * goes round. Each frame only the sky, the sun, the stars, the clouds and an
 * occasional signal glitch are redrawn.
 */
import { clamp, hash } from './theme.js';
import { WorldView, orbitCamera, sunDirection } from '../gl/world.js';
import { CloudLayer } from './clouds.js';

const TAU = Math.PI * 2;
/** The sun's radius as an angle: large, as a sun low over a horizon looks. */
const SUN_ANGLE = 0.24;

export class Backdrop {
  constructor(canvas, towerCanvas, nearCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.near = nearCanvas ?? null;
    this.nearCtx = this.near ? this.near.getContext('2d') : null;
    this.world = towerCanvas ? new WorldView(towerCanvas) : null;
    this.clouds = new CloudLayer();
    this.view = 'menu';
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.band = { until: 0, y: 0, h: 0, dx: 0, next: 2.5 };
    this.stars = Array.from({ length: 150 }, (_, i) => ({
      bearing: hash(i, 1, 1) * TAU,
      elevation: 0.04 + hash(i, 2, 2) ** 1.6 * 1.3,
      size: hash(i, 3, 3),
    }));
    this.sun = this.makeSun();
    this.camera = null;
    this.arenaOnShow = false;
  }

  setView(name) {
    if (this.view === name) return;
    this.view = name;
  }

  /**
   * Whether a duel's arena is on show in the world scene. While one is, a
   * cloud is only drawn in front of it when it truly is nearer than the arena.
   */
  setArenaOnShow(on) {
    this.arenaOnShow = on === true;
  }

  /** The striped sun, drawn once at a fixed size and scaled to the camera's lens. */
  makeSun() {
    const r = 200;
    const canvas = document.createElement('canvas');
    canvas.width = r * 2 + 4;
    canvas.height = r * 2 + 4;
    const ctx = canvas.getContext('2d');
    const body = ctx.createLinearGradient(0, 0, 0, r * 2);
    body.addColorStop(0, '#ffe9a3');
    body.addColorStop(0.45, '#ffb36b');
    body.addColorStop(0.72, '#ff5fb8');
    body.addColorStop(1, '#ff2bd0');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(r + 2, r + 2, r, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    let y = r * 1.02;
    let band = 1;
    while (y < r * 2) {
      ctx.fillRect(0, y, r * 2 + 4, band);
      y += band + r * 0.11;
      band += r * 0.045;
    }
    return canvas;
  }

  resize() {
    const w = Math.max(1, window.innerWidth || 360);
    const h = Math.max(1, window.innerHeight || 640);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    for (const canvas of [this.canvas, this.near]) {
      if (!canvas) continue;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
  }

  /** Where a direction in the world lands on the screen, or null when it is well out of view. */
  screenOf(direction, cam) {
    const f = [cam.target[0] - cam.eye[0], cam.target[1] - cam.eye[1], cam.target[2] - cam.eye[2]];
    const flat = Math.hypot(f[0], f[2]) || 1;
    const forward = [f[0] / flat, f[2] / flat];
    const right = [-forward[1], forward[0]];
    const across = Math.atan2(direction[0] * right[0] + direction[2] * right[1], direction[0] * forward[0] + direction[2] * forward[1]);
    const tilt = Math.atan2(f[1], flat);
    const tanV = Math.tan(cam.fov / 2);
    const tanH = tanV * (this.w / this.h);
    const elevation = Math.asin(clamp(direction[1], -1, 1));
    return {
      x: this.w / 2 + (this.w / 2) * Math.tan(clamp(across, -1.4, 1.4)) / tanH,
      y: this.h / 2 - (this.h / 2) * Math.tan(elevation - tilt) / tanV,
      across,
    };
  }

  render(t, fx = {}, cam = null) {
    this.resize();
    const camera = cam ?? orbitCamera(t, this.view);
    this.camera = camera;
    if (this.world) {
      this.world.render(camera, t, fx);
      // The projection follows this frame's camera even when the fallback did not redraw.
      this.world.look(camera);
    }
    this.drawSky(t, camera);
    this.drawGlitch(t);
  }

  drawSky(t, cam) {
    const { w, h, dpr } = this;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tanV = Math.tan(cam.fov / 2);
    const horizon = this.screenOf([cam.target[0] - cam.eye[0], 0, cam.target[2] - cam.eye[2]], cam).y;
    // The sky, from the zenith down to the haze below the horizon. Where the
    // horizon falls depends only on how far the camera is tilted.
    const sky = ctx.createLinearGradient(0, horizon - h * 1.3, 0, horizon);
    sky.addColorStop(0, '#04020a');
    sky.addColorStop(0.5, '#160a31');
    sky.addColorStop(0.86, '#471a6b');
    sky.addColorStop(1, '#a8308a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, Math.max(0, horizon));
    const below = ctx.createLinearGradient(0, horizon, 0, horizon + h * 0.9);
    below.addColorStop(0, '#5a2470');
    below.addColorStop(0.3, '#2a1046');
    below.addColorStop(1, '#07030f');
    ctx.fillStyle = below;
    ctx.fillRect(0, Math.max(0, horizon), w, h - Math.max(0, horizon));
    if (horizon < 0) {
      // Looking down, the whole view is the haze under the horizon.
      const deep = ctx.createLinearGradient(0, 0, 0, h);
      deep.addColorStop(0, '#2a1046');
      deep.addColorStop(1, '#07030f');
      ctx.fillStyle = deep;
      ctx.fillRect(0, 0, w, h);
    }

    // Stars, fixed in the sky, so they wheel as the camera turns.
    for (const star of this.stars) {
      const d = [Math.sin(star.bearing) * Math.cos(star.elevation), Math.sin(star.elevation), Math.cos(star.bearing) * Math.cos(star.elevation)];
      const at = this.screenOf(d, cam);
      if (at.x < -4 || at.x > w + 4 || at.y < -4 || at.y > horizon - 6) continue;
      const fade = clamp((horizon - at.y) / (h * 0.25), 0, 1);
      ctx.fillStyle = `rgba(${star.size > 0.8 ? '255,210,255' : '220,225,255'},${(0.2 + star.size * 0.6) * fade})`;
      ctx.fillRect(at.x, at.y, star.size > 0.92 ? 2 : 1, star.size > 0.92 ? 2 : 1);
    }

    // The sun, at its bearing and height.
    const sunAt = this.screenOf(sunDirection(), cam);
    const sunRadius = ((h / 2) * Math.tan(SUN_ANGLE)) / tanV;
    const sunVisible = sunAt.x > -sunRadius * 2 && sunAt.x < w + sunRadius * 2 && sunAt.y > -sunRadius * 2 && sunAt.y < h + sunRadius * 2;
    if (sunVisible) {
      const glow = ctx.createRadialGradient(sunAt.x, sunAt.y, sunRadius * 0.4, sunAt.x, sunAt.y, sunRadius * 2.5);
      glow.addColorStop(0, 'rgba(255,79,216,0.34)');
      glow.addColorStop(1, 'rgba(255,79,216,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sunAt.x - sunRadius * 2.5, sunAt.y - sunRadius * 2.5, sunRadius * 5, sunRadius * 5);
      ctx.drawImage(this.sun, sunAt.x - sunRadius - 1, sunAt.y - sunRadius - 1, sunRadius * 2 + 2, sunRadius * 2 + 2);
    }

    // The clouds, behind the Tower here and in front of it on their own canvas.
    const unit = h / 2 / tanV;
    const project = (x, y, z) => (this.world ? this.world.project(x, y, z) : null);
    const sunX = sunVisible ? sunAt.x : null;
    // The arena, when one is on show, sits at the origin of the world.
    const arena = this.arenaOnShow ? Math.hypot(cam.eye[0], cam.eye[1], cam.eye[2]) : null;
    this.clouds.render(ctx, project, cam.eye, t, 'far', unit, w, h, sunX, arena);
    if (this.nearCtx) {
      const nctx = this.nearCtx;
      nctx.setTransform(1, 0, 0, 1, 0, 0);
      nctx.clearRect(0, 0, this.near.width, this.near.height);
      nctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.clouds.render(nctx, project, cam.eye, t, 'near', unit, w, h, sunX, arena);
    }
  }

  /** A signal glitch: one band of the sky jumps sideways for a moment. */
  drawGlitch(t) {
    const ctx = this.ctx;
    const { w, h, dpr } = this;
    const band = this.band;
    if (t > band.next) {
      band.until = t + 0.07 + Math.random() * 0.09;
      band.next = t + 2.6 + Math.random() * 4.5;
      band.y = Math.random() * h * 0.9;
      band.h = 6 + Math.random() * 34;
      band.dx = (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 26);
    }
    if (t < band.until) {
      const sy = Math.round(band.y * dpr);
      const sh = Math.max(1, Math.round(band.h * dpr));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.canvas, 0, sy, w * dpr, sh, band.dx * dpr, sy, w * dpr, sh);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = 'rgba(43,227,255,0.1)';
      ctx.fillRect(0, band.y, w, band.h);
    }
  }
}
