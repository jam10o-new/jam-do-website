/**
 * The signature actions of the sixteen named characters, written from the
 * signature sets in the EE notes. Every action is composed of the same general
 * costs and effects used by generated cards: fields, constructs, key and
 * paradox stats, markers, movement modes and passive hooks.
 *
 * Numbers that the notes give as one-off values are written so that a card at
 * mastery level (level 4) lands on the note's number: a note's 80 damage is
 * `amount: 20`, a note's 200 health is `healthPerLevel: 50`. Ticks, radii,
 * percentages and threshold stats are literal.
 *
 * A few actions reach past a single duel. Those moments record a hook for the
 * match/auction layer (Owle's auction draw, SystemWindow card storage and
 * activation, trale clone spawning, Rixus's Royal Edict, Key's trees) and keep
 * their in-duel effect where the battle can express it.
 */
const energy = (amount) => ({ kind: 'energy', amount });
const cooldown = (ticks) => ({ kind: 'cooldown', ticks });
const lost = (scope = 'duel') => ({ kind: 'lost', scope });
function move(kind, preferredRangeUnits) {
    return { kind, preferredRangeUnits };
}
function passive(options) {
    return {
        movement: options.movement,
        movementInParadox: options.movementInParadox ?? null,
        upkeepHealthInParadox: options.upkeepHealthInParadox ?? 0,
        speedBonusPermilleInParadox: options.speedBonusPermilleInParadox ?? 0,
        ...(options.maxHealthBonus === undefined ? {} : { maxHealthBonus: options.maxHealthBonus }),
        ...(options.maxEnergyBonus === undefined ? {} : { maxEnergyBonus: options.maxEnergyBonus }),
        ...(options.damageBonusPermille === undefined ? {} : { damageBonusPermille: options.damageBonusPermille }),
        ...(options.teleportReaction === undefined ? {} : { teleportReaction: options.teleportReaction }),
        ...(options.absorb === undefined ? {} : { absorb: options.absorb }),
        ...(options.freeCheckPlay ? { freeCheckPlay: true } : {}),
        ...(options.wrapAround ? { wrapAround: true } : {}),
        ...(options.stalemateGamble === undefined ? {} : { stalemateGamble: options.stalemateGamble }),
        ...(options.freeParadoxArt ? { freeParadoxArt: true } : {}),
        ...(options.paradoxAvoidPermille === undefined ? {} : { paradoxAvoidPermille: options.paradoxAvoidPermille }),
        ...(options.advance === undefined ? {} : { advance: options.advance }),
        ...(options.anchors === undefined ? {} : { anchors: options.anchors }),
        ...(options.recon === undefined ? {} : { recon: options.recon }),
        ...(options.realityCascade === undefined ? {} : { realityCascade: options.realityCascade }),
        ...(options.aura === undefined ? {} : { aura: options.aura }),
        ...(options.mimicChancePermille === undefined ? {} : { mimicChancePermille: options.mimicChancePermille }),
        ...(options.persistence === undefined ? {} : { persistence: options.persistence }),
        ...(options.twinSwords === undefined ? {} : { twinSwords: options.twinSwords }),
        ...(options.healthDriven === undefined ? {} : { healthDriven: options.healthDriven }),
        ...(options.myOwnReality ? { myOwnReality: true } : {}),
        ...(options.glitchInMachine === undefined ? {} : { glitchInMachine: options.glitchInMachine }),
        ...(options.blueprintFragments === undefined ? {} : { blueprintFragments: options.blueprintFragments }),
        ...(options.esotericKnowledge === undefined ? {} : { esotericKnowledge: options.esotericKnowledge }),
        ...(options.treeOfEyes ? { treeOfEyes: true } : {}),
        ...(options.equipment ? { equipment: true } : {}),
        ...(options.rewindParadox === undefined ? {} : { rewindParadox: options.rewindParadox }),
        ...(options.unstoppable ? { unstoppable: true } : {}),
    };
}
function sig(id, name, color, rarity, costs, effects, extra = {}) {
    return { id, name, color, rarity, approximate: false, costs, effects, repeats: null, ...extra };
}
export const SIGNATURE_ACTIONS = {
    anya: [
        // Paradox Triggered: 50% of the target's paradox exposure, a Temporal
        // Fracture Mark with a 30% double-damage chance, and scrying.
        sig('fractured-timeline-strike', 'Fractured Timeline Strike', 'purple', 'unique', [energy(25)], [
            { kind: 'paradox-strike', exposurePermille: 500, rangeUnits: 30 },
            {
                kind: 'add-marker',
                name: 'temporal-fracture',
                stacks: 1,
                maxStacks: 1,
                ticks: 30,
                doubleChancePermille: 300,
                reveal: true,
                revealMovementTicks: 3,
                rangeUnits: 30,
            },
        ], { art: true }),
        // Timeline Rewind: rewinds the first paradox away, makes paradox arts cost
        // nothing, and reveals the enemy who contributed.
        sig('timeline-rewind', 'Timeline Rewind', 'purple', 'unique', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('approach', 8),
                    movementInParadox: move('approach', 8),
                    freeParadoxArt: true,
                    rewindParadox: { scry: true },
                }),
            },
        ]),
        // Paradox Echo: expanding 15-unit temporal field, 40% slow, 25% backfire,
        // and collapse damage equal to timesteps spent inside.
        sig('paradox-echo', 'Paradox Echo', 'purple', 'unique', [energy(30), cooldown(6)], [
            {
                kind: 'field',
                field: {
                    tag: 'paradox-echo',
                    radiusUnits: 5,
                    radiusToUnits: 15,
                    expandTicks: 3,
                    ticks: 6,
                    slowPermille: 400,
                    backfirePermille: 250,
                    collapsePerInsideTickPerLevel: 1,
                },
            },
        ]),
    ],
    kael: [
        // Shockwave Assault: 80 damage in a 10-unit blast, leaves Assault Markers
        // for three ticks worth +20% damage per stack.
        sig('kael-shockwave-assault', 'Shockwave Assault', 'red', 'mastery', [energy(25), cooldown(5)], [
            { kind: 'damage', amount: 20, radiusUnits: 10, rangeUnits: 25 },
            {
                kind: 'add-marker',
                name: 'assault-marker',
                stacks: 1,
                maxStacks: 9,
                ticks: 3,
                damageTakenBonusPermille: 200,
                rangeUnits: 25,
            },
        ]),
        // Unstoppable Advance: pushes through obstacles, stacks +15% next-attack
        // damage up to five ticks of advancing, and halves paradox chance.
        sig('kael-unstoppable-advance', 'Unstoppable Advance', 'red', 'unique', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('approach', 0),
                    movementInParadox: move('approach', 0),
                    paradoxAvoidPermille: 500,
                    advance: { perStackPermille: 150, maxStacks: 5 },
                    unstoppable: true,
                }),
            },
        ]),
        // Final Reckoning: requires three Assault Marker stacks, deals 100 per
        // marked enemy plus each marker stack, clears the markers, and locks Kael
        // down for two timesteps.
        sig('kael-final-reckoning', 'Final Reckoning', 'red', 'legendary', [energy(50), cooldown(9), lost('match')], [
            {
                kind: 'damage',
                amount: 25,
                rangeUnits: 25,
                markerFlatDamagePerStack: 1,
                consumeMarker: 'assault-marker',
                requiredMarker: { name: 'assault-marker', stacks: 3 },
            },
            { kind: 'lockdown', ticks: 2, onSelf: true },
        ]),
    ],
    silas: [
        // Crystal Spire: 200 health, 50% resistance, 10 health/tick within 15
        // units, 5 energy/tick, and evolution on every enemy hit.
        sig('silas-crystal-spire', 'Crystal Spire Construction', 'blue', 'mastery', [energy(25), cooldown(6)], [
            {
                kind: 'construct',
                construct: {
                    tag: 'crystal-spire',
                    at: 'caster',
                    healthPerLevel: 50,
                    resistancePermille: 500,
                    healOwnerPerTick: 3,
                    healOwnerRadiusUnits: 15,
                    energyPerTick: 1,
                    evolveOnDamage: { maxHealthPermille: 100, resistancePermille: 50 },
                },
            },
        ]),
        // Timeline Anchor: three anchors, each a 10-unit slow field (-30% speed),
        // -25% accuracy to enemies outside, 40% damage absorption near an anchor,
        // and +5% durability per tick since placement.
        sig('silas-timeline-anchor', 'Timeline Anchor', 'blue', 'mastery', [energy(25), cooldown(8)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 22),
                    anchors: {
                        count: 3,
                        healthPerLevel: 40,
                        slowPermille: 300,
                        slowRadiusUnits: 10,
                        outsideAccuracyPenaltyPermille: 250,
                        absorbOwnerDamagePermille: 400,
                        growthPermillePerTick: 50,
                    },
                }),
            },
        ]),
        // Temporal Fortress: needs a Crystal Spire and 50 energy. 1000 health,
        // 75% resistance, 25 self-repair/tick, 20% damage-to-energy, eight crystal
        // turrets, and +40% to friendly structures within 50 units.
        sig('silas-temporal-fortress', 'Temporal Fortress', 'blue', 'legendary', [energy(55), cooldown(12)], [
            {
                kind: 'construct',
                requires: [
                    { kind: 'energy', minimum: 50 },
                    { kind: 'own-construct', tag: 'crystal-spire', count: 1 },
                ],
                construct: {
                    tag: 'temporal-fortress',
                    at: 'caster',
                    radiusUnits: 4,
                    healthPerLevel: 250,
                    resistancePermille: 750,
                    regenPerTick: 6,
                    energyOnDamagePermille: 200,
                    boostFriendly: { radiusUnits: 50, healthPermille: 400, damagePermille: 400 },
                    ringRadiusUnits: 10,
                    turrets: {
                        count: 8,
                        damagePerLevel: 1,
                        rangeUnits: 30,
                        everyTicks: 1,
                        healthPerLevel: 10,
                        radiusUnits: 2,
                    },
                },
            },
        ]),
    ],
    lyra: [
        // Shadow Strike: hides for two ticks, reappears behind the target for 150%
        // of its vulnerability pool, then relocates hidden.
        sig('lyra-shadow-strike', 'Shadow Strike', 'green', 'advanced', [energy(15), cooldown(3)], [
            { kind: 'conceal', ticks: 3 },
            { kind: 'teleport', to: 'behind-target', distanceUnits: 2, afterTicks: 2 },
            { kind: 'vulnerability-strike', poolPermille: 1500, rangeUnits: 50, afterTicks: 2 },
            {
                kind: 'teleport-random',
                radiusUnits: 30,
                hideTicks: 2,
                requireLineOfSight: true,
                afterTicks: 2,
            },
        ]),
        // Temporal Recon: periodic scans in line of sight create vulnerability
        // reports: +10% of current health as vulnerability and +1% Lyra damage.
        sig('lyra-temporal-recon', 'Temporal Recon', 'green', 'mastery', [energy(15), cooldown(4)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('retreat', 32),
                    recon: { intervalTicks: 10, healthPermille: 100, damageBonusPermille: 10, reportTicks: 10 },
                }),
            },
        ]),
        // Void Walk: a five-point pathway network (a movement card kept as a hook),
        // three-tick transmission with 30% reflection and no detection; any other
        // card cancels the transmission, and a one-tick Shadow Shield follows.
        sig('lyra-void-walk', 'Void Walk', 'green', 'unique', [energy(25), cooldown(6)], [
            { kind: 'card-hook', hook: 'temporal-pathway-network', label: 'Temporal pathway network created (5 points)', ticks: 3 },
            { kind: 'reflect', permille: 300, ticks: 3 },
            { kind: 'conceal', ticks: 4 },
            {
                kind: 'teleport-random',
                radiusUnits: 35,
                hideTicks: 2,
                requireLineOfSight: true,
                afterTicks: 3,
                cancelOnOwnerCard: true,
            },
        ]),
    ],
    zephyr: [
        // Dimensional Dash: portal behind the target for 60 damage plus 20% of the
        // target's current movement speed, then one tick of untargetability.
        sig('zephyr-dimensional-dash', 'Dimensional Dash', 'yellow', 'advanced', [energy(15), cooldown(2)], [
            { kind: 'teleport', to: 'behind-target', distanceUnits: 10, dash: true },
            { kind: 'damage', amount: 15, rangeUnits: 40 },
            { kind: 'speed-damage', multiplierPermille: 200, from: 'target', rangeUnits: 40 },
            { kind: 'conceal', ticks: 2 },
        ]),
        // Kinetic Wave: 50 damage and a 15-unit push in a line; +30% range after a
        // Dimensional Dash.
        sig('zephyr-kinetic-wave', 'Kinetic Wave', 'yellow', 'mastery', [energy(20), cooldown(3)], [
            { kind: 'damage', amount: 13, radiusUnits: 6, rangeUnits: 30, dashRangeBonusPermille: 300 },
            { kind: 'push', distanceUnits: 15, rangeUnits: 30, dashRangeBonusPermille: 300 },
        ]),
        // Higher Dimension Strike: needs two dashes, locks the target for two
        // timesteps, teleports behind it for 200% of Zephyr's movement speed, and
        // escapes outside the enemy's line of sight.
        sig('zephyr-higher-dimension-strike', 'Higher Dimension Strike', 'yellow', 'unique', [energy(25), cooldown(6)], [
            { kind: 'lockdown', ticks: 2, rangeUnits: 40, requires: [{ kind: 'dash-count', count: 2 }] },
            { kind: 'teleport', to: 'behind-target', distanceUnits: 2 },
            { kind: 'speed-damage', multiplierPermille: 2000, from: 'caster', rangeUnits: 40 },
            { kind: 'teleport-random', radiusUnits: 40, outsideLineOfSight: true },
        ]),
    ],
    mordai: [
        // Entropic Burst: a 15-unit chaos field for six ticks, 70 damage on the
        // burst, 25% of health/energy/Mass drained, +15 health/tick inside.
        sig('mordai-entropic-burst', 'Entropic Burst', 'orange', 'advanced', [energy(15), cooldown(2)], [
            {
                kind: 'field',
                field: {
                    tag: 'chaos',
                    at: 'caster',
                    radiusUnits: 15,
                    ticks: 6,
                    damageOnEnterPerLevel: 18,
                    healOwnerPerTickPerLevel: 4,
                },
            },
            { kind: 'damage', amount: 0, healthPermille: 250, rangeUnits: 15 },
            { kind: 'drain-energy', permille: 250, rangeUnits: 15 },
            { kind: 'drain-mass', permille: 250, rangeUnits: 15 },
        ]),
        // Reality Cascade: each destroyed enemy/structure adds +5% damage and +3
        // entropy resistance, up to +50%/+30%, then 10% max-health chaos backlash.
        sig('mordai-reality-cascade', 'Reality Cascade', 'orange', 'unique', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('approach', 8),
                    realityCascade: {
                        damagePerStackPermille: 50,
                        resistancePointsPerStack: 3,
                        maxStacks: 10,
                        backlashPermille: 100,
                    },
                }),
            },
        ]),
        // Systemic Collapse: needs three active chaos fields. A permanent 50-unit
        // chaotic area destroys structures, slows 50%, cuts enemy ability success
        // 40%, heals Mordai 50 per destroyed structure, and deals 200% of his
        // entropy resistance as a percentage of the target's max health.
        sig('mordai-systemic-collapse', 'Systemic Collapse', 'orange', 'legendary', [energy(55), cooldown(12), lost('match')], [
            {
                kind: 'field',
                rangeUnits: 50,
                requires: [{ kind: 'own-field', tag: 'chaos', count: 3 }],
                field: {
                    tag: 'chaos-collapse',
                    at: 'target',
                    radiusUnits: 50,
                    permanent: true,
                    ticks: 1,
                    slowPermille: 500,
                    enemySuccessPenalty: 400,
                    damageStructuresOnCreate: true,
                    healOwnerPerStructurePerLevel: 12,
                    ownerImmune: true,
                },
            },
            { kind: 'resistance-damage', multiplierPercent: 200, rangeUnits: 50 },
        ]),
    ],
    owle: [
        // Encyclopedic Recall: draw a random non-consumable auction card. The draw
        // is recorded as a match hook; the duel itself keeps the card's slot ready.
        sig('owle-encyclopedic-recall', 'Encyclopedic Recall', 'yellow', 'mastery', [energy(15), cooldown(4)], [
            {
                kind: 'card-hook',
                hook: 'draw-auction-card',
                label: 'Draw a random non-consumable auction card for this battle',
                data: { nonConsumable: 1, persistsAfterBattle: 0 },
            },
        ]),
        // Windowmaker's Trap: a 1-health SystemWindow in a random spot in line of
        // sight. With more than three cards in hand it takes a random card, and
        // activating the window later plays that card for free.
        sig('owle-windowmakers-trap', "Windowmaker's Trap", 'yellow', 'unique', [energy(20), cooldown(5)], [
            {
                kind: 'construct',
                construct: {
                    tag: 'system-window',
                    at: 'random',
                    healthFlat: 1,
                    healthPerLevel: 1,
                    radiusUnits: 1,
                    trap: true,
                    ethereal: true,
                },
            },
        ]),
        // Glitch in the Machine: after Owle has died, a newly spawned entity has a
        // 10% chance to be an Owle clone, and clone instances keep her from being
        // checkmated.
        sig('owle-glitch-in-the-machine', 'Glitch in the Machine', 'yellow', 'legendary', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 20),
                    glitchInMachine: { cloneChancePermille: 100 },
                }),
            },
        ]),
    ],
    santra: [
        // Spawn Portal Tower: 50 health, +10 chroma/tick, emitting 20% to nearby
        // allies. Warm chroma >= 30 makes it a fragile charging Sword tower
        // (death heals Santra 10%); cool chroma >= 30 makes it a +50% health
        // Shield tower that heals the nearest Sword tower 5/tick.
        sig('santra-spawn-portal-tower', 'Spawn Portal Tower', 'green', 'mastery', [energy(20), cooldown(5)], [
            {
                kind: 'construct',
                construct: {
                    tag: 'portal-tower',
                    at: 'caster',
                    radiusUnits: 2,
                    healthPerLevel: 13,
                    portalTower: true,
                    chromaPerTick: 3,
                },
            },
        ]),
        // Portal Retarget: shuffle chroma among all active towers, then +30%
        // generation and +20% brightness for five ticks.
        sig('santra-portal-retarget', 'Portal Retarget', 'green', 'advanced', [energy(15), cooldown(4)], [
            { kind: 'tower-shuffle', boostPermille: 300, boostTicks: 5 },
        ]),
        // Esoteric Knowledge: converting a tower grants knowledge: new towers get
        // +25% health and damage and tower actions cost 15% less chroma; the
        // second knowledge merges into Advanced Knowledge (30% / 50%).
        sig('santra-esoteric-knowledge', 'Esoteric Knowledge', 'green', 'unique', [energy(20)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 24),
                    esotericKnowledge: { towerHealthPermille: 250, towerDamagePermille: 250, costReductionPermille: 150 },
                }),
            },
        ]),
    ],
    terra: [
        // Twin Swords: on-contact sword damage; every sword hit adds +5% damage
        // output, up to +100%.
        sig('terra-twin-swords', 'Twin Swords of the Transmuted', 'green', 'mastery', [energy(15), cooldown(3)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('approach', 16),
                    equipment: true,
                    twinSwords: {
                        perHitPermille: 50,
                        maxStacks: 20,
                        contactDamagePerLevel: 4,
                        contactRangeUnits: 4,
                    },
                }),
            },
        ]),
        // Analyze Weakness: hold still for three timesteps, take no damage, play
        // no other card, keep line of sight, then destroy the target. The next
        // use is class-specific for the same class of enemy.
        sig('terra-analyze-weakness', 'Analyze Weakness', 'green', 'unique', [energy(20), cooldown(5)], [
            { kind: 'analyze', ticks: 3, rangeUnits: 40 },
        ]),
        // Adventuring Experience: above 30% health charge the nearest hostile and
        // collide with entities in the path; at 30% or below retreat to 20 units.
        sig('terra-adventuring-experience', 'Adventuring Experience', 'green', 'legendary', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('approach', 16),
                    healthDriven: { aggressiveHealthPermille: 300, retreatRangeUnits: 20 },
                }),
            },
        ]),
    ],
    key: [
        // Corrupt: around Key, every entity gains +10 key, takes damage equal to
        // its key, shifts chroma toward black, and above 50 key transfers chroma
        // upward or leaves a CorruptTreeEntity; above 70 key (except Key and the
        // trees) is treated as destroyed.
        sig('key-corrupt', 'Corrupt', 'orange', 'mastery', [energy(20), cooldown(3)], [
            { kind: 'key-increment', amount: 10, radiusUnits: 25, includeSelf: true, damageFromKey: true, corrupt: true },
        ]),
        // Reap What You Sow: halve key on every entity near Key, including Key,
        // and steal a random stat equal to the key lost from each other target.
        sig('key-reap-what-you-sow', 'Reap What You Sow', 'orange', 'unique', [energy(20), cooldown(5)], [
            { kind: 'key-halve', radiusUnits: 25, steal: true },
        ]),
        // Sprouting of the Tree of Eyes: on death the body becomes a 95-key,
        // 95-chroma CorruptTreeEntity, or a random entity with 100+ key is
        // replaced by Key at full (halved) health with one reflexive Corrupt per
        // 10 key above 100; the health cost can checkmate her.
        sig('key-sprouting-of-the-tree-of-eyes', 'Sprouting of the Tree of Eyes', 'orange', 'legendary', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 22),
                    treeOfEyes: true,
                }),
            },
        ]),
    ],
    trale: [
        // Mimic: a 5% chance to collect any non-consumable card played (as passive
        // cards or bench hooks), and an active copy of the nearest visible
        // entity's non-equipment passives while keeping Trale's own.
        sig('trale-mimic', 'Mimic', 'yellow', 'unique', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 20),
                    mimicChancePermille: 50,
                }),
            },
            { kind: 'copy-passives', rangeUnits: 40 },
        ]),
        // Persistence of the Lost: on reaching 0 health, instead of dying activate
        // Mimic and make Mimic's chance 100% for ten ticks; a second lethal blow
        // inside that stretch would let Trale play every card without cost (the
        // cards are marked to be destroyed at match end).
        sig('trale-persistence-of-the-lost', 'Persistence of the Lost', 'yellow', 'legendary', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 20),
                    persistence: { windowTicks: 10, mimicChancePermille: 1000 },
                }),
            },
        ]),
        // Let's Try Again!: on the last timestep while alive, record a clone that
        // starts on timestep 1: halves max health, Mimic chance and Persistence
        // effectiveness, and keeps each card with 25% probability.
        sig('trale-lets-try-again', "Let's Try Again!", 'yellow', 'legendary', [energy(35), cooldown(8), lost('match')], [
            {
                kind: 'card-hook',
                hook: 'time-clone',
                label: 'Spawn a Trale clone on the first timestep',
                requires: [{ kind: 'last-tick' }],
                data: { retainPermille: 250, maxHealthPermille: 500, mimicPermille: 500, persistencePermille: 500, spawnTick: 1 },
            },
        ]),
    ],
    rixus: [
        // Shatterforge: 90 damage and -40% durability in a 20-unit area, replaced
        // by ringed Shatterforge Walls (300 health, 30 contact damage, 5 regen),
        // with +10% construction per destroyed structure for three ticks.
        sig('rixus-shatterforge', 'Shatterforge', 'red', 'mastery', [energy(30), cooldown(6)], [
            { kind: 'damage', amount: 22, radiusUnits: 20, rangeUnits: 30, constructDurabilityCutPermille: 400 },
            {
                kind: 'construct',
                construct: {
                    tag: 'shatterforge-wall',
                    at: 'target',
                    count: 4,
                    ringRadiusUnits: 6,
                    radiusUnits: 2,
                    healthPerLevel: 75,
                    regenPerTick: 1,
                    contact: { damagePerLevel: 8, radiusUnits: 3 },
                },
            },
        ]),
        // Crucible Spire: a mobile 800-health, 60%-resistant fortress at 50% speed,
        // pulsing 60 damage every two ticks within 15 units and firing a 120-damage
        // Shatterforge Cannon every three ticks.
        sig('rixus-crucible-spire', 'Crucible Spire', 'red', 'unique', [energy(40), cooldown(10)], [
            {
                kind: 'construct',
                construct: {
                    tag: 'crucible-spire',
                    at: 'caster',
                    radiusUnits: 5,
                    healthPerLevel: 200,
                    resistancePermille: 600,
                    mobile: true,
                    moveSpeedPermille: 500,
                    pulse: { damagePerLevel: 15, radiusUnits: 15, everyTicks: 2 },
                    cannon: { damagePerLevel: 30, rangeUnits: 40, everyTicks: 3 },
                },
            },
        ]),
        // Kingdom's Edge: needs two Shatterforge Walls and a Crucible Spire. A
        // permanent 100-unit kingdom claims structures (+50% health), deals 40/tick
        // and slows 60% to enemies, hurts Rixus 150 if he leaves, and grants a
        // Royal Edict card hook that can destroy one structure in the kingdom.
        sig('rixus-kingdoms-edge', "Kingdom's Edge", 'red', 'legendary', [energy(50), cooldown(10)], [
            {
                kind: 'field',
                requires: [
                    { kind: 'own-construct', tag: 'shatterforge-wall', count: 2 },
                    { kind: 'own-construct', tag: 'crucible-spire', count: 1 },
                ],
                field: {
                    tag: 'kingdom',
                    at: 'caster',
                    radiusUnits: 100,
                    permanent: true,
                    ticks: 1,
                    claimStructuresPermille: 500,
                    damagePerTickPerLevel: 10,
                    slowPermille: 600,
                    exitDamagePerLevel: 38,
                    ownerImmune: true,
                },
            },
            {
                kind: 'card-hook',
                hook: 'grant-card',
                label: 'Royal Edict added to hand',
                data: { card: 'royal-edict', name: 'Royal Edict', destroyStructure: 1 },
            },
        ]),
    ],
    echo: [
        // Reality Patch: a 10-unit area imposes one of three random distortions
        // (gravity flip/40 damage, time stutter/25% speed for three ticks,
        // perception shift/two ticks), with a 15% chance Echo is caught for 30.
        sig('echo-reality-patch', 'Reality Patch', 'blue', 'mastery', [energy(20), cooldown(4)], [
            {
                kind: 'reality-patch',
                radiusUnits: 10,
                ticks: 3,
                rangeUnits: 30,
                selfHarmChancePermille: 150,
                selfHarmPerLevel: 8,
            },
        ]),
        // Shattered Blueprint: moving leaves glowing fragments; enemies on them
        // have warped vision (only >50 or <5 units), allies on them gain +20%
        // accuracy, and every fifth fragment creates a Master Blueprint reveal
        // card for one timestep.
        sig('echo-shattered-blueprint', 'Shattered Blueprint', 'blue', 'unique', [energy(15), cooldown(4)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 20),
                    blueprintFragments: {
                        everyTicks: 1,
                        fragmentTicks: 5,
                        accuracyBonusPermille: 200,
                        accuracyPenaltyPermille: 0,
                        revealEvery: 5,
                    },
                }),
            },
        ]),
        // True Form Projection: needs three active Reality Patches. A 30-unit True
        // Reality construct reduces every enemy in it to its unexposed health
        // (flaw = vulnerability), stuns for one timestep on a sanity check that
        // grows with active patches, and hurts Echo whenever the construct is hit.
        sig('echo-true-form-projection', 'True Form Projection', 'blue', 'legendary', [energy(45), cooldown(9)], [
            {
                kind: 'construct',
                requires: [{ kind: 'own-field', tag: 'reality-patch', count: 3 }],
                construct: {
                    tag: 'true-reality',
                    at: 'caster',
                    radiusUnits: 30,
                    healthPerLevel: 25,
                    ethereal: true,
                    linkedOwner: true,
                    lifetimeTicks: 3,
                },
            },
            { kind: 'flaw-strike', rangeUnits: 30 },
            {
                kind: 'lockdown',
                ticks: 1,
                rangeUnits: 30,
                chancePermille: 500,
                perFieldTag: 'reality-patch',
                perFieldPermille: 100,
                maxChancePermille: 900,
            },
        ]),
    ],
    vex: [
        // Null Pulse: 50% of current health and a permanent 10% max-health cut;
        // against a constructed structure damage is doubled and the cut tripled.
        sig('vex-null-pulse', 'Null Pulse', 'orange', 'mastery', [energy(30), cooldown(7)], [
            {
                kind: 'damage',
                amount: 0,
                healthPermille: 500,
                rangeUnits: 30,
                targeting: 'closest',
                vsConstructsPermille: 2000,
                maxHealthCutPermille: 100,
                maxHealthCutVsConstructsPermille: 3000,
            },
        ]),
        // Entropic Field: a 20-unit field follows Vex. Enemies heal 40% less,
        // structures decay, Vex is immune and deals +15%; any destroyed entity
        // bursts for 20 damage to nearby enemies.
        sig('vex-entropic-field', 'Entropic Field', 'orange', 'unique', [energy(15)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('approach', 16),
                    aura: {
                        tag: 'entropic-field',
                        radiusUnits: 20,
                        ticks: 1,
                        permanent: true,
                        followsOwner: true,
                        antiHealPermille: 400,
                        structureDecayPerTickPermille: 30,
                        ownerImmune: true,
                        ownerDamageBonusInside: 150,
                        destroyBurstDamage: 20,
                        destroyBurstRadiusUnits: 15,
                    },
                }),
            },
        ]),
        // Universal Futility: needs Vex at <=25% health and a target with >=75%
        // max-health cut. Deals 300% of the cut as damage, decays every structure
        // 90% over five ticks, makes healing useless for the rest of the battle,
        // and leaves Vex unyielding at exactly 1 health.
        sig('vex-universal-futility', 'Universal Futility', 'orange', 'legendary', [energy(55), cooldown(12), lost('match')], [
            {
                kind: 'max-cut-strike',
                multiplierPercent: 300,
                rangeUnits: 50,
                requires: [
                    { kind: 'max-health', permille: 250 },
                    { kind: 'target-max-health-cut', permille: 750 },
                ],
            },
            {
                kind: 'field',
                field: {
                    tag: 'universal-decay',
                    at: 'target',
                    radiusUnits: 100,
                    ticks: 5,
                    structureDecayPerTickPermille: 180,
                },
            },
            {
                kind: 'field',
                field: {
                    tag: 'universal-null',
                    at: 'target',
                    radiusUnits: 100,
                    permanent: true,
                    ticks: 1,
                    healBlockAll: true,
                },
            },
            { kind: 'unyielding' },
        ]),
    ],
    rook: [
        // Simplification Ray: 40 damage out to 50 units, +30% beyond 30, and a
        // stacking -20% critical success chance (three stacks).
        sig('rook-simplification-ray', 'Simplification Ray', 'green', 'mastery', [energy(18), cooldown(4)], [
            { kind: 'damage', amount: 10, rangeUnits: 50, farRangeUnits: 30, farBonusPermille: 300 },
            {
                kind: 'add-marker',
                name: 'simplification-ray',
                stacks: 1,
                maxStacks: 3,
                ticks: 30,
                successPenaltyPermille: 200,
                rangeUnits: 50,
            },
        ]),
        // Timeline Prune: mark for five timesteps; at the end the target is
        // removed and Rook gains 30 temporal energy.
        sig('rook-timeline-prune', 'Timeline Prune', 'green', 'unique', [energy(25), cooldown(6)], [
            { kind: 'prune-mark', ticks: 5, rangeUnits: 45, energyFlat: 30 },
        ]),
        // Barren Realms: needs 50 energy and three Simplification Ray marks. A
        // 40-unit barren zone for ten ticks destroys enemy structures, disables
        // non-basic abilities, blocks building, cuts enemy healing 80%, and gives
        // Rook +50% accuracy and +30% damage while inside.
        sig('rook-barren-realms', 'Barren Realms', 'green', 'legendary', [energy(45), cooldown(10)], [
            {
                kind: 'field',
                requires: [
                    { kind: 'energy', minimum: 50 },
                    { kind: 'marker', name: 'simplification-ray', stacks: 3, on: 'target' },
                ],
                rangeUnits: 40,
                field: {
                    tag: 'barren',
                    at: 'target',
                    radiusUnits: 40,
                    ticks: 10,
                    damageStructuresOnCreate: true,
                    blocksBuilding: true,
                    blocksEnemyAbilities: true,
                    antiHealPermille: 800,
                    ownerAccuracyBonusInside: 500,
                    ownerDamageBonusInside: 300,
                    ownerImmune: true,
                },
            },
        ]),
    ],
    zara: [
        // Reality Bubble: if outside a bubble, spawn an 8-unit shell of
        // RealityShards (40 health/level) that absorbs attacks. Intact bubbles
        // (>=70%) teleport Zara 5% each tick, repair/expand on arrival, or spawn a
        // half-size bubble.
        sig('zara-reality-bubble', 'Reality Bubble', 'yellow', 'mastery', [energy(20), cooldown(5)], [
            {
                kind: 'construct',
                construct: {
                    tag: 'reality-bubble',
                    at: 'caster',
                    radiusUnits: 8,
                    healthPerLevel: 40,
                    realityBubble: true,
                    blocksOwnerDamage: true,
                    onlyIfOwnerOutside: true,
                },
            },
        ]),
        // Come Home, Please: pull in every incomplete (<70%) bubble; merge it to
        // heal Zara for the shard health, raise her max health by half the shard
        // max, and damage enemies standing in the shard.
        sig('zara-come-home-please', 'Come Home, Please', 'yellow', 'unique', [energy(20), cooldown(5)], [
            { kind: 'recall-shards' },
        ]),
        // My Own Reality: Zara cannot be checkmated while two intact bubbles exist;
        // dying inside a bubble respawns her in another intact one with max health
        // halved.
        sig('zara-my-own-reality', 'My Own Reality', 'yellow', 'legendary', [energy(20)], [
            {
                kind: 'passive',
                passive: passive({
                    movement: move('orbit', 22),
                    myOwnReality: true,
                }),
            },
        ]),
    ],
};
