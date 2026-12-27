/**
 * Particles, floating numbers and screen effects for the whole player.
 *
 * One full-screen canvas sits above the views. Anything that changes a number
 * can report it with `track()`: the first value is only remembered, and every
 * later change raises a floating delta and a small burst at the number's
 * anchor, so no value ever changes silently.
 */
import { FONT, T, clamp, reducedMotion, rgbOf } from './theme.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const MINUS = '\u2212';

export class Fx {
  constructor() {
    this.parts = [];
    this.floats = [];
    this.maxParts = 560;
    this.values = new Map();
    this.lastEmit = new Map();
    this.canvas = null;
    this.ctx = null;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    // Screen state, read by the views every frame.
    this.shake = 0;
    this.sx = 0;
    this.sy = 0;
    this.flash = 0;
    this.flashColor = [1, 1, 1];
    this.glitch = 0;
    this.chroma = 0;
    this.rewind = 0;
    this.time = 0;
  }

  attach(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
  }

  resize() {
    if (!this.canvas) return;
    const w = Math.max(1, window.innerWidth || 360);
    const h = Math.max(1, window.innerHeight || 640);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  // ---------------------------------------------------------- particles ---

  add(part) {
    if (this.parts.length >= this.maxParts) this.parts.shift();
    this.parts.push(part);
  }

  /** Bright sparks thrown outward. */
  burst(x, y, o = {}) {
    const count = Math.round(o.count ?? 12);
    const spread = o.spread ?? TAU;
    const base = o.angle ?? 0;
    for (let i = 0; i < count; i++) {
      const a = spread >= TAU ? rand(0, TAU) : base + rand(-spread / 2, spread / 2);
      const sp = rand(0.35, 1) * (o.speed ?? 230);
      this.add({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        age: 0,
        life: rand(0.3, 0.62) * (o.life ?? 1),
        size: rand(1.2, 2.8) * (o.size ?? 1),
        color: o.color ?? T.cyan,
        g: o.gravity ?? 320,
        drag: 2.6,
      });
    }
  }

  /** Soft light rising, for gains and healing. */
  motes(x, y, o = {}) {
    const count = Math.round(o.count ?? 10);
    const spreadX = o.spreadX ?? 14;
    for (let i = 0; i < count; i++) {
      this.add({
        kind: 'mote',
        x: x + rand(-spreadX, spreadX),
        y: y + rand(-6, 6),
        vx: rand(-14, 14),
        vy: -rand(28, 84) * (o.speed ?? 1),
        age: 0,
        life: rand(0.5, 1.05) * (o.life ?? 1),
        size: rand(1.6, 3.6) * (o.size ?? 1),
        color: o.color ?? T.good,
        g: -18,
        drag: 0.6,
      });
    }
  }

  /** An expanding ring; the readable "something resolved here" mark. */
  ring(x, y, o = {}) {
    this.add({
      kind: 'ring',
      x,
      y,
      age: 0,
      life: o.life ?? 0.5,
      r0: o.r0 ?? 6,
      r1: o.r1 ?? 58,
      color: o.color ?? T.cyan,
      width: o.width ?? 3,
      squash: o.squash ?? 1,
    });
  }

  /** Stone or glass debris that falls. */
  shards(x, y, o = {}) {
    const count = Math.round(o.count ?? 10);
    for (let i = 0; i < count; i++) {
      const a = rand(-Math.PI, 0);
      const sp = rand(60, 250) * (o.speed ?? 1);
      this.add({
        kind: 'shard',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        age: 0,
        life: rand(0.6, 1.25) * (o.life ?? 1),
        size: rand(2.5, 6.5) * (o.size ?? 1),
        color: o.color ?? T.muted,
        g: o.gravity ?? 620,
        drag: 0.4,
        rot: rand(0, TAU),
        spin: rand(-9, 9),
      });
    }
  }

  /** A short streak from one point to another, for a card leaving the hand. */
  streak(x0, y0, x1, y1, o = {}) {
    const count = Math.round(o.count ?? 14);
    for (let i = 0; i < count; i++) {
      const t = i / count;
      this.add({
        kind: 'mote',
        x: x0 + (x1 - x0) * t,
        y: y0 + (y1 - y0) * t,
        vx: rand(-10, 10),
        vy: rand(-30, 10),
        age: 0,
        life: rand(0.18, 0.42),
        size: rand(1.6, 3.2),
        color: o.color ?? T.cyan,
        g: 0,
        drag: 1,
      });
    }
  }

  // -------------------------------------------------------------- text ---

  text(x, y, str, o = {}) {
    if (!str) return;
    if (this.floats.length > 46) this.floats.shift();
    this.floats.push({
      x,
      y,
      text: String(str),
      age: 0,
      life: o.life ?? 1.2,
      vy: -(o.rise ?? 58),
      vx: o.vx ?? rand(-12, 12),
      color: o.color ?? '#ffffff',
      size: o.size ?? 16,
      weight: o.weight ?? 700,
      glitch: Boolean(o.glitch),
      drift: o.drift ?? 0,
    });
  }

  /** A signed change, coloured as a gain or a loss. */
  delta(x, y, change, o = {}) {
    if (!change) return;
    const gain = change > 0;
    const body = (o.format ?? ((n) => String(Math.abs(n))))(Math.abs(change));
    this.text(x, y, `${gain ? o.plus ?? '+' : o.minus ?? MINUS}${body}`, {
      color: gain ? o.gain ?? T.good : o.loss ?? T.bad,
      size: o.size ?? (Math.abs(change) >= 10 ? 19 : 16),
      weight: o.weight ?? 700,
      glitch: o.glitch,
      rise: o.rise ?? 58,
      life: o.life ?? 1.2,
    });
    if (o.burst !== false) this[gain ? 'motes' : 'burst'](x, y, { count: o.count ?? 9, color: gain ? o.gain ?? T.good : o.loss ?? T.bad, speed: 150, size: 0.9 });
  }

  // ------------------------------------------------------------ screen ---

  kick(power = 1) {
    this.shake = Math.min(1.5, this.shake + (reducedMotion() ? power * 0.15 : power));
  }

  flashScreen(color = '#ffffff', amount = 0.3) {
    this.flash = Math.max(this.flash, amount);
    this.flashColor = rgbOf(color);
  }

  glitchScreen(amount = 0.5) {
    this.glitch = Math.max(this.glitch, reducedMotion() ? amount * 0.3 : amount);
  }

  chromaPulse(amount = 1) {
    this.chroma = Math.max(this.chroma, amount);
  }

  // ----------------------------------------------------------- anchors ---

  /** Viewport point of an element, a point, or a function returning one. */
  anchorOf(target) {
    if (!target) return null;
    if (typeof target === 'function') {
      try {
        const p = target();
        return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
      } catch (error) {
        return null;
      }
    }
    if (typeof target.getBoundingClientRect === 'function') {
      const r = target.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height * 0.4 };
    }
    return Number.isFinite(target.x) && Number.isFinite(target.y) ? target : null;
  }

  /**
   * Remember a value under `key`. Returns the change since the last call
   * (0 the first time). Unless `silent`, a change raises a floating delta at
   * `anchor`, at most once per `cooldown` milliseconds for the key.
   */
  track(key, value, anchor = null, o = {}) {
    const current = Number(value) || 0;
    const previous = this.values.get(key);
    this.values.set(key, current);
    if (previous === undefined || previous === current) return 0;
    const change = current - previous;
    if (o.silent || anchor === null) return change;
    const now = performance.now();
    const wait = o.cooldown ?? 110;
    const last = this.lastEmit.get(key);
    // The first change of a value is always shown, however early it comes.
    if (last !== undefined && now - last < wait) return change;
    this.lastEmit.set(key, now);
    const at = this.anchorOf(anchor);
    if (!at) return change;
    this.delta(at.x + (o.dx ?? 0), at.y + (o.dy ?? 0), change, o);
    return change;
  }

  value(key) {
    return this.values.get(key);
  }

  /** Forget remembered values, so a new battle or match starts without a burst of changes. */
  resetTracking(prefix = '') {
    for (const key of [...this.values.keys()]) {
      if (key.startsWith(prefix)) this.values.delete(key);
    }
  }

  clear() {
    this.parts.length = 0;
    this.floats.length = 0;
    this.shake = 0;
    this.glitch = 0;
    this.chroma = 0;
    this.flash = 0;
    this.rewind = 0;
  }

  // ------------------------------------------------------------ update ---

  update(dt) {
    this.time += dt;
    this.resize();
    this.shake *= Math.exp(-dt * 8.5);
    if (this.shake < 0.012) this.shake = 0;
    const amp = this.shake * this.shake * 15;
    this.sx = amp ? rand(-amp, amp) : 0;
    this.sy = amp ? rand(-amp, amp) : 0;
    this.flash *= Math.exp(-dt * 7.5);
    this.glitch *= Math.exp(-dt * 5.5);
    this.chroma *= Math.exp(-dt * 5);

    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.parts.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.spin) p.rot += p.spin * dt;
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.age += dt;
      if (f.age >= f.life) {
        this.floats.splice(i, 1);
        continue;
      }
      const k = 1 - f.age / f.life;
      f.x += f.vx * dt * k;
      f.y += f.vy * dt * (0.35 + k);
    }
  }

  // -------------------------------------------------------------- draw ---

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.parts) {
      const k = 1 - p.age / p.life;
      if (p.kind === 'spark') {
        const len = clamp(Math.hypot(p.vx, p.vy) * 0.045, 2, 16);
        const nx = p.vx || 1;
        const ny = p.vy || 0;
        const m = Math.hypot(nx, ny) || 1;
        ctx.globalAlpha = k;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * k + 0.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - (nx / m) * len, p.y - (ny / m) * len);
        ctx.stroke();
      } else if (p.kind === 'mote') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3);
        g.addColorStop(0, p.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = k * 0.9;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 3, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'ring') {
        const t = p.age / p.life;
        const r = p.r0 + (p.r1 - p.r0) * (1 - (1 - t) * (1 - t));
        ctx.globalAlpha = (1 - t) * 0.95;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width * (1 - t * 0.6);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r, r * p.squash, 0, 0, TAU);
        ctx.stroke();
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    for (const p of this.parts) {
      if (p.kind !== 'shard') continue;
      const k = 1 - p.age / p.life;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, k * 2.2);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }

    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const f of this.floats) {
      const k = f.age / f.life;
      const pop = f.age < 0.16 ? 0.55 + (f.age / 0.16) * 0.65 : 1.2 - Math.min(0.2, (f.age - 0.16) * 1.25);
      const alpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      const x = f.x;
      const y = f.y;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(pop, pop);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = `${f.weight} ${f.size}px ${FONT.ui}`;
      if (f.glitch) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = T.magenta;
        ctx.fillText(f.text, -1.6, 0);
        ctx.fillStyle = T.cyan;
        ctx.fillText(f.text, 1.6, 0);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.strokeStyle = 'rgba(6,3,14,0.92)';
      ctx.lineWidth = Math.max(3, f.size * 0.22);
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}

export const fx = new Fx();
