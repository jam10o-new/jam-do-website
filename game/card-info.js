/* Plain-language descriptions of cards, for the in-battle card popup. */

/**
 * Help text for every cost and effect term shown in the card popup.
 * Terms are looked up by key and become small tappable "?" explanations.
 */
export const TOOLTIPS = {
  // Costs and card properties
  level: 'Card level. Many amounts scale with level: damage, healing, per-tick gains, turret health and damage, and spire healing. Values in the popup already include the shown level.',
  energy: 'Energy is paid from your own pool when the card resolves. You must have enough Energy on the placement tick.',
  mass: 'Mass is paid from your own pool when the card resolves. Mass does not regenerate.',
  soul: 'Soul is a scarce resource paid from your own pool when the card resolves.',
  'chromatic-mass': 'Chromatic Mass is a scarce resource paid from your own pool when the card resolves.',
  'ambient-chroma': "Ambient Chroma is drawn from the arena's shared pool when the card resolves, not from your own pool.",
  lead: 'Lead time is how many ticks before its resolution the card must be placed. During the lead window the opponent can see the card coming and can interrupt it.',
  cooldown: 'Cooldown is how many ticks must pass before you can place this card again.',
  range: 'Range is how close the fighter must be to the target when the card resolves, in world units (about metres). A card with no target needs no range.',
  visibility: 'Line of sight: solid terrain must not block the straight line between the fighters. A hidden (concealed) opponent also cannot be targeted, except by a card that marks them.',
  'used-up': 'This card is used up: it can be played only once per battle.',
  locked: 'This card cannot be played until it reaches the listed level. These entries show what it will do once it reaches that level.',
  weakened: "Until the card reaches the listed level, its damage and healing are reduced to the listed percentage. Its other effects are not changed by weakening.",
  tick: 'A tick is one step of battle time. Time runs at eight ticks per second while playing.',
  repeat: 'A repeating card resolves more than once. Each resolution uses the listed share of the card’s full strength.',
  after: 'This effect is delayed: it happens the listed number of ticks after the card resolves instead of immediately.',

  // Effect terms
  damage: 'Deals damage to the opposing fighter. Damage scales with card level and is reduced by guard, absorb, or invulnerability.',
  heal: 'Restores health to the caster, up to their maximum health. Healing scales with card level.',
  'drain-energy': "Removes a percentage of the target's current Energy.",
  'drain-mass': "Permanently destroys a percentage of the target's current Mass. Destroyed Mass counts as permanent destruction and does not regenerate.",
  teleport: 'Moves the caster relative to the target; it does not move the target. A teleport crosses terrain; a ground dash must land where a fighter could walk.',
  push: 'Shoves the target away from the caster. Solid walls block the knockback.',
  mark: 'Marks the target: they become visible, cannot hide, and take extra damage from card attacks while the mark lasts.',
  'summon-spire': 'Creates a structure at the caster’s position. While active it heals the owner nearby, guards the owner in a slightly wider aura, and can damage the opponent each tick. A scaffold instead collapses and heals its owner if any other structure already stands.',
  'regen-cut': 'Reduces how much Energy the target regenerates on each tick, by the listed percentage for a duration.',
  conceal: 'Hides the caster from cards that need line of sight to target them. A marked fighter cannot hide, so conceal fails while marked.',
  turret: 'Deploys a structure in front of the caster. Each tick the opponent is within range it shoots them. It can burst after a set number of shots, and damaged turrets can return counterfire.',
  slow: "Reduces the target's movement speed by the listed percentage for a duration.",
  weaken: "Reduces the damage the target deals by the listed percentage for a duration.",
  interrupt: "Stops the opponent's cards due on the following ticks for the listed duration. A stopped card puts its caster into paradox.",
  generate: 'Grants resources on each of the listed ticks. Per-level amounts are multiplied by card level and by the number of ticks.',
  transmute: 'Converts one resource into another at one for one, limited by the source supply and the destination’s room. Repeats each tick for the duration.',
  reflect: 'While active, the listed percentage of damage the caster takes is dealt back to the attacker.',
  'destroy-terrain': 'Removes solid terrain around the blast point. Destroyed terrain is permanent and also collapses enemy structures caught in the blast.',
  cripple: "With the listed chance, disables one of the opponent's cards for the rest of the battle.",
  sinkhole: 'Opens a full-height shaft under where the target is heading. The target falls into the shaft and takes falling damage unless protected, such as by a void ward.',
  retarget: "With the listed chance, redirects an opponent's long-range card (over 30u range) that is already in flight so it acts on its own caster instead. It also marks and reveals the opponent for 20 ticks with +40% damage taken from card attacks.",
  'harvest-chroma': "Extracts Chroma from Chroma-bearing terrain in a radius and adds it to the caster's Chroma pool, unless Chroma gain is suppressed there.",
  'build-bridge': 'Creates a solid bridge from the caster toward the opponent, with the listed length and width.',
  'build-structure': 'Creates a solid structure at the target point with the listed width and height.',
  'raise-terrain': 'Structure creation that catches: a stone platform is laid in the space directly under the target’s feet. A fighter standing on ground is unaffected; one falling over nothing lands on it and takes the damage of its whole fall.',
  'shift-terrain': 'Mass movement: the ground under the target sinks by the listed depth along a scar. What sinks below the arena is lost, so a thin tile is opened through and a fighter standing there falls.',
  'anti-chroma-field': 'Creates a field that suppresses Chroma gain inside its radius for a duration and drains 1 ambient Chroma each tick.',
  invulnerable: 'The caster cannot take damage for the duration.',
  'void-ward': 'The caster ignores falling damage and may walk across voids for the duration.',
  'max-health-cut': 'Lowers the target’s maximum health for the rest of the battle, and pulls current health down to the new maximum.',
  'heal-cut': 'Reduces how much health the target receives from healing for the listed duration.',
  'health-scale': 'Adds damage equal to a share of the target’s current health at the moment the blow lands.',

  // Effect qualifiers
  'over-ticks': 'The strike hits immediately, then repeats for the listed number of following ticks, each time for the same damage.',
  radius: 'Radius is measured in world units (about metres) around the target or blast point.',
  targeting: 'Targeting says what the effect aims at: the opposing fighter, or the closest hostile entity, which may be a turret standing in the way.',
  destruction: 'Bonus damage scales with how much terrain and Mass has been permanently destroyed during the battle by the caster’s side.',
  'tick-duration': 'The effect lasts for the listed number of ticks (eight ticks per second while playing).',

  // Entry terms
  entry: 'An entry effect is never placed on the timeline. Before the first tick of every duel it reshapes the arena on its fighter’s side, building a great deal and able to build ground out over the sky around the tile. On a match bench it is kept from duel to duel until it leaves the bench.',
  'on-entry': 'A card that resolves on entry is put on the timeline at the first tick by the engine, before anything a player places, and is never placed itself. Its costs are paid and its effects happen there: it may be an on-entry passive, cast or construct, and it may be used up for the duel or lost from the bench for the match.',

  // Passive terms
  movement: 'How a passive fighter moves without being given a card: approach, retreat, orbit, spiral, hold position, or patrol fixed waypoints.',
  'preferred-range': 'Preferred range is the distance the movement tries to keep from the opponent, in world units.',
  'paradox-movement': 'While in paradox, this passive switches the fighter to this movement mode instead.',
  upkeep: 'Health paid each tick while the fighter is in paradox under this passive.',
  'paradox-speed': 'Extra movement speed while the fighter is in paradox under this passive.',
  'max-health': 'Permanently raises the fighter’s maximum health while this passive is active.',
  'max-energy': 'Permanently raises the fighter’s maximum Energy while this passive is active.',
  'damage-bonus': 'Raises the damage the fighter’s cards deal while this passive is active.',
  'teleport-reaction': 'When the opposing fighter teleports into range, the fighter pushes them, deals minor damage, and interrupts their cards for a short time.',
  absorb: 'When hit, the damage is converted into destruction of ambient Chroma or of nearby terrain Mass instead of reducing health. The listed chance is its base; it rises toward certainty while the arena is mostly intact and fades as the arena is destroyed, stopping once half of it is gone.',
  'free-check-play': 'While in check, the fighter may place one extra card once per battle that does not need to answer the check.',
  'wrap-around': 'Crossing an arena edge carries the fighter to the opposite edge.',
  'stalemate-gamble': 'When a stalemate is decided on health, this fighter’s health counts as higher by the listed share multiplied by how much of the arena has been permanently destroyed, which can overturn a narrow health deficit.',

  // Signature mechanics
  vulnerability: 'Vulnerability is an exposed-health pool in health points, built by scans and reports: a scan adds 10% of the target\'s current health. An exploit strike deals a share of the pool as damage. It lasts until the battle ends.',
  'paradox-exposure': 'Paradox exposure grows by 10 on every paradox trigger and persists for the rest of the battle. Paradox strikes deal a share of it as damage.',
  key: 'Key starts at 0. Corrupt adds 10; 50+ triggers chroma transfer or a CorruptTreeEntity; 70+ (except Key and the trees) counts as destroyed; 100+ can feed the Tree of Eyes revival.',
  entropy: 'Entropy resistance is a whole percentage, 0 to 30. Each structure or enemy destroyed adds 3. Systemic Collapse deals twice the resistance as a percentage of the target\'s maximum health.',
  flaw: 'Flaw percentage equals the target\'s vulnerability pool. Flaw strikes reduce current health to the unexposed health: health minus vulnerability.',
  momentum: 'Momentum is the fighter\'s actual movement speed this tick, including speed buffs and inertia.',
  accuracy: 'Base hit chance is 100%. Accuracy modifiers lower it (misses) or offset penalties; successful hits roll deterministically from the timeline.',
  'success-chance': 'Abilities normally succeed 100% of the time. Success-chance penalties (markers, barren zones) make their resolution roll for failure.',
  'intactness': 'An entity is intact while it keeps at least 70% of its maximum health.',
  'key-black': 'Chroma shifted toward black is tracked by Key pulses; at 50+ key a chromatic entity spends its chroma upward or leaves a CorruptTreeEntity.',
  'marker-stack': 'Markers stack up to the listed cap. Their modifiers add per stack.',

  'timeline-rewind': 'Once per battle, the first paradox is rewound away, revealing the enemy who contributed to it.',
  'paradox-avoid': 'Chance to avoid entering paradox when a paradox would otherwise start.',
  advance: 'Damage bonus built by moving toward the opponent on consecutive ticks; spent on the next attack that lands.',
  unstoppable: 'Obstacles and enemy structures do not block movement.',
  anchors: 'Placed anchor structures slow and disrupt enemies and absorb damage near them.',
  recon: 'Periodic line-of-sight vulnerability scans.',
  'reality-cascade': 'Gains damage and entropy resistance whenever an enemy or structure is destroyed; backlash at the cap.',
  aura: 'A following field that weakens and decays enemies while empowering the owner.',
  mimic: 'Chance to collect non-consumable cards played and copy passives.',
  persistence: 'Survival passive that triggers at 0 health.',
  'twin-swords': 'Equipment that empowers automatic collision attacks.',
  'health-driven': 'Movement mode chosen by current health.',
  'my-own-reality': 'Checkmate immunity and bubble respawn.',
  'glitch-in-machine': 'After death, spawned entities can become clones controlled by Owle.',
  'blueprint-fragments': 'Movement trail fragments that alter vision and accuracy, with periodic reveals.',
  'esoteric-knowledge': 'Tower knowledge that boosts new towers and reduces tower-action costs.',
  'tree-of-eyes': 'Death revival through a high-key entity, with a CorruptTreeEntity left behind.',
  'paradox-art-free': 'Paradox arts cost nothing while this passive is active.',

  // Paradox burn costs
  'burn-spacing': 'Cards may only be placed on every n-th tick while burning range of motion.',
  'burn-stretch': 'The stretch of the timeline after the paradox is unplayable for the listed number of ticks.',
  'burn-gaps': 'The timeline from the paradox up to the fighter’s next committed card (up to the listed number of ticks) becomes unplayable.',
};

const RESOURCE_LABELS = {
  energy: 'Energy',
  mass: 'Mass',
  chroma: 'Chroma',
  'ambient-chroma': 'Ambient Chroma',
  soul: 'Soul',
  'chromatic-mass': 'Chromatic Mass',
};

const MOVEMENT_LABELS = {
  approach: 'Approach',
  retreat: 'Retreat',
  orbit: 'Orbit',
  'spiral-in': 'Spiral in',
  'spiral-out': 'Spiral out',
  hold: 'Hold position',
  waypoint: 'Patrol waypoints',
};

const EFFECT_LABELS = {
  damage: 'Damage',
  heal: 'Healing',
  'drain-energy': 'Drain Energy',
  'drain-mass': 'Drain Mass',
  teleport: 'Teleport',
  push: 'Push',
  mark: 'Mark',
  'summon-spire': 'Summon spire',
  'regen-cut': 'Regen cut',
  conceal: 'Conceal',
  turret: 'Turret',
  slow: 'Slow',
  weaken: 'Weaken',
  interrupt: 'Interrupt',
  generate: 'Generate',
  transmute: 'Transmute',
  reflect: 'Reflect',
  'destroy-terrain': 'Destroy terrain',
  cripple: 'Cripple',
  sinkhole: 'Sinkhole',
  retarget: 'Retarget',
  'harvest-chroma': 'Harvest Chroma',
  'build-bridge': 'Build bridge',
  'build-structure': 'Build structure',
  'raise-terrain': 'Catch platform',
  'shift-terrain': 'Ground shift',
  'anti-chroma-field': 'Anti-Chroma field',
  invulnerable: 'Invulnerable',
  'void-ward': 'Void ward',
  'max-health-cut': 'Max health cut',
  'heal-cut': 'Healing cut',
  field: 'Field',
  'reality-patch': 'Reality patch',
  construct: 'Construct',
  'paradox-strike': 'Paradox strike',
  'vulnerability-strike': 'Vulnerability strike',
  'flaw-strike': 'Flaw strike',
  'vulnerability-scan': 'Vulnerability scan',
  'add-marker': 'Marker',
  lockdown: 'Lockdown',
  'speed-damage': 'Momentum damage',
  'teleport-random': 'Random teleport',
  'key-increment': 'Key pulse',
  'key-halve': 'Halve key',
  'prune-mark': 'Timeline prune',
  'copy-passives': 'Copy passives',
  'card-hook': 'Match hook',
  'resistance-damage': 'Entropy collapse',
  'max-cut-strike': 'Max-health burst',
  unyielding: 'Unyielding',
  analyze: 'Analyze weakness',
  'tower-shuffle': 'Tower shuffle',
  'recall-shards': 'Recall shards',
};

function seg(text) {
  return String(text);
}

function helpTerm(text, term) {
  return { text: String(text), term };
}

/** Concatenate chunks into one value phrase without separators. */
function phrase(...chunks) {
  const out = [];
  for (const chunk of chunks) {
    if (chunk === null || chunk === undefined || chunk === '') continue;
    if (Array.isArray(chunk)) {
      out.push(...chunk);
    } else if (typeof chunk === 'string') {
      out.push({ text: chunk });
    } else {
      out.push(chunk);
    }
  }
  return out;
}

function joinParts(parts) {
  const out = [];
  for (const part of parts) {
    if (part === null || part === undefined || part === '') continue;
    if (out.length > 0) out.push({ text: ' · ' });
    if (Array.isArray(part)) {
      for (const item of part) out.push(typeof item === 'string' ? { text: item } : item);
    } else if (typeof part === 'string') {
      out.push({ text: part });
    } else {
      out.push(part);
    }
  }
  return out;
}

function formatPercent(permille) {
  const value = Number(permille) / 10;
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

function formatNumber(value) {
  return String(Number.isFinite(Number(value)) ? Number(value) : 0);
}

function ticksText(ticks, term = 'tick-duration') {
  const n = Number(ticks) || 0;
  return helpTerm(`${n} ${n === 1 ? 'tick' : 'ticks'}`, term);
}

function rangeText(rangeUnits) {
  return helpTerm(`range ${rangeUnits ?? 30}u`, 'range');
}

function radiusText(radiusUnits) {
  return helpTerm(`${formatNumber(radiusUnits)}u radius`, 'radius');
}

function delayPart(effect) {
  if (effect.afterTicks === undefined || effect.afterTicks === null || effect.afterTicks <= 0) return null;
  const n = effect.afterTicks;
  return helpTerm(`after ${n} ${n === 1 ? 'tick' : 'ticks'}`, 'after');
}

function movementValue(mode) {
  if (!mode) return [];
  const label = MOVEMENT_LABELS[mode.kind] ?? mode.kind;
  const parts = [seg(label)];
  if (mode.kind !== 'hold' && mode.kind !== 'waypoint' && mode.preferredRangeUnits !== undefined) {
    parts.push(helpTerm(`preferred range ${formatNumber(mode.preferredRangeUnits)}u`, 'preferred-range'));
  }
  return joinParts(parts);
}

function teleportToLabel(to) {
  switch (to) {
    case 'behind-target':
      return 'behind the target';
    case 'away-from-target':
      return 'away from the target';
    case 'toward-target':
      return 'toward the target';
    case 'with-movement':
      return "along the caster's current movement";
    default:
      return String(to ?? 'relative to the target');
  }
}

function requirementText(requirement) {
  switch (requirement.kind) {
    case 'marker':
      return `${requirement.stacks} active ${requirement.name} marker stack${requirement.stacks === 1 ? '' : 's'} on ${requirement.on === 'self' ? 'the caster' : 'the target'}`;
    case 'own-field':
      return `${requirement.count} active ${requirement.tag} field${requirement.count === 1 ? '' : 's'}`;
    case 'own-construct':
      return `${requirement.count} active ${requirement.tag} structure${requirement.count === 1 ? '' : 's'}`;
    case 'max-health':
      return `caster at or below ${formatPercent(requirement.permille)} health`;
    case 'target-max-health-cut':
      return `target has lost at least ${formatPercent(requirement.permille)} maximum health`;
    case 'dash-count':
      return `${requirement.count} dash${requirement.count === 1 ? '' : 'es'} used this battle`;
    case 'own-bubble':
      return `${requirement.count} active Reality Bubble${requirement.count === 1 ? '' : 's'}`;
    case 'energy':
      return `${requirement.minimum} Energy available`;
    case 'last-tick':
      return 'played on the last timestep';
    default:
      return requirement.kind.replace(/-/g, ' ');
  }
}

/** Format one battle effect at the given display level. */
function describeEffect(effect, level, color, weakStrength = 1000) {
  const kind = effect.kind;
  const label = EFFECT_LABELS[kind] ?? kind.replace(/-/g, ' ');
  const parts = [];
  switch (kind) {
    case 'damage': {
      const raw = Number(effect.amount) * level;
      const amount = weakStrength < 1000 ? Math.floor((raw * weakStrength) / 1000) : raw;
      parts.push(seg(`${formatNumber(amount)} damage${weakStrength < 1000 ? ` (at ${formatPercent(weakStrength)} weakened strength)` : ''}`));
      if (effect.overTicks !== undefined && effect.overTicks > 0) {
        parts.push(helpTerm(`hits again for the next ${effect.overTicks} ${effect.overTicks === 1 ? 'tick' : 'ticks'}`, 'over-ticks'));
      }
      if (effect.radiusUnits !== undefined) parts.push(radiusText(effect.radiusUnits));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      if (effect.targeting === 'closest') parts.push(helpTerm('targets the closest hostile entity, including turrets', 'targeting'));
      if (effect.destructionScalePermille !== undefined) {
        parts.push(helpTerm(`+${formatPercent(effect.destructionScalePermille)} of permanently destroyed cells as damage`, 'destruction'));
      }
      if (effect.healthPermille !== undefined) {
        parts.push(helpTerm(`+${formatPercent(effect.healthPermille)} of the target's current health as damage`, 'health-scale'));
      }
      if (effect.maxHealthCutPermille) {
        parts.push(seg(`cuts maximum health by ${formatPercent(effect.maxHealthCutPermille)}${effect.maxHealthCutVsConstructsPermille ? ` (${formatPercent(effect.maxHealthCutVsConstructsPermille)} against structures)` : ''}`));
      }
      if (effect.vsConstructsPermille) {
        parts.push(seg(`deals ${formatPercent(effect.vsConstructsPermille)} damage to structures`));
      }
      if (effect.markerDamagePerLevel || effect.markerFlatDamagePerStack) {
        parts.push(seg(`extra damage per marker stack${effect.consumeMarker ? `, consuming ${effect.consumeMarker}` : ''}`));
      }
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'heal': {
      const raw = Number(effect.amount) * level;
      const amount = weakStrength < 1000 ? Math.floor((raw * weakStrength) / 1000) : raw;
      parts.push(seg(`${formatNumber(amount)} health to the caster${weakStrength < 1000 ? ` (at ${formatPercent(weakStrength)} weakened strength)` : ''}`));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'drain-energy': {
      parts.push(seg(`drains ${formatPercent(effect.permille)} of the target's current Energy`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'drain-mass': {
      parts.push(seg(`destroys ${formatPercent(effect.permille)} of the target's current Mass`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'teleport': {
      parts.push(seg(`moves the caster ${formatNumber(effect.distanceUnits)}u ${teleportToLabel(effect.to)}`));
      parts.push(seg(effect.path === 'ground' ? 'ground dash, must land on walkable ground' : 'crosses terrain'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'push': {
      parts.push(seg(`pushes the target ${formatNumber(effect.distanceUnits)}u away`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'mark': {
      parts.push(phrase('marks the target for ', ticksText(effect.ticks)));
      parts.push(seg(`+${formatPercent(effect.damageBonusPermille)} damage taken from card attacks`));
      parts.push(seg('reveals the target'));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'summon-spire': {
      parts.push(phrase('creates a spire at the caster for ', ticksText(effect.lifetimeTicks)));
      parts.push(seg(`heals the owner ${formatNumber(Number(effect.healPerTick) * level)} health per tick while within ${formatNumber(effect.radiusUnits)}u`));
      const guard = effect.guardPermille ?? (color === 'blue' ? 600 : 0);
      if (guard > 0) {
        parts.push(seg(`guards the owner for ${formatPercent(guard)} damage reduction within ${formatNumber(Number(effect.radiusUnits) + 10)}u`));
      }
      if (effect.damagePerTick) parts.push(seg(`deals ${formatNumber(effect.damagePerTick)} damage per tick to the opponent`));
      if (effect.ephemeral) {
        parts.push(seg(`scaffold: collapses and heals the owner ${formatNumber(Number(effect.deathHeal ?? 0) * level)} if another structure already stands`));
      }
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'regen-cut': {
      parts.push(seg(`reduces the target's Energy regeneration by ${formatPercent(effect.permille)}`));
      parts.push(phrase('for ', ticksText(effect.ticks)));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'conceal': {
      parts.push(phrase('hides the caster for ', ticksText(effect.ticks)));
      parts.push(seg('fails while the caster is marked'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'turret': {
      const health = Number(effect.healthPerLevel ?? 20) * level;
      const damage = Number(effect.damagePerLevel) * level;
      parts.push(seg(`deploys a turret with ${formatNumber(health)} health and ${formatNumber(damage)} damage per shot`));
      parts.push(phrase(`range ${formatNumber(effect.rangeUnits)}u for `, ticksText(effect.lifetimeTicks)));
      const deploy = effect.deployDistanceUnits ?? 10;
      parts.push(seg(`stands ${formatNumber(deploy)}u in front of the caster`));
      if (effect.hitsBeforeBurst && effect.hitsBeforeBurst > 0) {
        const burst = Number(effect.burstDamagePerLevel ?? 0) * level;
        parts.push(seg(`bursts on its ${effect.hitsBeforeBurst}th shot for ${formatNumber(burst)} damage within ${formatNumber(effect.burstRadiusUnits ?? 0)}u`));
      }
      if (effect.counterfireDamagePerLevel) {
        parts.push(seg(`deals ${formatNumber(Number(effect.counterfireDamagePerLevel) * level)} counterfire damage when hit`));
      }
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'slow': {
      parts.push(seg(`reduces the target's movement speed by ${formatPercent(effect.permille)}`));
      parts.push(phrase('for ', ticksText(effect.ticks)));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'weaken': {
      parts.push(seg(`reduces the target's damage dealt by ${formatPercent(effect.permille)}`));
      parts.push(phrase('for ', ticksText(effect.ticks)));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'interrupt': {
      parts.push(phrase("stops the opponent's cards due for the next ", ticksText(effect.ticks)));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'generate': {
      const gains = [];
      if (effect.energyPerLevel) gains.push(`${formatNumber(effect.energyPerLevel * level)} Energy`);
      if (effect.massPerLevel) gains.push(`${formatNumber(effect.massPerLevel * level)} Mass`);
      if (effect.soulPerLevel) gains.push(`${formatNumber(effect.soulPerLevel * level)} Soul`);
      if (effect.chromaticMassPerLevel) gains.push(`${formatNumber(effect.chromaticMassPerLevel * level)} Chromatic Mass`);
      if (effect.ambientChromaPerLevel) gains.push(`${formatNumber(effect.ambientChromaPerLevel * level)} ambient Chroma`);
      parts.push(phrase(`gains ${gains.length > 0 ? gains.join(', ') : 'nothing'} per tick for `, ticksText(effect.ticks)));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'transmute': {
      const from = RESOURCE_LABELS[effect.from] ?? effect.from;
      const to = RESOURCE_LABELS[effect.to] ?? effect.to;
      parts.push(seg(`converts up to ${formatNumber(Number(effect.amountPerLevel) * level)} ${from} into ${to} per tick`));
      parts.push(phrase('one for one, for ', ticksText(effect.ticks)));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'reflect': {
      parts.push(seg(`reflects ${formatPercent(effect.permille)} of damage taken back to the attacker`));
      parts.push(phrase('for ', ticksText(effect.ticks)));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'destroy-terrain': {
      if (effect.randomCells !== undefined) {
        parts.push(phrase(`removes up to ${effect.randomCells} scattered terrain cells within `, radiusText(effect.radiusUnits)));
      } else {
        parts.push(phrase('removes solid terrain within ', radiusText(effect.radiusUnits)));
      }
      if (effect.barrier) parts.push(seg('opens a breach between caster and target without swallowing the target’s footing'));
      else parts.push(seg('the blast opens in front of the target, toward the caster'));
      parts.push(seg('also collapses enemy structures in the blast'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'cripple': {
      parts.push(seg(`with ${formatPercent(effect.chancePermille)} chance, disables one of the opponent's cards for the rest of the battle`));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'sinkhole': {
      parts.push(seg(`opens a full-height shaft under where the target is heading, radius ${formatNumber(effect.radiusUnits)}u`));
      parts.push(seg('the target falls in and takes falling damage unless protected'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'retarget': {
      parts.push(seg(`with ${formatPercent(effect.chancePermille)} chance, redirects an opponent's long-range (over 30u) card in flight back onto its own caster`));
      parts.push(seg('also marks the opponent for 20 ticks (+40% damage taken from card attacks) and reveals them'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'harvest-chroma': {
      parts.push(seg(`extracts up to ${formatNumber(effect.amount)} Chroma from Chroma-bearing terrain within ${formatNumber(effect.radiusUnits)}u`));
      parts.push(seg('adds it to the caster’s Chroma pool unless gain is suppressed'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'build-bridge': {
      parts.push(seg(`builds a solid bridge ${formatNumber(effect.lengthUnits)}u long and ${formatNumber(effect.widthUnits)}u wide from the caster toward the opponent`));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'raise-terrain':
      parts.push(seg(`lays a stone platform ${formatNumber(effect.widthUnits ?? 5)}u wide and ${formatNumber(effect.depthUnits ?? 2)} layers thick directly under the target, wherever it is`));
      break;
    case 'shift-terrain':
      parts.push(seg(`sinks the ground ${formatNumber(effect.lengthUnits ?? 9)}u along and ${formatNumber(effect.widthUnits ?? 5)}u across under the target by ${formatNumber(effect.depthUnits ?? 4)} layers`));
      break;
    case 'build-structure': {
      parts.push(seg(`builds a solid structure ${formatNumber(effect.widthUnits)}u wide and ${formatNumber(effect.heightUnits)}u tall at the target point`));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'anti-chroma-field': {
      parts.push(seg(`creates a field of radius ${formatNumber(effect.radiusUnits)}u that suppresses Chroma gain`));
      parts.push(phrase('for ', ticksText(effect.ticks)));
      parts.push(seg('and drains 1 ambient Chroma per tick'));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'invulnerable': {
      parts.push(phrase('the caster takes no damage for ', ticksText(effect.ticks)));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'void-ward': {
      parts.push(phrase('the caster ignores falling damage and can walk over voids for ', ticksText(effect.ticks)));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'max-health-cut': {
      parts.push(seg(`cuts the target's maximum health by ${formatPercent(effect.permille)} for the rest of the battle`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'heal-cut': {
      parts.push(seg(`reduces healing the target receives by ${formatPercent(effect.permille)}`));
      parts.push(phrase('for ', ticksText(effect.ticks)));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'field': {
      const f = effect.field;
      const bits = [];
      bits.push(`field of radius ${formatNumber(f.radiusUnits)}u${f.radiusToUnits ? ` expanding to ${formatNumber(f.radiusToUnits)}u over ${f.expandTicks ?? 0} ticks` : ''}`);
      bits.push(f.permanent ? 'permanent' : `${f.ticks} ticks`);
      if (f.slowPermille) bits.push(`${formatPercent(f.slowPermille)} slow`);
      if (f.weakenPermille) bits.push(`${formatPercent(f.weakenPermille)} weaken`);
      if (f.backfirePermille) bits.push(`${formatPercent(f.backfirePermille)} backfire`);
      if (f.antiHealPermille) bits.push(`${formatPercent(f.antiHealPermille)} healing cut`);
      if (f.damageOnEnterPerLevel) bits.push(`${formatNumber(f.damageOnEnterPerLevel * level)} damage on entry`);
      if (f.damagePerTickPerLevel) bits.push(`${formatNumber(f.damagePerTickPerLevel * level)} damage per tick`);
      if (f.healOwnerPerTickPerLevel) bits.push(`heals owner ${formatNumber(f.healOwnerPerTickPerLevel * level)} per tick`);
      if (f.collapsePerInsideTickPerLevel) bits.push(`on collapse deals ${formatNumber(f.collapsePerInsideTickPerLevel * level)} per tick spent inside`);
      if (f.collapseDamagePerLevel) bits.push(`collapse burst ${formatNumber(f.collapseDamagePerLevel * level)}`);
      if (f.structureDecayPerTickPermille) bits.push(`structures lose ${formatPercent(f.structureDecayPerTickPermille)} per tick`);
      if (f.damageStructuresOnCreate) bits.push('destroys hostile structures on creation');
      if (f.claimStructuresPermille) bits.push(`claims structures (+${formatPercent(f.claimStructuresPermille)} health)`);
      if (f.healOwnerPerStructurePerLevel) bits.push(`heals owner ${formatNumber(f.healOwnerPerStructurePerLevel * level)} per structure destroyed`);
      if (f.blocksBuilding) bits.push('no building inside');
      if (f.blocksEnemyAbilities) bits.push('enemy abilities disabled inside (basic attacks still work)');
      if (f.healBlockAll) bits.push('all healing blocked');
      if (f.ownerAccuracyBonusInside) bits.push(`owner +${formatPercent(f.ownerAccuracyBonusInside)} accuracy inside`);
      if (f.ownerDamageBonusInside) bits.push(`owner +${formatPercent(f.ownerDamageBonusInside)} damage inside`);
      if (f.exitDamagePerLevel) bits.push(`owner takes ${formatNumber(f.exitDamagePerLevel * level)} on leaving`);
      if (f.warpVisionMinUnits !== undefined) bits.push(`enemy vision warped: can only see beyond ${f.warpVisionMaxUnits}u or within ${f.warpVisionMinUnits}u`);
      if (f.destroyBurstDamage) bits.push(`destroying any entity bursts ${f.destroyBurstDamage} damage`);
      if (f.affectsOwner) bits.push('also affects the caster');
      parts.push(seg(bits.join('; ')));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'reality-patch': {
      parts.push(seg(`imposes a random distortion in a ${formatNumber(effect.radiusUnits)}u area for up to 3 ticks`));
      parts.push(seg('gravity flip: 40 damage on entry; time stutter: 25% speed and 25% ability success; perception shift: 50% backfire for 2 ticks'));
      parts.push(seg(`${formatPercent(effect.selfHarmChancePermille ?? 150)} chance Echo is caught for ${formatNumber(Number(effect.selfHarmPerLevel ?? 8) * level)} damage`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'construct': {
      const c = effect.construct;
      const bits = [];
      bits.push(`${c.tag} with ${formatNumber(c.healthFlat ?? Number(c.healthPerLevel) * level)} health`);
      if (c.resistancePermille) bits.push(`${formatPercent(c.resistancePermille)} resistance`);
      if (c.radiusUnits !== undefined) bits.push(`radius ${formatNumber(c.radiusUnits)}u`);
      if (c.count && c.count > 1) bits.push(`${c.count} copies in a ring of ${formatNumber(c.ringRadiusUnits ?? 0)}u`);
      if (c.lifetimeTicks) bits.push(`lifetime ${c.lifetimeTicks} ticks`);
      if (c.regenPerTick) bits.push(`regenerates ${formatNumber(c.regenPerTick * level)} per tick`);
      if (c.growthPermillePerTick) bits.push(`grows ${formatPercent(c.growthPermillePerTick)} of its initial health per tick`);
      if (c.energyPerTick) bits.push(`gives owner ${formatNumber(c.energyPerTick * level)} energy per tick`);
      if (c.chromaPerTick) bits.push(`generates ${formatNumber(c.chromaPerTick * level)} chroma per tick and emits 20% to nearby allies`);
      if (c.healOwnerPerTick) bits.push(`heals owner ${formatNumber(c.healOwnerPerTick * level)} per tick within ${formatNumber(c.healOwnerRadiusUnits ?? 15)}u`);
      if (c.pulse) bits.push(`pulses ${formatNumber(c.pulse.damagePerLevel * level)} damage within ${formatNumber(c.pulse.radiusUnits)}u every ${c.pulse.everyTicks} ticks`);
      if (c.cannon) bits.push(`cannon deals ${formatNumber(c.cannon.damagePerLevel * level)} within ${formatNumber(c.cannon.rangeUnits)}u every ${c.cannon.everyTicks} ticks`);
      if (c.turrets) bits.push(`${c.turrets.count} automatic turrets dealing ${formatNumber(c.turrets.damagePerLevel * level)} within ${formatNumber(c.turrets.rangeUnits)}u`);
      if (c.contact) bits.push(`contact deals ${formatNumber(c.contact.damagePerLevel * level)} within ${formatNumber(c.contact.radiusUnits)}u`);
      if (c.evolveOnDamage) bits.push(`on damage +${formatPercent(c.evolveOnDamage.maxHealthPermille)} max health and +${formatPercent(c.evolveOnDamage.resistancePermille)} resistance`);
      if (c.energyOnDamagePermille) bits.push(`converts ${formatPercent(c.energyOnDamagePermille)} of damage taken into owner energy`);
      if (c.mobile) bits.push(`mobile at ${formatPercent(c.moveSpeedPermille ?? 500)} speed`);
      if (c.portalTower) bits.push('Portal Tower: warm chroma makes it a charging Sword tower (half health, heals owner 10% on death); cool chroma makes it a +50% health Shield tower that heals the nearest Sword tower');
      if (c.realityBubble) bits.push('Reality Bubble: absorbs attacks on the owner while intact (>=70%); intact bubbles may teleport the owner, then repair and expand or spawn a half-size bubble');
      if (c.linkedOwner) bits.push('damage to the construct also damages its owner');
      if (c.boostFriendly) bits.push(`friendly structures within ${formatNumber(c.boostFriendly.radiusUnits)}u gain +${formatPercent(c.boostFriendly.damagePermille)} damage and +${formatPercent(c.boostFriendly.healthPermille)} health effect`);
      if (c.trap) bits.push('SystemWindow: 1 health; if the owner holds more than 3 cards one is stored and played for free when the window is destroyed');
      if (c.onlyIfOwnerOutside) bits.push('only created when the owner is not already inside a bubble');
      parts.push(seg(bits.filter(Boolean).join('; ')));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'paradox-strike': {
      parts.push(seg(`deals ${formatPercent(effect.exposurePermille)} of the target's paradox exposure as damage`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'vulnerability-strike': {
      parts.push(seg(`deals ${formatPercent(effect.poolPermille)} of the target's vulnerability pool as damage`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'flaw-strike': {
      parts.push(seg('reduces the target\'s health to its unexposed health (health minus vulnerability)'));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'vulnerability-scan': {
      parts.push(seg(`adds ${formatPercent(effect.healthPermille)} of the target's current health to its vulnerability pool`));
      parts.push(seg(`Lyra's damage rises by ${formatPercent(effect.damageBonusPermille)}`));
      parts.push(phrase('creates a Vulnerability Report hook for ', ticksText(effect.reportTicks)));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'add-marker': {
      parts.push(seg(`adds ${effect.stacks} ${effect.name} stack${effect.stacks === 1 ? '' : 's'}${effect.maxStacks ? ` (max ${effect.maxStacks})` : ''}`));
      if (effect.ticks) parts.push(phrase('for ', ticksText(effect.ticks)));
      if (effect.damageTakenBonusPermille) parts.push(seg(`+${formatPercent(effect.damageTakenBonusPermille)} damage taken per stack`));
      if (effect.successPenaltyPermille) parts.push(seg(`-${formatPercent(effect.successPenaltyPermille)} ability success per stack`));
      if (effect.doubleChancePermille) parts.push(seg(`${formatPercent(effect.doubleChancePermille)} chance attacks against the target deal double damage`));
      if (effect.reveal) parts.push(seg('reveals the target'));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'lockdown': {
      parts.push(seg(`${effect.onSelf ? 'locks the caster' : 'locks the target'} in place and stops their cards for ${effect.ticks} timesteps`));
      if (effect.chancePermille !== undefined && effect.chancePermille < 1000) {
        let chance = effect.chancePermille;
        if (effect.perFieldTag) chance += (effect.perFieldPermille ?? 0) * 0;
        parts.push(seg(`${formatPercent(effect.chancePermille)} base chance${effect.perFieldTag ? `, +${formatPercent(effect.perFieldPermille ?? 0)} per active ${effect.perFieldTag}` : ''}, up to ${formatPercent(effect.maxChancePermille ?? 1000)}`));
      }
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'speed-damage': {
      parts.push(seg(`deals ${formatPercent(effect.multiplierPermille)} of the ${effect.from === 'target' ? 'target' : "caster"}'s current momentum as damage`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'teleport-random': {
      parts.push(seg(`blinks the caster to a random safe point within ${formatNumber(effect.radiusUnits)}u`));
      if (effect.requireLineOfSight) parts.push(seg('in line of sight'));
      if (effect.outsideLineOfSight) parts.push(seg('outside enemy line of sight'));
      if (effect.awayFromOpponent) parts.push(seg('away from the opponent'));
      if (effect.hideTicks) parts.push(seg(`hidden for ${effect.hideTicks} ticks`));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      if (effect.cancelOnOwnerCard) parts.push(seg('cancelled by playing another card first'));
      break;
    }
    case 'key-increment': {
      if (effect.corrupt) {
        parts.push(seg(`Corrupt: in radius ${formatNumber(effect.radiusUnits ?? 15)}u, every fighter and construct gains +${effect.amount} key, takes damage equal to its key, and shifts chroma toward black`));
        parts.push(seg('above 50 key chroma moves to an entity above or leaves a CorruptTreeEntity (half key); above 70 key, entities other than Key and trees count as destroyed'));
      } else {
        parts.push(seg(`adds +${effect.amount} key to entities${effect.radiusUnits ? ` within ${formatNumber(effect.radiusUnits)}u` : ''}${effect.includeSelf !== false ? ' including the caster' : ''}`));
        if (effect.damageFromKey) parts.push(seg('entities take damage equal to their key'));
      }
      break;
    }
    case 'key-halve': {
      parts.push(seg(`halves the key of every fighter and construct within ${formatNumber(effect.radiusUnits ?? 15)}u, including the caster`));
      if (effect.steal) parts.push(seg('steals a random stat (health, energy or mass; structures give health or chroma) equal to the key lost from each other target'));
      break;
    }
    case 'prune-mark': {
      parts.push(seg(`marks the target as a complexity threat for ${effect.ticks} timesteps, then removes it`));
      parts.push(seg(`grants ${formatNumber(effect.energyFlat ?? effect.energyPerLevel ?? 0)} energy`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      const delay = delayPart(effect);
      if (delay) parts.push(delay);
      break;
    }
    case 'copy-passives': {
      parts.push(seg('copies the target\'s non-equipment passive cards for the rest of the battle, keeping the caster\'s own passives'));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      break;
    }
    case 'card-hook': {
      parts.push(seg(effect.label ?? effect.hook));
      if (effect.ticks) parts.push(phrase('for ', ticksText(effect.ticks)));
      break;
    }
    case 'resistance-damage': {
      parts.push(seg(`deals the caster's entropy resistance x ${formatPercent(effect.multiplierPercent)} of the target's maximum health as damage`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      break;
    }
    case 'max-cut-strike': {
      parts.push(seg(`deals the target's maximum-health cut x ${formatPercent(effect.multiplierPercent)} of its maximum health as damage`));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      break;
    }
    case 'unyielding': {
      parts.push(seg('sets the caster to exactly 1 health and makes them unyielding for the rest of the battle'));
      break;
    }
    case 'analyze': {
      parts.push(seg(`begins Analyze Weakness concentration for ${effect.ticks} timesteps: stay still, take no damage, play no other card, keep line of sight`));
      parts.push(seg('on completion destroys the target; afterwards the caster\'s Analyze Weakness instantly destroys visible enemies of the same class'));
      if (effect.rangeUnits !== undefined) parts.push(rangeText(effect.rangeUnits));
      break;
    }
    case 'tower-shuffle': {
      parts.push(seg(`shuffles chroma among all the caster's Portal Towers; towers gain +${formatPercent(effect.boostPermille)} chroma generation and +${formatPercent(Math.floor((effect.boostPermille * 200) / 300))} brightness for ${effect.boostTicks} ticks`));
      break;
    }
    case 'recall-shards': {
      parts.push(seg('pulls in every incomplete (<70%) Reality Bubble: heals Zara for the shard health, adds half the shard max to her maximum health, and damages enemies standing in the shard'));
      break;
    }
    default: {
      parts.push(seg(JSON.stringify(effect)));
      break;
    }
  }
  const requirements = [];
  if (effect.requiredMarker) {
    requirements.push(`${effect.requiredMarker.stacks} active ${effect.requiredMarker.name} stack${effect.requiredMarker.stacks === 1 ? '' : 's'} on the target`);
  }
  if (effect.requires) {
    for (const requirement of effect.requires) requirements.push(requirementText(requirement));
  }
  if (requirements.length > 0) parts.push(seg(`Requires ${requirements.join('; ')}`));
  return {
    term: kind,
    label,
    value: joinParts(parts),
  };
}

function describePassive(passive, level = 1) {
  const entries = [];
  if (passive.movement) {
    entries.push({ term: 'movement', label: 'Movement', value: movementValue(passive.movement) });
  }
  if (passive.movementInParadox) {
    entries.push({ term: 'paradox-movement', label: 'Paradox movement', value: movementValue(passive.movementInParadox) });
  }
  if (passive.upkeepHealthInParadox) {
    entries.push({
      term: 'upkeep',
      label: 'Paradox upkeep',
      value: seg(`${formatNumber(passive.upkeepHealthInParadox)} health per tick while in paradox`),
    });
  }
  if (passive.speedBonusPermilleInParadox) {
    entries.push({
      term: 'paradox-speed',
      label: 'Paradox speed',
      value: seg(`+${formatPercent(passive.speedBonusPermilleInParadox)} movement speed while in paradox`),
    });
  }
  if (passive.maxHealthBonus) {
    entries.push({ term: 'max-health', label: 'Max health', value: seg(`+${formatNumber(passive.maxHealthBonus)} maximum health`) });
  }
  if (passive.maxEnergyBonus) {
    entries.push({ term: 'max-energy', label: 'Max Energy', value: seg(`+${formatNumber(passive.maxEnergyBonus)} maximum Energy`) });
  }
  if (passive.damageBonusPermille) {
    entries.push({
      term: 'damage-bonus',
      label: 'Damage bonus',
      value: seg(`+${formatPercent(passive.damageBonusPermille)} damage`),
    });
  }
  if (passive.teleportReaction) {
    const r = passive.teleportReaction;
    entries.push({
      term: 'teleport-reaction',
      label: 'Teleport reaction',
      value: joinParts([
        seg(`${formatNumber(Number(r.damage) * level)} damage`),
        seg(`${formatNumber(r.pushUnits)}u push`),
        rangeText(r.rangeUnits),
        phrase(`interrupts `, ticksText(r.interruptTicks)),
      ]),
    });
  }
  if (passive.absorb) {
    const a = passive.absorb;
    entries.push({
      term: 'absorb',
      label: 'Absorb',
      value: seg(`${formatPercent(a.chancePermille)} base chance, rising while the arena is mostly intact, to convert damage into destruction of ${a.resource === 'chroma' ? 'ambient Chroma' : 'nearby terrain Mass'}`),
    });
  }
  if (passive.freeCheckPlay) {
    entries.push({
      term: 'free-check-play',
      label: 'Free check card',
      value: seg('may place one extra card once per battle while in check, even if it does not answer the check'),
    });
  }
  if (passive.wrapAround) {
    entries.push({
      term: 'wrap-around',
      label: 'Wrap around',
      value: seg('crossing an arena edge carries the fighter to the opposite edge'),
    });
  }
  if (passive.stalemateGamble) {
    entries.push({
      term: 'stalemate-gamble',
      label: 'Stalemate gamble',
      value: seg(`in a stalemate, health counts up to ${formatPercent(passive.stalemateGamble.chancePermille)} higher, scaled by permanent destruction`),
    });
  }
  if (passive.freeParadoxArt) {
    entries.push({ term: 'paradox-art-free', label: 'Free paradox arts', value: seg('paradox arts cost nothing to play') });
  }
  if (passive.rewindParadox) {
    entries.push({ term: 'timeline-rewind', label: 'Timeline Rewind', value: seg('once per battle, a paradox is rewound away and its enemy contributors are revealed') });
  }
  if (passive.paradoxAvoidPermille) {
    entries.push({ term: 'paradox-avoid', label: 'Paradox avoidance', value: seg(`${formatPercent(passive.paradoxAvoidPermille)} chance to avoid entering paradox`) });
  }
  if (passive.advance) {
    entries.push({ term: 'advance', label: 'Advance', value: seg(`each consecutive tick moving toward the opponent adds +${formatPercent(passive.advance.perStackPermille)} to the next attack, up to ${passive.advance.maxStacks} stacks`) });
  }
  if (passive.unstoppable) {
    entries.push({ term: 'unstoppable', label: 'Unstoppable', value: seg('obstacles and structures do not stop the fighter') });
  }
  if (passive.anchors) {
    const a = passive.anchors;
    entries.push({ term: 'anchors', label: 'Timeline anchors', value: seg(`${a.count} anchors; enemies within ${a.slowRadiusUnits}u are slowed ${formatPercent(a.slowPermille)} and enemies outside all anchor fields have -${formatPercent(a.outsideAccuracyPenaltyPermille)} accuracy; near an anchor the owner absorbs ${formatPercent(a.absorbOwnerDamagePermille)} of damage; anchors grow ${formatPercent(a.growthPermillePerTick)} per tick`) });
  }
  if (passive.recon) {
    const r = passive.recon;
    entries.push({ term: 'recon', label: 'Temporal Recon', value: seg(`every ${r.intervalTicks} ticks while out of direct combat or taking damage, a line-of-sight scan creates a Vulnerability Report: +${formatPercent(r.healthPermille)} of current health to vulnerability and +${formatPercent(r.damageBonusPermille)} Lyra damage for ${r.reportTicks} ticks`) });
  }
  if (passive.realityCascade) {
    const c = passive.realityCascade;
    entries.push({ term: 'reality-cascade', label: 'Reality Cascade', value: seg(`each destroyed enemy or structure adds +${formatPercent(c.damagePerStackPermille)} damage and +${c.resistancePointsPerStack} entropy resistance (max ${c.maxStacks} stacks, +${formatPercent(c.maxStacks * c.damagePerStackPermille)}/+${c.maxStacks * c.resistancePointsPerStack}); at the cap enemies take ${formatPercent(c.backlashPermille)} of max health as chaos backlash`) });
  }
  if (passive.aura) {
    const a = passive.aura;
    entries.push({ term: 'aura', label: 'Entropic field', value: seg(`a ${a.radiusUnits}u field follows the fighter; enemies inside heal ${formatPercent(a.antiHealPermille ?? 0)} less, structures decay ${formatPercent(a.structureDecayPerTickPermille ?? 0)} per tick, the owner gains +${formatPercent(a.ownerDamageBonusInside ?? 0)} damage, and any destroyed entity bursts ${a.destroyBurstDamage ?? 0} damage nearby`) });
  }
  if (passive.mimicChancePermille) {
    entries.push({ term: 'mimic', label: 'Mimic', value: seg(`${formatPercent(passive.mimicChancePermille)} chance to collect each non-consumable card played`) });
  }
  if (passive.persistence) {
    entries.push({ term: 'persistence', label: 'Persistence of the Lost', value: seg(`the first lethal blow instead triggers Mimic and makes Mimic 100% for ${passive.persistence.windowTicks} ticks; a second lethal blow inside that stretch lets every card be played without cost`) });
  }
  if (passive.twinSwords) {
    const t = passive.twinSwords;
    entries.push({ term: 'twin-swords', label: 'Twin Swords', value: seg(`automatic collision deals ${formatNumber(t.contactDamagePerLevel * level)} damage within ${t.contactRangeUnits}u; each sword hit adds +${formatPercent(t.perHitPermille)} damage output, up to ${t.maxStacks} stacks`) });
  }
  if (passive.healthDriven) {
    const h = passive.healthDriven;
    entries.push({ term: 'health-driven', label: 'Adventuring Experience', value: seg(`above ${formatPercent(h.aggressiveHealthPermille)} health charges the nearest hostile; at or below it retreats to ${h.retreatRangeUnits}u; collides with structures in the path`) });
  }
  if (passive.myOwnReality) {
    entries.push({ term: 'my-own-reality', label: 'My Own Reality', value: seg('cannot be checkmated while at least two intact Reality Bubbles stand; dying inside a bubble respawns Zara in another intact bubble with half maximum health') });
  }
  if (passive.glitchInMachine) {
    entries.push({ term: 'glitch-in-machine', label: 'Glitch in the Machine', value: seg(`after Owle has died, each newly spawned entity has a ${formatPercent(passive.glitchInMachine.cloneChancePermille)} chance to spawn as an Owle clone; clones keep Owle from being checkmated`) });
  }
  if (passive.blueprintFragments) {
    const b = passive.blueprintFragments;
    entries.push({ term: 'blueprint-fragments', label: 'Shattered Blueprint', value: seg(`moving leaves fragments for ${b.fragmentTicks} ticks; allies on them gain +${formatPercent(b.accuracyBonusPermille)} accuracy and enemies on them can only see beyond ${50}u or within ${5}u; every ${b.revealEvery} fragments reveals hidden enemies`) });
  }
  if (passive.esotericKnowledge) {
    const e = passive.esotericKnowledge;
    entries.push({ term: 'esoteric-knowledge', label: 'Esoteric Knowledge', value: seg(`Portal Towers raise knowledge: new towers gain +${formatPercent(e.towerHealthPermille)} health and damage and tower actions cost ${formatPercent(e.costReductionPermille)} less; Advanced Knowledge doubles both`) });
  }
  if (passive.treeOfEyes) {
    entries.push({ term: 'tree-of-eyes', label: 'Sprouting of the Tree of Eyes', value: seg('on death the body becomes a 95-key, 95-chroma CorruptTreeEntity; if an entity with 100+ key exists, Key replaces it at full (halved) health and reflexively casts Corrupt once per 10 key above 100, risking checkmate from the health cost') });
  }
  return entries;
}

function describeBurn(burn) {
  if (!burn) return [];
  const entries = [];
  switch (burn.kind) {
    case 'spacing':
      entries.push({
        term: 'burn-spacing',
        label: 'Burned range',
        value: seg(`cards may only be placed every ${burn.factor} ticks`),
      });
      break;
    case 'stretch':
      entries.push({
        term: 'burn-stretch',
        label: 'Burned range',
        value: phrase('the timeline from the paradox is unplayable for ', ticksText(burn.ticks)),
      });
      break;
    case 'gaps':
      entries.push({
        term: 'burn-gaps',
        label: 'Burned range',
        value: seg(`the timeline from the paradox until the next committed card (up to ${burn.maxTicks} ticks) is unplayable`),
      });
      break;
    default:
      break;
  }
  return entries;
}

/**
 * Turn a hand payload card into text sections and tooltip terms.
 * The returned shape is rendered by app.js; no HTML is produced here.
 */
export function describeCard(card) {
  const level = Number(card.level) || 1;
  const displayLevel = Number(card.previewLevel) || level;
  const lockedUntilLevel = card.lockedUntilLevel ?? null;
  const weakUntilLevel = card.weakUntilLevel ?? null;
  const kind = card.kind ?? (card.passiveSpec ? 'passive' : card.burn ? 'paradox-art' : 'active');
  const kindLabel = kind === 'paradox-art' ? 'Paradox art' : kind === 'passive' ? 'Passive' : kind === 'entry' ? 'Entry' : 'Active';
  const colour = card.color ?? 'red';

  const costEntries = [];
  costEntries.push({
    term: 'level',
    label: 'Level',
    value: seg(displayLevel !== level ? `${level} · effects shown at level ${displayLevel}` : `${level}`),
  });
  const energy = Number(card.energyCost) || 0;
  costEntries.push({ term: 'energy', label: 'Energy cost', value: seg(energy === 0 ? '0 (free)' : formatNumber(energy)) });
  if (card.massCost) costEntries.push({ term: 'mass', label: 'Mass cost', value: seg(formatNumber(card.massCost)) });
  if (card.soulCost) costEntries.push({ term: 'soul', label: 'Soul cost', value: seg(formatNumber(card.soulCost)) });
  if (card.chromaticMassCost) {
    costEntries.push({ term: 'chromatic-mass', label: 'Chromatic Mass cost', value: seg(formatNumber(card.chromaticMassCost)) });
  }
  if (card.ambientChromaCost) {
    costEntries.push({ term: 'ambient-chroma', label: 'Ambient Chroma cost', value: seg(formatNumber(card.ambientChromaCost)) });
  }
  const lead = Number(card.leadTicks) || 0;
  costEntries.push({ term: 'lead', label: 'Lead time', value: seg(lead === 0 ? 'instant (0 ticks)' : `${lead} ${lead === 1 ? 'tick' : 'ticks'}`) });
  costEntries.push({
    term: 'cooldown',
    label: 'Cooldown',
    value: seg(card.cooldownTicks ? `${card.cooldownTicks} ${card.cooldownTicks === 1 ? 'tick' : 'ticks'}` : 'none'),
  });
  costEntries.push({
    term: 'range',
    label: 'Range',
    value: seg(card.rangeUnits === null || card.rangeUnits === undefined ? 'no target needed' : `within ${formatNumber(card.rangeUnits)}u`),
  });
  const effects = Array.isArray(card.effectDetails) ? card.effectDetails : [];
  const hasMark = effects.some((effect) => effect && effect.kind === 'mark');
  if (card.needsVisibility) {
    costEntries.push({
      term: 'visibility',
      label: 'Line of sight',
      value: seg(
        hasMark
          ? 'target must be visible, except a mark can find a concealed target (solid terrain still blocks)'
          : 'target must be visible (solid terrain and conceal can block it)',
      ),
    });
  }
  costEntries.push({
    term: 'used-up',
    label: 'Used up',
    value: seg(card.consumable ? 'yes — can be played once per battle' : 'no — reusable after its cooldown'),
  });
  if (lockedUntilLevel !== null) {
    costEntries.push({
      term: 'locked',
      label: 'Unlocks at',
      value: seg(displayLevel === level && lockedUntilLevel > level ? `level ${lockedUntilLevel} (currently level ${level})` : `level ${lockedUntilLevel}`),
    });
  }
  if (weakUntilLevel) {
    const restored = level >= weakUntilLevel.level;
    costEntries.push({
      term: 'weakened',
      label: 'Weakened until',
      value: seg(
        restored
          ? `level ${weakUntilLevel.level} · restored to full strength`
          : `level ${weakUntilLevel.level} · damage and healing at ${formatPercent(weakUntilLevel.permille)} strength below this level`,
      ),
    });
  }

  const effectEntries = [];
  if (card.repeats) {
    const scales = Array.isArray(card.repeats.scalesPermille) ? card.repeats.scalesPermille : [];
    effectEntries.push({
      term: 'repeat',
      label: 'Repeats',
      value: seg(
        `${scales.length} ${scales.length === 1 ? 'resolution' : 'resolutions'} every ${card.repeats.everyTicks} ${card.repeats.everyTicks === 1 ? 'tick' : 'ticks'} at ${scales.map((scale) => formatPercent(scale)).join(', ')} of full strength`,
      ),
    });
  }
  const weakStrength = weakUntilLevel && displayLevel < weakUntilLevel.level ? weakUntilLevel.permille : 1000;
  for (const effect of effects) {
    effectEntries.push(describeEffect(effect, displayLevel, colour, weakStrength));
  }
  if (effectEntries.length === 0) {
    effectEntries.push({ label: 'No battle effects', value: seg('') });
  }

  const passiveEntries = card.passiveSpec ? describePassive(card.passiveSpec, displayLevel) : [];
  const burnEntries = describeBurn(card.burn);
  // An entry card reshapes the arena before the first tick and is never placed.
  const entryEntries =
    card.kind === 'entry'
      ? [
          { term: 'on-entry', label: 'On entry', value: seg(card.entry ? card.entry.description || 'Reshapes the arena before the battle starts.' : 'Resolves as its fighter enters, on the first tick, before anything can be placed. Its effects above happen then.') },
        ]
      : [];

  const sections = [];
  sections.push({ id: 'costs', title: 'Costs and prerequisites', entries: costEntries });
  sections.push({ id: 'effects', title: 'Effects', entries: effectEntries });
  if (entryEntries.length > 0) sections.push({ id: 'entry', title: 'Entry', entries: entryEntries });
  if (passiveEntries.length > 0) sections.push({ id: 'passive', title: 'Passive', entries: passiveEntries });
  if (burnEntries.length > 0) sections.push({ id: 'burn', title: 'Paradox burn', entries: burnEntries });

  return {
    name: card.name ?? card.id ?? 'Unknown card',
    colour,
    rarity: card.rarity ?? '',
    kind,
    kindLabel,
    level,
    displayLevel,
    lockedUntilLevel,
    weakUntilLevel,
    sections,
  };
}
