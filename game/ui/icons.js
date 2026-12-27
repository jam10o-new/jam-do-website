/**
 * Vector icons drawn the same way everywhere: on canvas for HUD chips, cards
 * and board markers, and as inline SVG for buttons. No emoji and no system
 * symbols, so the player looks identical on every machine.
 */
import { FONT, T, hexRgba, mix } from './theme.js';

const TAU = Math.PI * 2;

/**
 * A hexagonal crystal. A dual-colour fighter gets a crystal split corner to
 * corner, so hybrids read as two identities at a glance.
 */
export function drawCrystal(ctx, x, y, r, primary, secondary = null, o = {}) {
  const point = (i, scale = 1) => {
    const a = -Math.PI / 2 + (i * TAU) / 6;
    return [x + Math.cos(a) * r * scale, y + Math.sin(a) * r * scale];
  };
  const hex = (scale = 1) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const [px, py] = point(i, scale);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  ctx.save();
  if (o.glow !== false) {
    ctx.shadowColor = primary;
    ctx.shadowBlur = r * 0.9;
  }
  const g = ctx.createLinearGradient(x, y - r, x, y + r);
  g.addColorStop(0, mix(primary, '#ffffff', 0.45));
  g.addColorStop(0.55, primary);
  g.addColorStop(1, mix(primary, '#07030f', 0.45));
  hex();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.shadowBlur = 0;
  if (secondary) {
    ctx.save();
    hex();
    ctx.clip();
    ctx.fillStyle = mix(secondary, '#07030f', 0.12);
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y - r * 0.2);
    ctx.lineTo(x + r, y + r);
    ctx.lineTo(x - r * 0.1, y + r);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x - r * 0.1, y + r);
    ctx.stroke();
    ctx.restore();
  }
  // Facet lines.
  hex(0.52);
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = Math.max(0.6, r * 0.05);
  ctx.stroke();
  hex();
  ctx.strokeStyle = o.edge ?? 'rgba(10,5,20,0.9)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.stroke();
  ctx.restore();
}

/** Small solid glyphs. `(x, y)` is the centre and `s` the half-size. */
export const GLYPHS = {
  heart(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.85);
    ctx.bezierCurveTo(x - s * 1.25, y - s * 0.05, x - s * 0.7, y - s * 1.05, x, y - s * 0.35);
    ctx.bezierCurveTo(x + s * 0.7, y - s * 1.05, x + s * 1.25, y - s * 0.05, x, y + s * 0.85);
    ctx.closePath();
    ctx.fill();
  },
  coin(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.9, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, s * 0.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  },
  tower(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.62, y + s);
    ctx.lineTo(x - s * 0.4, y - s * 0.5);
    ctx.lineTo(x - s * 0.62, y - s * 0.5);
    ctx.lineTo(x - s * 0.62, y - s);
    ctx.lineTo(x - s * 0.2, y - s);
    ctx.lineTo(x - s * 0.2, y - s * 0.72);
    ctx.lineTo(x + s * 0.2, y - s * 0.72);
    ctx.lineTo(x + s * 0.2, y - s);
    ctx.lineTo(x + s * 0.62, y - s);
    ctx.lineTo(x + s * 0.62, y - s * 0.5);
    ctx.lineTo(x + s * 0.4, y - s * 0.5);
    ctx.lineTo(x + s * 0.62, y + s);
    ctx.closePath();
    ctx.fill();
  },
  bolt(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x + s * 0.25, y - s);
    ctx.lineTo(x - s * 0.6, y + s * 0.15);
    ctx.lineTo(x - s * 0.05, y + s * 0.15);
    ctx.lineTo(x - s * 0.25, y + s);
    ctx.lineTo(x + s * 0.6, y - s * 0.15);
    ctx.lineTo(x + s * 0.05, y - s * 0.15);
    ctx.closePath();
    ctx.fill();
  },
  cube(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.85, y - s * 0.5);
    ctx.lineTo(x + s * 0.85, y + s * 0.5);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s * 0.85, y + s * 0.5);
    ctx.lineTo(x - s * 0.85, y - s * 0.5);
    ctx.closePath();
    ctx.fill();
  },
  drop(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.bezierCurveTo(x + s * 0.9, y - s * 0.05, x + s * 0.75, y + s, x, y + s);
    ctx.bezierCurveTo(x - s * 0.75, y + s, x - s * 0.9, y - s * 0.05, x, y - s);
    ctx.closePath();
    ctx.fill();
  },
  spark(ctx, x, y, s) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8 - Math.PI / 2;
      const k = i % 2 === 0 ? 1 : 0.38;
      const px = x + Math.cos(a) * s * k;
      const py = y + Math.sin(a) * s * k;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  },
  star(ctx, x, y, s) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * TAU) / 10 - Math.PI / 2;
      const k = i % 2 === 0 ? 1 : 0.44;
      const px = x + Math.cos(a) * s * k;
      const py = y + Math.sin(a) * s * k;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  },
  range(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.68, 0, TAU);
    ctx.moveTo(x + s, y);
    ctx.lineTo(x + s * 0.36, y);
    ctx.moveTo(x - s, y);
    ctx.lineTo(x - s * 0.36, y);
    ctx.moveTo(x, y + s);
    ctx.lineTo(x, y + s * 0.36);
    ctx.moveTo(x, y - s);
    ctx.lineTo(x, y - s * 0.36);
    ctx.stroke();
  },
  clock(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.85, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + s * 0.42, y + s * 0.25);
    ctx.stroke();
  },
  lead(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.7, y - s);
    ctx.lineTo(x + s * 0.7, y - s);
    ctx.lineTo(x - s * 0.4, y + s);
    ctx.lineTo(x + s * 0.4, y + s);
    ctx.closePath();
    ctx.stroke();
  },
  lock(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y - s * 0.3, s * 0.48, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(x - s * 0.72, y - s * 0.3, s * 1.44, s * 1.15);
    ctx.fill();
  },
  unlock(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x + s * 0.3, y - s * 0.45, s * 0.48, Math.PI * 0.9, -Math.PI * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(x - s * 0.72, y - s * 0.2, s * 1.44, s * 1.05);
    ctx.fill();
  },
  up(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.8, y + s * 0.45);
    ctx.lineTo(x, y - s * 0.5);
    ctx.lineTo(x + s * 0.8, y + s * 0.45);
    ctx.stroke();
  },
  down(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.8, y - s * 0.45);
    ctx.lineTo(x, y + s * 0.5);
    ctx.lineTo(x + s * 0.8, y - s * 0.45);
    ctx.stroke();
  },
  skull(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y - s * 0.2, s * 0.78, Math.PI * 0.85, Math.PI * 0.15);
    ctx.lineTo(x + s * 0.5, y + s * 0.6);
    ctx.lineTo(x - s * 0.5, y + s * 0.6);
    ctx.closePath();
    ctx.fill();
  },
};

/** Draw one glyph by name at a centre and half-size in a colour. */
export function glyph(ctx, name, x, y, s, color) {
  const draw = GLYPHS[name];
  if (!draw) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, s * 0.32);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  draw(ctx, x, y, s);
  ctx.restore();
}

/** Inline SVG for buttons. Every icon is a 24 x 24 stroked path in `currentColor`. */
const SVG = {
  menu: '<path d="M4 7h16M4 12h11M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13"/>',
  auto: '<rect x="5" y="8" width="14" height="10" rx="2"/><path d="M12 8V4.5M9 4.5h6"/><circle cx="9.5" cy="13" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="13" r="1.1" fill="currentColor" stroke="none"/><path d="M9 15.6h6"/>',
  reset: '<path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M19 4.5v4h-4"/>',
  target: '<circle cx="12" cy="12" r="6.5"/><path d="M12 3v4.5M12 16.5V21M3 12h4.5M16.5 12H21"/>',
  list: '<path d="M7 6h12M7 12h12M7 18h12"/><circle cx="3.8" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="3.8" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="3.8" cy="18" r="1" fill="currentColor" stroke="none"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="1.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  unlock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="1.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6"/>',
  up: '<path d="M6 14.5l6-6 6 6"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  minus: '<path d="M5.5 12h13"/>',
  coin: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3.2"/>',
  heart: '<path d="M12 19s-6.5-3.8-6.5-8.4A3.6 3.6 0 0 1 12 8a3.6 3.6 0 0 1 6.5 2.6C18.5 15.2 12 19 12 19z"/>',
  tower: '<path d="M7 20V7h3v3h4V7h3v13M4.5 20h15"/>',
  trash: '<path d="M6 7h12M9 7V4.5h6V7M8 7l1 12h6l1-12"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.8"/><circle cx="12" cy="16.8" r=".9" fill="currentColor" stroke="none"/>',
  shield: '<path d="M12 4l7 2.6v5.2c0 4-3 7-7 8.2-4-1.2-7-4.2-7-8.2V6.6z"/>',
  swords: '<path d="M5 4l10.5 10.5M14 4l-4 4M19 5l-6 6M5 19l4.5-4.5M15 19l4-4M4.5 15.5l4 4M15.5 15.5l4 4"/>',
  swap: '<path d="M7 5v14M7 5L4 8.5M7 5l3 3.5M17 19V5M17 19l-3-3.5M17 19l3-3.5"/>',
  grip: '<circle cx="9" cy="5.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="5.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="18.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="18.5" r="1.5" fill="currentColor" stroke="none"/>',
};

export function svgIcon(name, size = 20) {
  const body = SVG[name] ?? SVG.help;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

/** Fill every `[data-icon]` element in a root with its icon. */
export function applyIcons(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.dataset.iconDone === '1') continue;
    el.dataset.iconDone = '1';
    el.insertAdjacentHTML('afterbegin', svgIcon(el.dataset.icon, Number(el.dataset.iconSize) || 20));
  }
}

/** A small labelled value chip drawn on canvas, used by the battle HUD fallbacks. */
export function chip(ctx, x, y, label, value, color) {
  ctx.font = `700 12px ${FONT.ui}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(String(value), x, y);
  ctx.font = `600 9px ${FONT.ui}`;
  ctx.fillStyle = T.muted;
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 4, y + 0.5);
}

export { hexRgba, TAU };
