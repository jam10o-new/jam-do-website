import { UNIT, distance } from './sim.js';
import { Rng } from '../rng.js';
/**
 * Computer players for the temporal battle. They only place cards.
 *
 * Their rules of thumb are about what a card does, not about which card it
 * is, so they work for generated cards as well as for the examples:
 *
 * - answer danger first: when hurt and with an attack coming, use a card that
 *   moves the fighter, or raise a spire;
 * - then take openings: play a passive once, hide from an attack coming, mark
 *   the opponent, push them back when close;
 * - then attack with the hardest card that will land.
 *
 * Once time has stopped, a computer player looks for a card that would
 * checkmate the opponent. If there is none, it places its hardest attack on a
 * tick where the rules allow it, and if it cannot it passes.
 */
export class BattleBots {
    #cards;
    #styles;
    #archetypes;
    #rng;
    /** Ticks before a card that just failed to find a placement is tried again. */
    #retryAfter = new Map();
    /** Cards the UI has locked; the bot must not play them during this act call. */
    #locked = null;
    constructor(cards, options = {}) {
        this.#cards = cards;
        this.#styles = options.styles ?? [options.style ?? 'balanced', options.style ?? 'balanced'];
        this.#archetypes = options.archetypes ?? null;
        this.#rng = options.rng ?? new Rng(1);
    }
    /** Act for the fighter whose turn it is. `locked` cards are reserved for the player. */
    act(battle, sides = [0, 1], locked = []) {
        if (battle.over)
            return;
        const previous = this.#locked;
        this.#locked = locked.length > 0 ? new Set(locked) : previous;
        try {
            if (battle.phase === 'revision') {
                if (sides.includes(battle.turn) && !battle.inCheck(battle.turn))
                    this.#endgame(battle, battle.turn);
                return;
            }
            for (const side of sides) {
                if (battle.over || battle.inCheck(side))
                    continue;
                const me = battle.fighter(side);
                if (me.dead)
                    continue;
                if (this.#styles[side] === 'random')
                    this.#randomAct(battle, side);
                else
                    this.#actFighter(battle, side, me, battle.fighter((1 - side)));
            }
        }
        finally {
            this.#locked = previous;
        }
    }
    /** A legal placement chosen without a plan. Kept small: each placement rebuilds the timeline. */
    #randomAct(battle, side) {
        for (const card of this.#rng.shuffle(this.#held(battle, side)).slice(0, 4)) {
            let tick = battle.nextPlayable(side, battle.now + card.spec.leadTicks);
            for (let tries = 0; tick >= 0 && tries < 3; tries++) {
                if (battle.place(side, card.id, tick) === null)
                    return;
                tick = battle.nextPlayable(side, tick + 1);
            }
        }
    }
    #endgame(battle, side) {
        const check = battle.findCheck(side, this.#locked ?? undefined);
        if (check) {
            battle.place(side, check.cardId, check.tick);
            return;
        }
        // No check available: wear the opponent down with the hardest attack that
        // is still affordable. For each attack only the earliest landing ticks are
        // tried, so the work is proportional to the hand, not to the timeline.
        const attacks = this.#held(battle, side)
            .filter((card) => this.#isAttack(card))
            .sort((a, b) => this.#damageOf(b.spec) - this.#damageOf(a.spec));
        for (const card of attacks) {
            if (!this.#ready(battle, side, card) || !this.#requirementsLikelyMet(battle, side, card))
                continue;
            let tick = battle.nextPlayable(side, battle.now + card.spec.leadTicks);
            for (let tries = 0; tick >= 0 && tries < 12; tries++) {
                if (battle.affordableAt(side, card.spec, tick) && battle.place(side, card.id, tick) === null)
                    return;
                tick = battle.nextPlayable(side, tick + 1);
            }
        }
        battle.pass();
    }
    #damageOf(card) {
        return card.effects.reduce((sum, effect) => {
            switch (effect.kind) {
                case 'damage':
                    return sum + effect.amount * (1 + (effect.overTicks ?? 0)) + Math.floor(((effect.healthPermille ?? 0) * 300) / 1000);
                case 'paradox-strike':
                    return sum + Math.max(1, Math.floor((15 * effect.exposurePermille) / 500));
                case 'vulnerability-strike':
                    return sum + Math.max(1, Math.floor((20 * effect.poolPermille) / 1000));
                case 'flaw-strike':
                    return sum + 12;
                case 'speed-damage':
                    return sum + Math.max(1, Math.floor(effect.multiplierPermille / 200));
                case 'max-cut-strike':
                    return sum + 20;
                case 'resistance-damage':
                    return sum + 12;
                case 'key-increment':
                    return sum + (effect.corrupt ? 8 : effect.damageFromKey ? effect.amount : 0);
                default:
                    return sum;
            }
        }, 0);
    }
    #isAttack(card) {
        return card.spec.effects.some((effect) => {
            switch (effect.kind) {
                case 'damage':
                case 'paradox-strike':
                case 'vulnerability-strike':
                case 'flaw-strike':
                case 'speed-damage':
                case 'max-cut-strike':
                case 'resistance-damage':
                    return true;
                default:
                    return false;
            }
        });
    }
    #ready(battle, side, card) {
        const me = battle.fighter(side);
        return (me.energy >= card.spec.energyCost &&
            me.mass >= card.spec.massCost &&
            me.soul >= (card.spec.soulCost ?? 0) &&
            me.chromaticMass >= (card.spec.chromaticMassCost ?? 0) &&
            battle.state.ambient.chroma >= (card.spec.ambientChromaCost ?? 0));
    }
    /** Cheap check that a card's requirements are met now, before paying for a full timeline trial. */
    #requirementsLikelyMet(battle, side, card) {
        const state = battle.state;
        const me = state.fighters[side];
        const foe = state.fighters[(1 - side)];
        const stacks = (fighter, name) => {
            const marker = fighter.markers[name];
            if (!marker)
                return 0;
            if (marker.until > 0 && state.tick >= marker.until)
                return 0;
            return marker.stacks;
        };
        for (const effect of card.spec.effects) {
            if (effect.kind === 'damage' && effect.requiredMarker) {
                let present = stacks(foe, effect.requiredMarker.name);
                if (effect.requiredMarker.name === 'assault-marker')
                    present = Math.max(present, stacks(me, 'assault-chain'));
                if (present < effect.requiredMarker.stacks)
                    return false;
            }
            if (!effect.requires)
                continue;
            for (const requirement of effect.requires) {
                switch (requirement.kind) {
                    case 'marker':
                        if (stacks(requirement.on === 'self' ? me : foe, requirement.name) < requirement.stacks)
                            return false;
                        break;
                    case 'own-field': {
                        const count = state.fields.filter((field) => field.owner === side && field.tag === requirement.tag && field.expires > state.tick).length;
                        const remembered = requirement.tag === 'reality-patch' ? stacks(me, 'reality-distortion') : 0;
                        if (Math.max(count, remembered) < requirement.count)
                            return false;
                        break;
                    }
                    case 'own-construct':
                        if (state.constructs.filter((construct) => construct.owner === side && construct.tag === requirement.tag && construct.health > 0).length < requirement.count)
                            return false;
                        break;
                    case 'max-health':
                        if (me.health * 1000 > me.maxHealth * requirement.permille)
                            return false;
                        break;
                    case 'target-max-health-cut':
                        if (foe.maxHealthCutPermille < requirement.permille)
                            return false;
                        break;
                    case 'dash-count':
                        if (me.dashCount < requirement.count)
                            return false;
                        break;
                    case 'own-bubble':
                        if (state.constructs.filter((construct) => construct.owner === side && construct.spec.realityBubble === true && construct.health > 0).length < requirement.count)
                            return false;
                        break;
                    case 'energy':
                        if (me.energy < requirement.minimum)
                            return false;
                        break;
                    case 'last-tick':
                        if (battle.now + card.spec.leadTicks < battle.setup.durationTicks - 1)
                            return false;
                        break;
                    default:
                        break;
                }
            }
        }
        return true;
    }
    /** The fighter's cards. The first copy of each card is the one the rules of thumb use. */
    #held(battle, side) {
        const held = [];
        for (const id of battle.setup.fighters[side]?.loadout ?? []) {
            if (this.#locked?.has(id) === true)
                continue;
            const spec = this.#cards.get(id);
            if (spec)
                held.push({ id, spec });
        }
        return held;
    }
    #has(card, kind) {
        return kind === 'passive' ? card.spec.kind === 'passive' : card.spec.effects.some((effect) => effect.kind === kind);
    }
    #actFighter(battle, side, me, foe) {
        const now = battle.now;
        const held = this.#held(battle, side);
        const first = (kind) => held.find((card) => this.#has(card, kind));
        const at = (card) => battle.nextPlayable(side, now + card.spec.leadTicks);
        const rangeUnits = Math.floor(distance(me, foe) / UNIT);
        const style = this.#styles[side];
        const archetype = this.#archetypes?.[side];
        const hurt = style === 'aggressive' ? me.health * 3 < me.maxHealth : style === 'defensive' ? me.health * 3 < me.maxHealth * 2 : me.health * 2 < me.maxHealth;
        const cautious = style === 'defensive';
        const aggressive = style === 'aggressive';
        const economy = style === 'economy';
        const danger = this.#attackDue(battle, side, now + 1, now + 12);
        // An archetype acts on its own plan first. The generic rules below remain as a fallback.
        if (archetype !== undefined && this.#archetypeAct(battle, side, me, foe, held, rangeUnits, archetype, danger, hurt))
            return;
        // 1. Danger: an attack is coming and health is low. Leave its range.
        const escape = first('teleport');
        if ((hurt || cautious) && danger && escape && battle.place(side, escape.id, at(escape)) === null)
            return;
        // 2. Low health: heal, or raise a spire if none is standing.
        const heal = first('heal');
        if ((hurt || cautious) && heal && battle.place(side, heal.id, at(heal)) === null)
            return;
        const spire = first('summon-spire');
        if ((hurt || cautious) && spire && !battle.state.spires.some((standing) => standing.owner === side) && battle.place(side, spire.id, at(spire)) === null) {
            return;
        }
        // An aggressive fighter attacks first when no danger is visible.
        if (aggressive && !danger && this.#attack(battle, side, held, rangeUnits))
            return;
        // An economy fighter builds its resource engine before spending on attacks.
        if (economy && !danger) {
            const well = first('generate');
            if (well && !this.#logged(battle, side, well.id) && battle.place(side, well.id, at(well)) === null)
                return;
            const passive = first('passive');
            if (passive && !this.#logged(battle, side, passive.id) && battle.place(side, passive.id, at(passive)) === null)
                return;
        }
        // 3. Openings.
        // A passive takes effect a few ticks after it is placed, so one per battle is enough.
        const passive = first('passive');
        if (passive && !this.#logged(battle, side, passive.id) && battle.place(side, passive.id, at(passive)) === null)
            return;
        // A structure that shoots, and a wellspring of resources, are worth one play.
        const turret = first('turret');
        if (turret && !battle.state.turrets.some((standing) => standing.owner === side) && battle.place(side, turret.id, at(turret)) === null)
            return;
        const well = first('generate');
        if (well && !this.#logged(battle, side, well.id) && battle.place(side, well.id, at(well)) === null)
            return;
        // Signature-grade actions: fields, structures, analysis, key pulses and
        // other tools the generic rules above do not name.
        const pending = (card) => this.#pending(battle, side, card.id);
        const logged = (card) => this.#logged(battle, side, card.id);
        const tryPlace = (card) => {
            if (!this.#ready(battle, side, card) || pending(card))
                return false;
            const from = battle.nextPlayable(side, now + card.spec.leadTicks);
            return from >= 0 && this.#placeWhereItLands(battle, side, card.id, from);
        };
        const fieldCard = held.find((card) => this.#has(card, 'field') && !this.#has(card, 'damage') && !logged(card) && this.#ready(battle, side, card));
        if (fieldCard && tryPlace(fieldCard))
            return;
        const patchCard = held.find((card) => this.#has(card, 'reality-patch') && !pending(card) && this.#ready(battle, side, card));
        if (patchCard && this.#ready(battle, side, patchCard)) {
            const ownPatches = battle.state.fields.filter((field) => field.owner === side && field.tag === 'reality-patch').length;
            if (ownPatches < 3 && battle.place(side, patchCard.id, at(patchCard)) === null)
                return;
        }
        const constructCard = held.find((card) => {
            if (!this.#has(card, 'construct') || logged(card) || pending(card) || !this.#ready(battle, side, card))
                return false;
            const tag = card.spec.effects.find((effect) => effect.kind === 'construct')?.construct.tag;
            return tag === undefined || !battle.state.constructs.some((construct) => construct.owner === side && construct.tag === tag && construct.health > 0);
        });
        if (constructCard && tryPlace(constructCard))
            return;
        // Echo's True Form Projection and other constructs with requirements still try periodically.
        const gatedConstruct = held.find((card) => this.#has(card, 'construct') &&
            !pending(card) &&
            this.#ready(battle, side, card) &&
            card.spec.effects.some((effect) => effect.requires !== undefined) &&
            !this.#logged(battle, side, card.id));
        if (gatedConstruct && tryPlace(gatedConstruct))
            return;
        const keyPulse = held.find((card) => card.spec.effects.some((effect) => effect.kind === 'key-increment' && effect.corrupt === true) &&
            !pending(card) &&
            this.#ready(battle, side, card) &&
            me.health * 10 > me.maxHealth * 4);
        if (keyPulse) {
            const tick = battle.nextPlayable(side, now + keyPulse.spec.leadTicks);
            if (tick >= 0 && battle.place(side, keyPulse.id, tick) === null)
                return;
        }
        const keyReap = held.find((card) => card.spec.effects.some((effect) => effect.kind === 'key-halve') &&
            !pending(card) &&
            this.#ready(battle, side, card) &&
            foe.keyStat > me.keyStat);
        if (keyReap) {
            const tick = battle.nextPlayable(side, now + keyReap.spec.leadTicks);
            if (tick >= 0 && battle.place(side, keyReap.id, tick) === null)
                return;
        }
        const analyze = held.find((card) => this.#has(card, 'analyze') && !pending(card) && !logged(card) && this.#ready(battle, side, card));
        if (analyze && me.analyzeTarget === -1 && tryPlace(analyze))
            return;
        const prune = held.find((card) => this.#has(card, 'prune-mark') && !pending(card) && this.#ready(battle, side, card));
        if (prune && foe.prunedAt === 0 && tryPlace(prune))
            return;
        const shuffle = held.find((card) => this.#has(card, 'tower-shuffle') && !pending(card) && !logged(card) && this.#ready(battle, side, card));
        if (shuffle && battle.state.constructs.filter((construct) => construct.owner === side && construct.spec.portalTower && construct.health > 0).length >= 2) {
            if (tryPlace(shuffle))
                return;
        }
        const copy = held.find((card) => this.#has(card, 'copy-passives') && !pending(card) && !logged(card) && this.#ready(battle, side, card));
        if (copy && tryPlace(copy))
            return;
        const hookCard = held.find((card) => card.spec.effects.length > 0 &&
            card.spec.effects.every((effect) => effect.kind === 'card-hook') &&
            !pending(card) &&
            !logged(card) &&
            this.#ready(battle, side, card) &&
            this.#requirementsLikelyMet(battle, side, card));
        if (hookCard && tryPlace(hookCard))
            return;
        const veil = first('conceal');
        if (veil && danger && foe.hiddenTicks === 0 && me.hiddenTicks === 0 && battle.place(side, veil.id, at(veil)) === null)
            return;
        const mark = first('mark');
        if (mark && foe.markTicks === 0 && rangeUnits <= 30 && battle.place(side, mark.id, at(mark)) === null)
            return;
        // Stop an attack that is already logged, or make the opponent's next ones weaker or slower.
        const interrupt = first('interrupt');
        if (interrupt && danger && !this.#pending(battle, side, interrupt.id) && battle.place(side, interrupt.id, at(interrupt)) === null)
            return;
        const weaken = first('weaken');
        if (weaken && rangeUnits <= 30 && !this.#pending(battle, side, weaken.id) && battle.place(side, weaken.id, at(weaken)) === null)
            return;
        const slow = first('slow');
        if (slow && rangeUnits <= 30 && !this.#pending(battle, side, slow.id) && battle.place(side, slow.id, at(slow)) === null)
            return;
        const reflect = first('reflect');
        if (reflect && danger && !this.#pending(battle, side, reflect.id) && battle.place(side, reflect.id, at(reflect)) === null)
            return;
        // Push the opponent back when they are close, with a card that does no damage of its own.
        const shove = held.find((card) => !this.#has(card, 'damage') && (this.#has(card, 'push') || this.#has(card, 'regen-cut')));
        if (shove && rangeUnits <= 20 && !this.#pending(battle, side, shove.id) && battle.place(side, shove.id, at(shove)) === null)
            return;
        // 4. Attack with the hardest hitting ready card, on a tick when it will land.
        // Fighters keep moving after the card is placed, so the distance now is only a guide.
        this.#attack(battle, side, held, rangeUnits);
    }
    /**
     * Play the colour's archetype. These are priorities, not a script: each one
     * returns as soon as it places a card, and the generic rules take over when
     * the archetype has nothing to do.
     */
    #archetypeAct(battle, side, me, foe, held, rangeUnits, archetype, danger, hurt) {
        const ready = (card) => me.energy >= card.spec.energyCost &&
            me.mass >= card.spec.massCost &&
            me.soul >= (card.spec.soulCost ?? 0) &&
            me.chromaticMass >= (card.spec.chromaticMassCost ?? 0) &&
            battle.state.ambient.chroma >= (card.spec.ambientChromaCost ?? 0);
        const once = (card) => !this.#logged(battle, side, card.id) && !this.#pending(battle, side, card.id);
        const place = (card) => {
            const tick = battle.nextPlayable(side, battle.now + card.spec.leadTicks);
            if (tick < 0)
                return false;
            // The breaker's cards need the target in reach. Retry the following
            // landing ticks instead of giving up on the first one.
            if (archetype === 'reality-breaker')
                return this.#placeWhereItLands(battle, side, card.id, tick);
            return battle.place(side, card.id, tick) === null;
        };
        const pick = (...kinds) => {
            for (const kind of kinds) {
                const card = held.find((candidate) => this.#has(candidate, kind) && ready(candidate));
                if (card !== undefined)
                    return card;
            }
            return undefined;
        };
        const attack = () => held
            .filter((card) => this.#isAttack(card) && ready(card))
            .sort((a, b) => this.#damageOf(b.spec) - this.#damageOf(a.spec))[0];
        const close = rangeUnits <= 15;
        switch (archetype) {
            case 'temporal-architect': {
                // Build the engine before spending it.
                if (me.mass < 8 || battle.state.ambient.chroma < 10) {
                    const well = pick('generate', 'transmute');
                    if (well && once(well) && place(well))
                        return true;
                }
                // A scaffold is the opening structure: place it before a permanent
                // spire so it guards the first burst and collapses on the real one.
                const scaffold = held.find((card) => card.spec.effects.some((effect) => effect.kind === 'summon-spire' && effect.ephemeral === true) &&
                    ready(card));
                if (scaffold && !battle.state.spires.some((standing) => standing.owner === side) && place(scaffold))
                    return true;
                const spire = pick('summon-spire');
                if (spire && !battle.state.spires.some((standing) => standing.owner === side) && place(spire))
                    return true;
                const turret = pick('turret');
                if (turret && !battle.state.turrets.some((standing) => standing.owner === side) && place(turret))
                    return true;
                if (hurt) {
                    const heal = pick('heal');
                    if (heal && place(heal))
                        return true;
                }
                if (me.chroma < 10) {
                    const harvest = pick('harvest-chroma');
                    if (harvest && once(harvest) && place(harvest))
                        return true;
                }
                if (danger) {
                    const reflect = pick('reflect');
                    if (reflect && once(reflect) && place(reflect))
                        return true;
                    const control = pick('slow', 'weaken', 'interrupt');
                    if (control && once(control) && place(control))
                        return true;
                }
                if (close) {
                    const escape = pick('teleport');
                    if (escape && place(escape))
                        return true;
                }
                // An architect that only builds and heals can be outrun. Use the
                // damage the pool actually generated.
                const strike = attack();
                if (strike && place(strike))
                    return true;
                break;
            }
            case 'paradox-weaver': {
                // A long-range shot in flight is caught by a deflection before it lands.
                // Long shots carry the paradox the weaver turns back on their caster.
                const longThreats = battle.timeline.filter((placed) => {
                    if (placed.owner !== (1 - side) || placed.cardId === null)
                        return false;
                    if (placed.tick <= battle.now)
                        return false;
                    const spec = this.#cards.get(placed.cardId);
                    return spec !== undefined && (spec.rangeUnits ?? 0) > 30 && !battle.state.redirected.includes(placed.seq);
                });
                if (longThreats.length > 0) {
                    const soonest = Math.min(...longThreats.map((placed) => placed.tick));
                    for (const deflect of held.filter((candidate) => this.#has(candidate, 'retarget') && ready(candidate))) {
                        const from = battle.nextPlayable(side, battle.now);
                        for (let tick = from; tick >= 0 && tick < soonest && tick <= battle.now + 12; tick = battle.nextPlayable(side, tick + 1)) {
                            if (!battle.affordableAt(side, deflect.spec, tick))
                                continue;
                            if (battle.place(side, deflect.id, tick) === null)
                                return true;
                        }
                    }
                }
                // Force the opponent into paradox, then strike the mark.
                if (danger) {
                    const interrupt = pick('interrupt');
                    if (interrupt && once(interrupt) && place(interrupt))
                        return true;
                }
                if (foe.markTicks === 0) {
                    const mark = pick('mark');
                    if (mark && place(mark))
                        return true;
                }
                if (me.chroma < 10) {
                    const harvest = pick('harvest-chroma');
                    if (harvest && once(harvest) && place(harvest))
                        return true;
                }
                if (danger) {
                    const veil = pick('conceal');
                    if (veil && place(veil))
                        return true;
                    const reflect = pick('reflect');
                    if (reflect && once(reflect) && place(reflect))
                        return true;
                }
                // A mark makes the strike better, but a competent weaver does not wait
                // for one that concealment may never allow. Strike whenever a damage
                // card is ready.
                const strike = attack();
                if (strike && place(strike))
                    return true;
                break;
            }
            case 'void-hunter': {
                // Break the ground between the hunter and the target, then fire from
                // the far side of it at the hunter's own reach.
                const breach = held.find((card) => this.#has(card, 'destroy-terrain') && ready(card) && !this.#pending(battle, side, card.id));
                if (breach && rangeUnits <= 45) {
                    const from = battle.nextPlayable(side, battle.now + breach.spec.leadTicks);
                    if (from >= 0 && this.#placeWhereItLands(battle, side, breach.id, from))
                        return true;
                }
                // Stay hidden and at range.
                if (danger || me.hiddenTicks === 0) {
                    const veil = pick('conceal');
                    if (veil && place(veil))
                        return true;
                }
                // A hunter caught inside the short-range bands leaves before they close.
                if (rangeUnits <= 30) {
                    const escape = held.find((card) => ready(card) &&
                        card.spec.effects.some((effect) => effect.kind === 'teleport' && effect.to !== 'behind-target' && effect.to !== 'toward-target'));
                    if (escape && place(escape))
                        return true;
                }
                if (foe.markTicks === 0) {
                    const mark = pick('mark');
                    if (mark && place(mark))
                        return true;
                }
                const shot = attack();
                if (shot) {
                    const from = battle.nextPlayable(side, battle.now + shot.spec.leadTicks);
                    if (from >= 0 && this.#placeWhereItLands(battle, side, shot.id, from))
                        return true;
                }
                break;
            }
            case 'spatial-acrobat': {
                // Do not be where the blow lands.
                if (danger) {
                    const escape = pick('teleport');
                    if (escape && place(escape))
                        return true;
                }
                if (me.chroma < 10) {
                    const harvest = pick('harvest-chroma');
                    if (harvest && once(harvest) && place(harvest))
                        return true;
                }
                const passive = pick('passive');
                if (passive && once(passive) && place(passive))
                    return true;
                if (danger) {
                    const reflect = pick('reflect');
                    if (reflect && once(reflect) && place(reflect))
                        return true;
                }
                // Evasion is a preference, not a veto. If no escape or reflect was
                // available, a competent acrobat still takes the shot.
                const strike = attack();
                if (strike && place(strike))
                    return true;
                break;
            }
            case 'reality-breaker': {
                // Walk over the ruin it makes: a void ward opens before the ground goes.
                const ward = pick('void-ward');
                if (ward && once(ward) && place(ward))
                    return true;
                // Strip the opponent's resources before taking the opening.
                const ruin = pick('anti-chroma-field', 'destroy-terrain', 'drain-mass', 'drain-energy', 'regen-cut', 'weaken', 'interrupt');
                if (ruin && once(ruin) && place(ruin))
                    return true;
                // Ruin is the opening, not the whole plan. A breaker still takes the
                // shot when the opponent has resources left.
                const strike = attack();
                if (strike && place(strike))
                    return true;
                break;
            }
            case 'mass-driver': {
                // Keep the opponent in front and hit it. A charge closes the gap that a
                // short-range driver cannot cross on foot.
                if (rangeUnits > 20) {
                    const charge = pick('teleport');
                    if (charge && place(charge))
                        return true;
                }
                const structure = pick('build-structure');
                if (structure && once(structure) && place(structure))
                    return true;
                const bridge = pick('build-bridge');
                if (bridge && once(bridge) && place(bridge))
                    return true;
                const turret = pick('turret');
                if (turret && !battle.state.turrets.some((standing) => standing.owner === side) && place(turret))
                    return true;
                if (close) {
                    const shove = pick('push');
                    if (shove && place(shove))
                        return true;
                }
                const strike = attack();
                if (strike && place(strike))
                    return true;
                break;
            }
            default:
                break;
        }
        return false;
    }
    /** Place the hardest hitting card that will land. Returns whether one was placed. */
    #attack(battle, side, held, rangeUnits) {
        const attacks = held.filter((card) => this.#isAttack(card)).sort((a, b) => this.#damageOf(b.spec) - this.#damageOf(a.spec));
        for (const card of attacks) {
            const reach = card.spec.rangeUnits ?? 0;
            if (rangeUnits > reach + 10 || this.#pending(battle, side, card.id))
                continue;
            if (!this.#ready(battle, side, card) || !this.#requirementsLikelyMet(battle, side, card))
                continue;
            const from = battle.nextPlayable(side, battle.now + card.spec.leadTicks);
            if (from >= 0 && this.#placeWhereItLands(battle, side, card.id, from))
                return true;
        }
        return false;
    }
    /** Place a card on the first tick from `from` on which the rules allow it and it will resolve. */
    #placeWhereItLands(battle, side, cardId, from) {
        const spec = this.#cards.get(cardId);
        if (!spec)
            return false;
        if (!this.#requirementsLikelyMet(battle, side, { id: cardId, spec }))
            return false;
        const key = `${side}:${cardId}`;
        if ((this.#retryAfter.get(key) ?? -1) > battle.now)
            return false;
        const limit = Math.min(battle.setup.durationTicks, from + 36);
        let tried = 0;
        for (let tick = from; tick < limit && tried < 5; tick++) {
            // Use the engine's cached per-step resource states to skip unaffordable steps.
            if (!battle.affordableAt(side, spec, tick))
                continue;
            tried += 1;
            if (battle.place(side, cardId, tick) === null) {
                this.#retryAfter.delete(key);
                return true;
            }
        }
        this.#retryAfter.set(key, battle.now + 3);
        return false;
    }
    /** Whether the opponent has a targeted card due to resolve between two ticks. */
    #attackDue(battle, side, from, to) {
        const opponent = (1 - side);
        return battle.timeline.some((placed) => {
            if (placed.owner !== opponent || placed.cardId === null)
                return false;
            if (placed.tick < from || placed.tick > to)
                return false;
            return this.#cards.get(placed.cardId)?.needsVisibility === true;
        });
    }
    /** Whether this exact card is anywhere on the timeline. */
    #logged(battle, side, cardId) {
        return battle.timeline.some((placed) => placed.owner === side && placed.cardId === cardId);
    }
    /** Whether this exact card is already waiting on a future tick. */
    #pending(battle, side, cardId) {
        return battle.timeline.some((placed) => placed.owner === side && placed.cardId === cardId && placed.tick > battle.now);
    }
}
