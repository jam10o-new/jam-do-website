/**
 * One card face for every surface: the battle hand, the match bench, the
 * auction lots and the card overlay all draw through `paintCard`.
 *
 * The colour identity owns the card: body, edge, cost gem, art and name all
 * take the card's colour. Rarity only escalates the accents and the ornament
 * (accent edge, pips, rings, foil, prismatic edge). The level sits in a badge,
 * and a passive is spelled out on the face in its own band, never folded into
 * a small tag.
 */
import { CARD_SHAPE, FONT, HEX, RARITY, clamp, fitFont, fontEpoch, hexRgba, mix, tracePolygon, wrapText } from './theme.js';
import { glyph } from './icons.js';

const TAU = Math.PI * 2;
const TIER_EDGE_ALPHA = [0, 0.34, 0.55, 0.74, 0.92, 1];

/** One character per effect kind, used as the art sigil and in the effect lists. */
export const EFFECT_GLYPHS = {
  damage: '✦',
  heal: '✚',
  'drain-energy': '◐',
  'drain-mass': '◑',
  teleport: '➤',
  push: '»',
  mark: '◇',
  'summon-spire': '♜',
  'regen-cut': '⊖',
  conceal: '◌',
  turret: '♜',
  slow: '⧗',
  weaken: '↓',
  interrupt: '⊘',
  generate: '✹',
  transmute: '⇄',
  reflect: '⟲',
  'destroy-terrain': '◈',
  cripple: '✂',
  sinkhole: '◉',
  retarget: '↺',
  'harvest-chroma': '❖',
  'build-bridge': '═',
  'build-structure': '▣',
  'anti-chroma-field': '⊘',
  invulnerable: '⛨',
  'void-ward': '◎',
  'max-health-cut': '▼',
  'heal-cut': '✖',
  field: '◍',
  'reality-patch': '◈',
  construct: '♜',
  'raise-terrain': '▣',
  'shift-terrain': '◈',
  'paradox-strike': '⟁',
  'vulnerability-strike': '✸',
  'flaw-strike': '✹',
  'vulnerability-scan': '◎',
  'add-marker': '✦',
  lockdown: '⛓',
  'speed-damage': '➤',
  'teleport-random': '✧',
  'key-increment': '♜',
  'key-halve': '✂',
  'prune-mark': '⌛',
  'copy-passives': '⧉',
  'card-hook': '⚙',
  'resistance-damage': '☄',
  'max-cut-strike': '✷',
  unyielding: '∞',
  analyze: '◎',
  'tower-shuffle': '⤨',
  'recall-shards': '◇',
};

const EFFECT_SHORT = {
  damage: (e) => `${e.amount ?? ''} DMG`,
  heal: (e) => `+${e.amount ?? ''} HP`,
  'drain-energy': () => 'DRAIN ENERGY',
  'drain-mass': () => 'DRAIN MASS',
  teleport: () => 'TELEPORT',
  push: (e) => `PUSH ${e.units ?? e.distanceUnits ?? ''}`.trim(),
  mark: () => 'MARK',
  'summon-spire': () => 'SPIRE',
  'regen-cut': () => 'REGEN CUT',
  conceal: () => 'CONCEAL',
  turret: () => 'TURRET',
  slow: () => 'SLOW',
  weaken: () => 'WEAKEN',
  interrupt: () => 'INTERRUPT',
  generate: (e) => `GEN ${e.amount ?? ''}`.trim(),
  transmute: () => 'TRANSMUTE',
  reflect: () => 'REFLECT',
  'destroy-terrain': () => 'BREAK',
  cripple: () => 'CRIPPLE',
  sinkhole: () => 'SINKHOLE',
  retarget: () => 'RETARGET',
  'harvest-chroma': () => 'HARVEST',
  'build-bridge': () => 'BRIDGE',
  'build-structure': () => 'BUILD',
  'raise-terrain': () => 'CATCH',
  'shift-terrain': () => 'DROP',
  'anti-chroma-field': () => 'ANTI-CHROMA',
  invulnerable: () => 'WARD',
  'void-ward': () => 'VOID WARD',
  'max-health-cut': () => 'MAX HP CUT',
  'heal-cut': () => 'HEAL CUT',
  field: () => 'FIELD',
  'reality-patch': () => 'PATCH',
  construct: () => 'CONSTRUCT',
  'paradox-strike': () => 'PARADOX',
  'vulnerability-strike': () => 'VULN STRIKE',
  'flaw-strike': () => 'FLAW STRIKE',
  'vulnerability-scan': () => 'SCAN',
  'add-marker': () => 'MARKER',
  lockdown: () => 'LOCKDOWN',
  'speed-damage': () => 'MOMENTUM',
  'teleport-random': () => 'RANDOM TP',
  'key-increment': () => 'KEY PULSE',
  'key-halve': () => 'HALVE KEY',
  'prune-mark': () => 'PRUNE',
  'copy-passives': () => 'COPY',
  'card-hook': () => 'HOOK',
  'resistance-damage': () => 'ENTROPY',
  'max-cut-strike': () => 'MAX BURST',
  unyielding: () => 'UNYIELDING',
  analyze: () => 'ANALYZE',
  'tower-shuffle': () => 'SHUFFLE',
  'recall-shards': () => 'RECALL',
};

const MOVEMENT = {
  approach: 'Approach',
  retreat: 'Retreat',
  orbit: 'Orbit',
  'spiral-in': 'Spiral in',
  'spiral-out': 'Spiral out',
  hold: 'Hold position',
  waypoint: 'Patrol',
};

const pct = (permille) => `${Math.round(permille / 10)}%`;

/** What a passive does, in a few short phrases for the card face. */
export function passiveShort(p, level = 1) {
  if (!p) return [];
  const out = [];
  if (p.maxHealthBonus) out.push(`+${p.maxHealthBonus} max health`);
  if (p.maxEnergyBonus) out.push(`+${p.maxEnergyBonus} max energy`);
  if (p.damageBonusPermille) out.push(`+${pct(p.damageBonusPermille)} damage`);
  if (p.movement) out.push(MOVEMENT[p.movement.kind] ?? p.movement.kind);
  if (p.movementInParadox) out.push(`${MOVEMENT[p.movementInParadox.kind] ?? p.movementInParadox.kind} in paradox`);
  if (p.speedBonusPermilleInParadox) out.push(`+${pct(p.speedBonusPermilleInParadox)} speed in paradox`);
  if (p.upkeepHealthInParadox) out.push(`${p.upkeepHealthInParadox} hp per tick in paradox`);
  if (p.teleportReaction) out.push('Teleport reaction');
  if (p.absorb) out.push(`${pct(p.absorb.chancePermille)} absorb`);
  if (p.freeCheckPlay) out.push('Free check card');
  if (p.wrapAround) out.push('Wraps around edges');
  if (p.stalemateGamble) out.push('Stalemate gamble');
  if (p.freeParadoxArt) out.push('Free paradox arts');
  if (p.rewindParadox) out.push('Rewinds one paradox');
  if (p.paradoxAvoidPermille) out.push(`${pct(p.paradoxAvoidPermille)} paradox avoidance`);
  if (p.advance) out.push(`Advance +${pct(p.advance.perStackPermille)} per step`);
  if (p.unstoppable) out.push('Unstoppable');
  if (p.anchors) out.push(`${p.anchors.count} timeline anchors`);
  if (p.recon) out.push('Temporal recon');
  if (p.realityCascade) out.push('Reality cascade');
  if (p.aura) out.push(`Entropic field ${p.aura.radiusUnits}u`);
  if (p.mimicChancePermille) out.push(`${pct(p.mimicChancePermille)} Mimic`);
  if (p.persistence) out.push('Persistence');
  if (p.twinSwords) out.push('Twin swords');
  if (p.healthDriven) out.push('Adventuring experience');
  if (p.myOwnReality) out.push('My own reality');
  if (p.glitchInMachine) out.push('Glitch in the machine');
  if (p.blueprintFragments) out.push('Shattered blueprint');
  if (p.esotericKnowledge) out.push('Esoteric knowledge');
  if (p.treeOfEyes) out.push('Tree of eyes');
  void level;
  return out;
}

export function cardGlyph(view) {
  if (view.kind === 'entry' || view.entry) return '⌂';
  for (const effect of view.effectKinds ?? view.effects ?? []) {
    const kind = typeof effect === 'string' ? effect : effect && effect.kind;
    if (EFFECT_GLYPHS[kind]) return EFFECT_GLYPHS[kind];
  }
  return view.passive || view.passiveSpec ? '◉' : '◆';
}

/** The effect kinds of a card as short labels, for the face of an active card. */
export function effectSummary(view) {
  const effects = Array.isArray(view.effectDetails) ? view.effectDetails : [];
  const labels = [];
  for (const effect of effects) {
    const make = EFFECT_SHORT[effect && effect.kind];
    if (!make) continue;
    const label = make(effect || {});
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels.slice(0, 3).join(' · ');
}

/** Normalise a battle hand card (with optional match bench details) into one model. */
export function cardModel(view, extra = {}) {
  const color = HEX[view.color] ? view.color : HEX[extra.color] ? extra.color : 'red';
  const rarity = RARITY[view.rarity] ? view.rarity : 'foundational';
  const level = Math.max(1, Number(view.level ?? extra.level) || 1);
  const passive = view.passiveSpec ?? null;
  // A card that resolves on entry is never placed, so it has no lead, range or cooldown: only what it costs at entry.
  // Its face says what it does then: the arena it builds, or its other effects.
  const onEntry = view.kind === 'entry';
  const entry = onEntry ? (view.entry ?? { name: view.name, description: effectSummary(view) || (view.passiveSpec ? passiveShort(view.passiveSpec, Number(view.previewLevel) || level).join(' · ') : '') }) : null;
  const meta = [];
  if (view.massCost) meta.push(['cube', view.massCost]);
  if (view.soulCost) meta.push(['drop', view.soulCost]);
  if (view.chromaticMassCost) meta.push(['spark', view.chromaticMassCost]);
  if (view.ambientChromaCost) meta.push(['spark', view.ambientChromaCost]);
  if (!entry) {
    if (view.leadTicks) meta.push(['lead', view.leadTicks]);
    else meta.push(['lead', 0]);
    if (view.rangeUnits !== null && view.rangeUnits !== undefined) meta.push(['range', view.rangeUnits]);
    if (view.cooldownTicks) meta.push(['clock', view.cooldownTicks]);
  }
  return {
    id: view.id ?? extra.id ?? '',
    name: view.name ?? 'Unknown card',
    color,
    rarity,
    tier: RARITY[rarity].tier,
    accent: RARITY[rarity].accent,
    level,
    glyph: cardGlyph(view),
    energy: Number(view.energyCost) || 0,
    meta,
    lead: Number(view.leadTicks) || 0,
    summary: passive || entry ? '' : effectSummary(view),
    kind: entry ? 'entry' : passive ? 'passive' : view.burn ? 'paradox-art' : 'active',
    passive: passive ? passiveShort(passive, Number(view.previewLevel) || level) : [],
    entry,
    consumable: Boolean(view.consumable),
    matchConsumable: Boolean(view.matchConsumable),
    signature: Boolean(extra.signature),
    hidden: Boolean(extra.hidden),
    xp: Number.isFinite(extra.xp) ? clamp(extra.xp, 0, 100) : null,
    // The raw hand view travels with the model so the overlay can describe it.
    view,
  };
}

function hsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

const ART = [[11, 32.5], [86, 32.5], [89, 35.5], [89, 80.5], [86, 83.5], [14, 83.5], [11, 80.5], [11, 35.5]];
const BADGE = [[70, 35], [86, 35], [88, 37], [88, 44], [86, 46], [72, 46], [70, 44], [70, 37]];

function drawSun(ctx, cx, cy, r, top, bottom) {
  // The sun is filled in horizontal slices so its stripes need no erasing.
  const rows = 16;
  for (let i = 0; i < rows; i++) {
    if (i > 5 && i % 2 === 0) continue;
    const y0 = cy - r + ((2 * r) * i) / rows;
    const y1 = cy - r + ((2 * r) * (i + 0.82)) / rows;
    const half = (y) => Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy)));
    const g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - half(y0), y0);
    ctx.lineTo(cx + half(y0), y0);
    ctx.lineTo(cx + half(y1), y1);
    ctx.lineTo(cx - half(y1), y1);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Paint a card face into the top-left of `ctx`. `w` is the width in CSS pixels;
 * the canvas behind it must already be scaled for device pixels.
 * Returns the paint key so a caller can skip unchanged repaints.
 */
export function paintFace(ctx, model, state, w) {
  const s = w / 100;
  const h = 140 * s;
  const compact = w < 118;
  const fs = (px) => px / s;
  const identity = HEX[model.color];
  const [hue, sat] = hsl(identity);
  const tier = model.tier;
  const accent = model.accent;
  const u = (v) => v * s;

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';

  // ---- Slab -------------------------------------------------------------
  if (tier >= 2 && !state.off) {
    ctx.shadowColor = accent;
    ctx.shadowBlur = (3 + tier * 2.4) * s;
  }
  tracePolygon(ctx, CARD_SHAPE, 0, 0, 100, 140);
  const body = ctx.createLinearGradient(0, 0, 0, 140);
  body.addColorStop(0, `hsl(${hue} ${Math.round(sat * 0.7)}% ${model.hidden ? 22 : 19}%)`);
  body.addColorStop(0.55, `hsl(${hue} ${Math.round(sat * 0.6)}% ${model.hidden ? 15 : 11}%)`);
  body.addColorStop(1, `hsl(${hue} ${Math.round(sat * 0.5)}% 7%)`);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.shadowBlur = 0;
  // Glass highlight across the top corner.
  ctx.save();
  tracePolygon(ctx, CARD_SHAPE, 0, 0, 100, 140);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(62, 0);
  ctx.lineTo(20, 140);
  ctx.lineTo(0, 140);
  ctx.closePath();
  ctx.fill();

  if (model.hidden) {
    ctx.strokeStyle = hexRgba(accent === '#f6f2ff' ? '#b15cff' : accent, 0.3);
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.moveTo(8 + i * 11, 20);
      ctx.lineTo(30 + i * 7, 122);
      ctx.stroke();
    }
    ctx.restore();
    ctx.font = `700 ${fs(compact ? 34 : 40)}px ${FONT.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#b15cff';
    ctx.shadowBlur = 16 * s;
    ctx.fillStyle = '#e9d6ff';
    ctx.fillText('?', 50, compact ? 66 : 70);
    ctx.shadowBlur = 0;
    ctx.font = `600 ${fs(compact ? 8 : 8.5)}px ${FONT.ui}`;
    ctx.fillStyle = 'rgba(243,234,255,0.82)';
    ctx.fillText('UNSEEN', 50, compact ? 98 : 104);
    tracePolygon(ctx, CARD_SHAPE, 0, 0, 100, 140);
    ctx.strokeStyle = '#b15cff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Identity spine down the left edge.
  ctx.fillStyle = identity;
  ctx.fillRect(0.9, 9, 2.6, 122);
  ctx.restore();

  // ---- Art window: a small synthwave horizon in the card's own colour ----
  const horizon = 63;
  ctx.save();
  tracePolygon(ctx, ART, 0, 0, 100, 140);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, 32.5, 0, 83.5);
  sky.addColorStop(0, `hsl(${hue} ${Math.round(sat)}% 9%)`);
  sky.addColorStop(0.6, `hsl(${hue} ${Math.round(sat * 0.9)}% 29%)`);
  sky.addColorStop(0.61, `hsl(${hue} ${Math.round(sat * 0.7)}% 8%)`);
  sky.addColorStop(1, `hsl(${hue} ${Math.round(sat * 0.5)}% 5%)`);
  ctx.fillStyle = sky;
  ctx.fillRect(11, 32.5, 78, 51);
  drawSun(ctx, 50, horizon - 1, 19.5, mix(identity, '#ffffff', 0.3), identity);
  ctx.strokeStyle = hexRgba(identity, 0.42);
  ctx.lineWidth = 0.5;
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(50, horizon);
    ctx.lineTo(50 + i * 19, 83.5);
    ctx.stroke();
  }
  for (let i = 1; i <= 4; i++) {
    const y = horizon + Math.pow(i / 4, 1.8) * (83.5 - horizon);
    ctx.beginPath();
    ctx.moveTo(11, y);
    ctx.lineTo(89, y);
    ctx.stroke();
  }
  // Rarity: rings and stones around the sigil, then foil.
  if (tier >= 2) {
    ctx.strokeStyle = hexRgba(accent, 0.3 + tier * 0.12);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(50, 58, 17, 0, TAU);
    ctx.stroke();
  }
  if (tier >= 3) {
    ctx.beginPath();
    ctx.arc(50, 58, 21.5, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4 - Math.PI / 2;
      glyph(ctx, 'spark', 50 + Math.cos(a) * 19.2, 58 + Math.sin(a) * 19.2, 2, accent);
    }
  }
  if (tier >= 4) {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = tier >= 5 ? `hsla(${(i * 110 + hue) % 360} 100% 72% / 0.13)` : 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.moveTo(11 + i * 34, 83.5);
      ctx.lineTo(40 + i * 34, 32.5);
      ctx.lineTo(50 + i * 34, 32.5);
      ctx.lineTo(21 + i * 34, 83.5);
      ctx.closePath();
      ctx.fill();
    }
  }
  // The sigil.
  ctx.font = `${compact ? 30 : 34}px ${FONT.symbol}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = identity;
  ctx.shadowBlur = (10 + tier * 2) * s;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(model.glyph, 50, 59.5);
  ctx.shadowBlur = 0;
  ctx.restore();
  tracePolygon(ctx, ART, 0, 0, 100, 140);
  ctx.strokeStyle = hexRgba(identity, 0.5);
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // ---- Cost gem -----------------------------------------------------------
  const cx = 14;
  const cy = 14.5;
  const cr = compact ? 9.6 : 10;
  ctx.beginPath();
  ctx.moveTo(cx, cy - cr);
  ctx.lineTo(cx + cr, cy);
  ctx.lineTo(cx, cy + cr);
  ctx.lineTo(cx - cr, cy);
  ctx.closePath();
  if (model.energy > 0) {
    const gem = ctx.createLinearGradient(cx, cy - cr, cx, cy + cr);
    gem.addColorStop(0, mix(identity, '#ffffff', 0.4));
    gem.addColorStop(1, identity);
    ctx.fillStyle = gem;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = '#0a0614';
  } else {
    ctx.fillStyle = 'rgba(8,5,16,0.72)';
    ctx.fill();
    ctx.strokeStyle = hexRgba(identity, 0.85);
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = identity;
  }
  ctx.font = `700 ${fs(compact ? 13 : 13.5)}px ${FONT.ui}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(model.energy), cx, cy + 0.6);

  // ---- Name ----------------------------------------------------------------
  const nameWidth = 65;
  const nameSize = compact ? fs(10.5) : 9.2;
  ctx.font = `700 ${nameSize}px ${FONT.ui}`;
  const nameLines = wrapText(ctx, model.name, nameWidth, 2);
  const fitted = compact ? nameSize : fitFont(ctx, nameLines, nameWidth, 9.2, 6.8, 700);
  ctx.font = `700 ${fitted}px ${FONT.ui}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = mix(identity, '#ffffff', 0.62);
  ctx.shadowColor = 'rgba(6,3,14,0.9)';
  ctx.shadowBlur = 2.5 * s;
  const lineH = fitted * 1.08;
  const nameTop = 27 - lineH * nameLines.length;
  nameLines.forEach((line, index) => ctx.fillText(line, 27, nameTop + lineH * (index + 0.5)));
  ctx.shadowBlur = 0;
  // Experience toward the next level, when the match reports it.
  if (model.xp !== null) {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(27, 28.4, nameWidth, 1.3);
    ctx.fillStyle = accent;
    ctx.fillRect(27, 28.4, (nameWidth * model.xp) / 100, 1.3);
  }

  // ---- Level badge, set into the art window ---------------------------------
  tracePolygon(ctx, BADGE, 0, 0, 100, 140);
  ctx.fillStyle = 'rgba(6,3,14,0.78)';
  ctx.fill();
  ctx.strokeStyle = hexRgba(accent, 0.6 + tier * 0.08);
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.font = `700 ${fs(compact ? 9.5 : 9.5)}px ${FONT.ui}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;
  ctx.fillText(`L${model.level}`, 79, 41);

  // ---- Text zone: the passive in full, or the figures of an active card ------
  const zoneTop = 86.5;
  if (model.kind === 'passive' || model.kind === 'entry') {
    ctx.fillStyle = identity;
    ctx.fillRect(8.6, zoneTop, 1.8, 31);
    ctx.font = `700 ${fs(compact ? 7.5 : 6.6)}px ${FONT.ui}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.fillText(model.kind === 'entry' ? 'AT ENTRY' : 'PASSIVE', 12.4, zoneTop + 4.2);
    ctx.font = `600 ${compact ? fs(9) : 7.5}px ${FONT.ui}`;
    ctx.fillStyle = '#ffffff';
    const text = model.kind === 'entry' ? model.entry?.description || 'Resolves as its fighter enters, before anything can be placed' : model.passive.join(' · ') || 'Changes how the fighter moves';
    const lines = wrapText(ctx, text, 77, compact ? 2 : 3);
    const step = compact ? fs(9.6) : 8;
    lines.forEach((line, index) => ctx.fillText(line, 12.4, zoneTop + 11.6 + index * step));
  } else {
    ctx.font = `600 ${compact ? fs(8.5) : 7}px ${FONT.ui}`;
    ctx.textAlign = 'left';
    let x = 9.4;
    const shown = model.meta.filter(([name]) => name !== 'lead' || model.lead > 0 || model.meta.length <= 2).slice(0, 4);
    for (const [name, value] of shown) {
      glyph(ctx, name, x + 2, zoneTop + 4.8, compact ? fs(4) : 3.6, hexRgba(identity, 0.95));
      const label = name === 'lead' && !value ? 'INSTANT' : String(value);
      ctx.fillStyle = 'rgba(243,234,255,0.92)';
      ctx.fillText(label, x + 6.4, zoneTop + 5);
      x += 6.4 + ctx.measureText(label).width + (compact ? fs(5.5) : 5.4);
    }
    if (model.summary) {
      ctx.font = `600 ${compact ? fs(8.5) : 7.2}px ${FONT.ui}`;
      ctx.fillStyle = hexRgba(identity, 0.95);
      const lines = wrapText(ctx, model.summary, 80, compact ? 1 : 2);
      const fits = !compact || ctx.measureText(lines[0] ?? '').width <= 80;
      if (fits) lines.forEach((line, index) => ctx.fillText(line, 9.4, zoneTop + 13.4 + index * (compact ? fs(9) : 7.8)));
    }
  }

  // ---- Foot: rarity pips and what happens to the card ----------------------
  const footY = 131;
  if (!compact) {
    const count = tier + 1;
    const start = 50 - ((count - 1) * 5.6) / 2;
    for (let i = 0; i < count; i++) {
      const x = start + i * 5.6;
      ctx.beginPath();
      ctx.moveTo(x, footY - 2.2);
      ctx.lineTo(x + 2.2, footY);
      ctx.lineTo(x, footY + 2.2);
      ctx.lineTo(x - 2.2, footY);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();
    }
    ctx.font = `600 5.6px ${FONT.ui}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = model.matchConsumable ? '#ff3d63' : model.consumable ? '#ffd23f' : 'rgba(243,234,255,0.66)';
    ctx.fillText(
      model.matchConsumable ? 'LOST ON PLAY' : model.consumable ? 'ONE DUEL' : model.kind === 'entry' ? 'ENTRY' : model.kind === 'paradox-art' ? 'PARADOX ART' : model.kind === 'passive' ? 'PASSIVE' : 'ACTIVE',
      91.5,
      footY + 0.4,
    );
  }

  // ---- Rarity edge and ornaments ---------------------------------------------
  tracePolygon(ctx, CARD_SHAPE, 0, 0, 100, 140);
  ctx.strokeStyle = identity;
  ctx.lineWidth = 1.7;
  ctx.stroke();
  if (tier >= 1) {
    tracePolygon(ctx, CARD_SHAPE, 3.2, 3.2, 93.6, 133.6);
    if (tier >= 5) {
      const prism = ctx.createLinearGradient(0, 0, 100, 140);
      for (const stop of [0, 0.25, 0.5, 0.75, 1]) prism.addColorStop(stop, `hsl(${(stop * 360 + 300) % 360} 100% 72%)`);
      ctx.strokeStyle = prism;
      ctx.lineWidth = 1.3;
    } else {
      ctx.strokeStyle = hexRgba(accent, TIER_EDGE_ALPHA[tier]);
      ctx.lineWidth = tier >= 4 ? 1.2 : 0.9;
    }
    ctx.stroke();
  }
  if (tier >= 3) {
    // Stones set into the two broken corners.
    for (const [x, y] of [[89.5, 2.6], [95.5, 8.6], [10.5, 137], [4.5, 131]]) {
      glyph(ctx, 'spark', x, y, tier >= 4 ? 2.6 : 2.1, accent);
    }
  }

  // ---- State overlays ---------------------------------------------------------
  if (state.locked) {
    ctx.beginPath();
    ctx.arc(84, 112, 7.4, 0, TAU);
    ctx.fillStyle = 'rgba(6,3,14,0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,63,0.85)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    glyph(ctx, 'lock', 84, 112, 4, '#ffd23f');
  }
  if (state.off) {
    tracePolygon(ctx, CARD_SHAPE, 0, 0, 100, 140);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(8,5,16,0.7)';
    ctx.fillRect(0, 0, 100, 140);
    ctx.strokeStyle = 'rgba(179,163,214,0.1)';
    ctx.lineWidth = 1;
    for (let i = -140; i < 100; i += 7) {
      ctx.beginPath();
      ctx.moveTo(i, 140);
      ctx.lineTo(i + 140, 0);
      ctx.stroke();
    }
    ctx.restore();
  } else if (state.dim) {
    tracePolygon(ctx, CARD_SHAPE, 0, 0, 100, 140);
    ctx.fillStyle = 'rgba(8,5,16,0.3)';
    ctx.fill();
  }
  ctx.restore();
  return w;
}

const live = new Set();

/**
 * A card on the page: a clipped element holding one canvas. `paint()` redraws
 * only when the model, the state, the size or the fonts change.
 */
export function createCard(model, state = {}, extraClass = '') {
  const el = document.createElement('div');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  el.append(canvas);
  const ref = { el, canvas, ctx: canvas.getContext('2d'), key: '', model, state, extraClass, width: 0 };
  el.__card = ref;
  if (typeof ResizeObserver !== 'undefined') {
    ref.observer = new ResizeObserver(() => {
      const width = Math.round(el.clientWidth);
      if (width && width !== ref.width) {
        ref.width = width;
        ref.key = '';
        paint(ref, ref.model, ref.state);
      }
    });
    ref.observer.observe(el);
  }
  live.add(ref);
  paint(ref, model, state);
  return ref;
}

export function paint(ref, model, state = ref.state) {
  const fonts = fontEpoch();
  const view = model.view ?? {};
  const key = `${model.id}|${model.name}|${model.color}|${model.rarity}|${model.level}|${view.previewLevel ?? ''}|${view.usable === false ? view.reason ?? 'x' : ''}|${model.xp ?? ''}|${model.energy}|${model.hidden ? 1 : 0}|${state.off ? 1 : 0}${state.locked ? 1 : 0}${state.dim ? 1 : 0}${state.selected ? 1 : 0}${state.entry ? 1 : 0}|${fonts}`;
  ref.model = model;
  ref.state = state;
  ref.el.className = `ucard c-${model.color} r${model.tier}${state.off ? ' is-off' : ''}${state.locked ? ' is-locked' : ''}${state.dim ? ' is-dim' : ''}${state.selected ? ' is-selected' : ''}${state.entry ? ' is-entry' : ''}${ref.extraClass ? ` ${ref.extraClass}` : ''}`;
  if (key === ref.key) return false;
  ref.key = key;
  const w = Math.round(el_width(ref));
  if (!w) return true;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const h = Math.round((w * 140) / 100);
  if (ref.canvas.width !== Math.round(w * dpr) || ref.canvas.height !== Math.round(h * dpr)) {
    ref.canvas.width = Math.round(w * dpr);
    ref.canvas.height = Math.round(h * dpr);
  }
  const ctx = ref.ctx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintFace(ctx, model, state, w);
  return true;
}

function el_width(ref) {
  const el = ref.el;
  if (el.clientWidth) return el.clientWidth;
  if (el.parentNode && el.parentNode.clientWidth) return el.parentNode.clientWidth;
  return ref.width || 0;
}

/** Repaint every card on screen, after the fonts arrive or the theme changes. */
export function repaintCards() {
  for (const ref of live) {
    ref.key = '';
    paint(ref, ref.model, ref.state);
  }
}

export function disposeCard(ref) {
  if (!ref) return;
  if (ref.observer) ref.observer.disconnect();
  live.delete(ref);
}
