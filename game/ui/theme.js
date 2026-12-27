/**
 * The shared look of the player: colours, rarity, fonts and small drawing
 * helpers. Every surface (battle, Tower, menus, cards, overlays) takes its
 * colours and type from here, so no view drifts into its own style.
 */

export const COLORS = ['red', 'yellow', 'blue', 'purple', 'green', 'orange'];

/** Colour identity. The primary colour of every card, fighter and crystal. */
export const HEX = {
  red: '#ff3d63',
  yellow: '#ffd23f',
  blue: '#4a8dff',
  purple: '#b15cff',
  green: '#2ee6a6',
  orange: '#ff8a3d',
};

export const RARITIES = ['foundational', 'advanced', 'mastery', 'unique', 'legendary', 'mythical'];

/**
 * Rarity escalates the accents and ornament of a card. The body stays in the
 * card's colour identity; tier 0 is bare and each tier adds more: a brighter
 * accent edge, one more pip, ornaments, a foil sweep and finally a prismatic
 * edge that cycles through every hue.
 */
export const RARITY = {
  foundational: { label: 'Foundational', short: 'FND', accent: '#9aa3b8', tier: 0 },
  advanced: { label: 'Advanced', short: 'ADV', accent: '#2be3ff', tier: 1 },
  mastery: { label: 'Mastery', short: 'MST', accent: '#ff4fd8', tier: 2 },
  unique: { label: 'Unique', short: 'UNQ', accent: '#c07bff', tier: 3 },
  legendary: { label: 'Legendary', short: 'LGD', accent: '#ffc94d', tier: 4 },
  mythical: { label: 'Mythical', short: 'MYT', accent: '#f6f2ff', tier: 5, prismatic: true },
};

/** The synthwave palette that surrounds the colour identities. */
export const T = {
  ink: '#07030f',
  deep: '#12081f',
  panel: '#170b2a',
  panelHi: '#22113d',
  text: '#f3eaff',
  muted: '#b3a3d6',
  dim: '#7c6a9e',
  cyan: '#2be3ff',
  magenta: '#ff4fd8',
  pink: '#ff8ae6',
  violet: '#8a5cff',
  sun: '#ffd36e',
  ember: '#ff9a5c',
  good: '#2ee6a6',
  bad: '#ff3d63',
  warn: '#ffd23f',
};

export const FONT = {
  ui: '"Chakra Petch", "Bahnschrift", "Segoe UI", system-ui, sans-serif',
  display: '"Orbitron", "Chakra Petch", system-ui, sans-serif',
  symbol: '"Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", "DejaVu Sans", "Chakra Petch", sans-serif',
};

export function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function hexRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function rgbOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Blend two hex colours; `t` is the share of the second. */
export function mix(a, b, t) {
  const x = rgbOf(a);
  const y = rgbOf(b);
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * k)}, ${Math.round(x[1] + (y[1] - x[1]) * k)}, ${Math.round(x[2] + (y[2] - x[2]) * k)})`;
}

export function shade(hex, factor) {
  const [r, g, b] = rgbOf(hex);
  return `rgb(${clamp(Math.round(r * factor), 0, 255)}, ${clamp(Math.round(g * factor), 0, 255)}, ${clamp(Math.round(b * factor), 0, 255)})`;
}

/** A colour's relative brightness, 0 (dark) to 1 (light). */
export function luminance(hex) {
  const [r, g, b] = rgbOf(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function colourOf(value) {
  return HEX[value] ? value : 'red';
}

/** Deterministic pseudo-random numbers from integer seeds, for decoration that must not flicker. */
export function hash(a, b = 0, c = 0) {
  let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 7, 668265263) + Math.imul(c + 13, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The silhouette shared by every card: a slab with two broken corners. Points
 * are in a 100 x 140 unit space.
 */
export const CARD_SHAPE = [
  [7, 0], [86, 0], [93, 5], [100, 5], [100, 131], [95, 131], [90, 140], [12, 140], [6, 134], [0, 134], [0, 9],
];

export function tracePolygon(ctx, points, x, y, w, h) {
  ctx.beginPath();
  points.forEach(([px, py], index) => {
    const vx = x + (px / 100) * w;
    const vy = y + (py / 140) * h;
    if (index === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  });
  ctx.closePath();
}

export const CARD_CLIP = `polygon(${CARD_SHAPE.map(([x, y]) => `${x}% ${((y / 140) * 100).toFixed(3)}%`).join(', ')})`;

/** Wrap text to lines that fit a pixel width. */
export function wrapText(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width <= maxWidth || !line) line = trial;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[kept.length - 1];
  while (last && last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
  kept[kept.length - 1] = `${last.trimEnd()}…`;
  return kept;
}

/** Largest font size, from `high` down, at which every line fits. */
export function fitFont(ctx, lines, maxWidth, high, low, weight, family = FONT.ui) {
  let size = high;
  for (; size > low; size -= 0.5) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (lines.every((line) => ctx.measureText(line).width <= maxWidth)) break;
  }
  return size;
}

let fontsEpoch = 0;
let fontsChecked = false;
/** Increases once the bundled fonts are ready, so canvases drawn before then are redrawn. */
export function fontEpoch() {
  if (!fontsChecked && typeof document !== 'undefined' && document.fonts) {
    fontsChecked = true;
    const bump = () => {
      fontsEpoch += 1;
    };
    document.fonts.ready.then(bump, () => {});
    for (const weight of [400, 500, 600, 700]) void document.fonts.load(`${weight} 16px "Chakra Petch"`).catch(() => {});
    for (const weight of [600, 800, 900]) void document.fonts.load(`${weight} 16px "Orbitron"`).catch(() => {});
  }
  return fontsEpoch;
}

export function reducedMotion() {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (error) {
    return false;
  }
}
