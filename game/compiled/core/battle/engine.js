import { UNIT, combatDistance, entryPlacements, entryTimeline, hasSightOf, effectiveRange, energyCostOf, eyeOf, isTowerAction, isPlayableTick, levelOf, requirementsMet, successRoll, visionWarped, barrenBlocksCard, rollPermille, runTimeline, } from './sim.js';
import { arenaTerrain } from './entry.js';
function stepFighter(fighter, tick) {
    return {
        x: fighter.x,
        y: fighter.y,
        z: fighter.z,
        health: fighter.health,
        maxHealth: fighter.maxHealth,
        energy: fighter.energy,
        maxEnergy: fighter.maxEnergy,
        mass: fighter.mass,
        soul: fighter.soul,
        maxSoul: fighter.maxSoul,
        chromaticMass: fighter.chromaticMass,
        maxChromaticMass: fighter.maxChromaticMass,
        chroma: fighter.chroma,
        maxChroma: fighter.maxChroma,
        keyStat: fighter.keyStat,
        entropyResistance: fighter.entropyResistance,
        vulnerability: fighter.vulnerability,
        paradoxExposure: fighter.paradoxExposure,
        maxHealthCutPermille: fighter.maxHealthCutPermille,
        swordStacks: fighter.swordStacks,
        dashCount: fighter.dashCount,
        dead: fighter.dead,
        hidden: fighter.hiddenTicks > 0,
        paradox: fighter.paradoxSince >= 0,
        locked: tick < fighter.lockedUntil,
        interrupted: tick <= fighter.interruptedUntil,
        tickPlayable: isPlayableTick(fighter, tick),
        freeCast: tick < fighter.freeCardsUntil,
        freeParadoxArt: fighter.freeParadoxArt,
        esotericLevel: fighter.esotericLevel,
    };
}
function stepOf(state, tick) {
    return {
        tick,
        fighters: [stepFighter(state.fighters[0], tick), stepFighter(state.fighters[1], tick)],
        ambient: { energy: state.ambient.energy, chroma: state.ambient.chroma },
    };
}
/**
 * A temporal battle between two fighters.
 *
 * There is no past or future. There is a timeline - the cards placed on it -
 * and the state each tick of that timeline has. Players do one thing: place a
 * card on a tick, anywhere within range of motion. A card on the timeline is
 * never removed. Placing a card creates a new timeline; the engine keeps the
 * state up to the change and rebuilds after it, which is a speed short
 * cut, not a different rule.
 *
 * Cards due on the same tick are worked out together. Each is checked against
 * the world at the start of the tick, then all of them take effect.
 *
 * `now` is the tick the players have reached on the current timeline. Ticks
 * after it are the state that timeline already contains.
 *
 * Three rules are applied automatically after each rebuild:
 *
 * - Paradox. A card is only accepted if it would resolve where it is placed.
 *   So a card that fails was stopped by a card placed after it, the opponent's
 *   or its caster's own. Its caster is in paradox from that tick until it is
 *   answered, with a paradox art or by burning range of motion. A later
 *   placement that lets the card resolve removes the paradox, and with it the
 *   need to pay.
 * - Check. A fighter who would die in the ticks to come is in check. Time does
 *   not move while a fighter is in check, and that fighter may only place a
 *   card that gets them out of check.
 * - Checkmate. A fighter in check with no card that would get them out has lost.
 *
 * When the last tick of the timeline has happened with both fighters alive,
 * time stops. From then on players keep creating new timelines until one of
 * them is checkmated.
 */
export class Battle {
    setup;
    ctx;
    /** Every card ever placed, in the order they were placed. */
    timeline = [];
    /** How many ticks have happened. */
    now = 0;
    phase = 'live';
    /** Whose turn it is to place a card once time has stopped. */
    turn = 0;
    winner = null;
    reason = null;
    /** Revisions made to get out of check, per side. */
    revisions = [0, 0];
    #sim;
    #seq = 1;
    #passes = 0;
    #maxRevisions;
    #checkModes;
    #strictLead;
    /** Whether a side has spent its free check-response play. */
    #freeCheckUsed = [false, false];
    /** Cards the bot must not place for a side after handOver (UI lock). */
    #lockedForBot = [null, null];
    /** Lazily cached resource projection, one entry per timeline step. */
    #stepCache = [];
    #stepCacheSim = null;
    /** Simulation produced by the last successful whyItWouldFail trial, reused by place(). */
    #lastTrial = null;
    constructor(setup, cards, options = {}) {
        this.setup = setup;
        this.ctx = { cards, setup, terrain: setup.terrain ?? arenaTerrain(setup.environment, setup.arenaSeed ?? 1, entryPlacements(setup, cards)) };
        this.#maxRevisions = options.maxRevisions ?? 200;
        // `auto` lets a computer player answer any check. `full` also checks
        // every tick of the timeline, which a handed-over fighter uses. `unique`
        // answers only when there is exactly one placement that saves the fighter;
        // otherwise it leaves the check open for the player. `manual` always
        // leaves it open.
        const answerOption = options.autoAnswerCheck ?? true;
        const modeOf = (value) => value === true ? 'auto' : value === false ? 'manual' : value;
        if (Array.isArray(answerOption)) {
            this.#checkModes = [answerOption[0], answerOption[1]];
        }
        else {
            const mode = modeOf(answerOption);
            this.#checkModes = [mode, mode];
        }
        // Strict lead: prerequisites hold throughout the lead and one action at a
        // time. Tests of other rules can turn it off.
        this.#strictLead = options.strictLead ?? true;
        if (options.loaded !== undefined) {
            this.timeline.push(...options.loaded.timeline.map((placed) => ({ ...placed })));
            this.#seq = Math.max(1, ...this.timeline.map((placed) => placed.seq + 1));
            const limit = this.setup.durationTicks;
            this.now = Math.max(0, Math.min(limit, Math.floor(options.loaded.now)));
            this.phase = options.loaded.phase ?? (this.now >= limit ? 'revision' : 'live');
            this.turn = options.loaded.turn ?? 0;
            this.#sim = runTimeline(this.ctx, this.timeline);
        }
        else {
            // Cards that resolve as their fighter enters open the timeline, before
            // anything a player places.
            this.timeline.push(...entryTimeline(this.ctx));
            this.#sim = runTimeline(this.ctx, []);
        }
    }
    get over() {
        return this.reason !== null;
    }
    /** Paradoxes each side has answered, with an art or with range of motion. */
    get paradoxes() {
        return [this.#answers(0).length, this.#answers(1).length];
    }
    /** Times each side has paid for a paradox with range of motion. */
    get burns() {
        return [this.#paidBurnTicks(0).length, this.#paidBurnTicks(1).length];
    }
    /** The world as it stands now. */
    get state() {
        return this.#sim.states[this.now];
    }
    /**
     * How a card stands toward a fighter on some tick of the current timeline,
     * judged with the reach and sight rules the simulation applies when a card
     * resolves. It lets the player see what a card already in flight will do,
     * including the other fighter's: whether its target is within reach, and
     * whether that target can be seen. Either answer is null when the rule does
     * not apply to the card.
     */
    prospectOf(side, targetSide, cardId, tick) {
        const spec = this.ctx.cards.get(cardId);
        if (!spec || !Number.isInteger(tick) || tick < 0)
            return { withinReach: null, sight: null };
        const last = this.#sim.states.length - 1;
        const state = this.#sim.states[Math.min(tick, last)];
        const caster = state.fighters[side];
        const target = state.fighters[targetSide];
        const reach = effectiveRange(caster, spec, tick);
        const withinReach = reach === null ? null : combatDistance(caster, target) <= reach * UNIT + Math.max(0, caster.y - target.y);
        let sight = null;
        if (spec.needsVisibility) {
            const reveals = spec.effects.some((effect) => effect.kind === 'mark' || (effect.kind === 'add-marker' && effect.reveal === true));
            if (target.hiddenTicks > 0 && !reveals)
                sight = 'hidden';
            else if (visionWarped(state, caster, target, tick))
                sight = 'warped';
            else
                sight = hasSightOf(caster, target, state.terrain) ? 'clear' : 'blocked';
        }
        return { withinReach, sight };
    }
    /** The state on any tick of the current timeline, without changing the battle. */
    stateAt(tick) {
        const last = this.#sim.states.length - 1;
        return this.#sim.states[Math.max(0, Math.min(Math.floor(tick), last))];
    }
    #ensureStepCache() {
        if (this.#stepCacheSim === this.#sim)
            return;
        this.#stepCacheSim = this.#sim;
        this.#stepCache = new Array(this.#sim.states.length);
    }
    /** Cached resource projection for one step of the current timeline. */
    resourceAt(tick) {
        this.#ensureStepCache();
        const index = Math.max(0, Math.min(Math.floor(tick), this.#stepCache.length - 1));
        let step = this.#stepCache[index];
        if (step === undefined) {
            step = stepOf(this.#sim.states[index], index);
            this.#stepCache[index] = step;
        }
        return step;
    }
    /** Every step's cached resource projection, built once per timeline. */
    get resourceSteps() {
        this.#ensureStepCache();
        for (let tick = 0; tick < this.#stepCache.length; tick++) {
            if (this.#stepCache[tick] === undefined)
                this.#stepCache[tick] = stepOf(this.#sim.states[tick], tick);
        }
        return this.#stepCache;
    }
    /**
     * Fast resource-only affordability check at one cached step. Used by bots to
     * pick candidate ticks before asking for an expensive placement trial.
     */
    affordableAt(side, spec, tick) {
        const step = this.resourceAt(tick);
        const fighter = step.fighters[side];
        // Every refusal here is also a refusal in canPlace: this is only a cheap
        // pre-filter so bots do not start a timeline trial for an impossible tick.
        if (fighter.dead || !fighter.tickPlayable || fighter.locked || fighter.interrupted)
            return false;
        if (spec.kind === 'paradox-art' && !fighter.paradox)
            return false;
        if (fighter.freeCast)
            return true;
        let energy = spec.kind === 'paradox-art' && fighter.freeParadoxArt ? 0 : spec.energyCost;
        if (isTowerAction(spec) && fighter.esotericLevel > 0) {
            const cut = fighter.esotericLevel >= 2 ? 300 : 150;
            energy = Math.floor((energy * (1000 - cut)) / 1000);
        }
        if (fighter.energy < energy)
            return false;
        if (fighter.soul < (spec.soulCost ?? 0))
            return false;
        return true;
    }
    fighter(side) {
        return this.state.fighters[side];
    }
    /** Results of every card resolution, all the way to the end of the timeline. */
    get outcomes() {
        return this.#sim.outcomes;
    }
    /** The first tick on which this fighter is down, or -1 if they never are. */
    deathTick(side) {
        const limit = this.#sim.states.length;
        for (let t = 0; t < limit; t++) {
            if (this.#sim.states[t].fighters[side]?.dead)
                return t;
        }
        return -1;
    }
    /** A fighter is in check when they would die if nothing more were placed. */
    inCheck(side) {
        // A fighter who has not acted yet has no confirmed position: the outcome
        // of a blow aimed at them depends on the card they play. No check is
        // declared until they play. Once they do, the timeline is rebuilt and the
        // normal check applies - including paradox for an attacker whose card
        // their play invalidated.
        const acted = this.timeline.some((placed) => placed.owner === side && placed.cardId !== null);
        // Waiting only makes sense if the fighter could still play something.
        const couldPlay = (this.setup.fighters[side]?.loadout ?? []).some((cardId) => !this.#sim.states[this.now].fighters[side]?.disabled.includes(cardId));
        if (!acted && couldPlay && this.deathTick(side) > this.now)
            return false;
        return this.deathTick(side) >= 0;
    }
    /** The earliest tick at or after `from` on which this fighter can place a card, or -1. */
    nextPlayable(side, from = this.now) {
        const limit = this.setup.durationTicks;
        for (let t = Math.max(from, 0); t < limit; t++) {
            if (isPlayableTick(this.fighter(side), t))
                return t;
        }
        return -1;
    }
    /** Whether the fighter is in paradox on this tick. */
    inParadoxAt(side, tick) {
        const state = this.#sim.states[tick];
        const paradoxSince = state?.fighters[side]?.paradoxSince ?? -1;
        return paradoxSince >= 0;
    }
    /**
     * Whether a card may be placed on a tick. Returns null when it may, otherwise
     * the reason it may not.
     *
     * With `ignoreCheck`, the rule that a fighter in check may only place a
     * saving card is skipped. The engine uses that when it searches for a saving
     * card.
     */
    canPlace(side, cardId, tick, ignoreCheck = false) {
        this.#lastTrial = null;
        return this.#placementProblem(side, cardId, tick, ignoreCheck, false);
    }
    /**
     * Cheap refusal check on one tick without rebuilding the timeline. Returns
     * null when the card is provisionally playable; the engine still runs the
     * full trial inside place(). Never scans other ticks. A null result is not
     * a promise that place() accepts: use canPlace() for any status shown to the
     * player as playable.
     */
    quickCanPlace(side, cardId, tick, ignoreCheck = false) {
        return this.#placementProblem(side, cardId, tick, ignoreCheck, true);
    }
    #placementProblem(side, cardId, tick, ignoreCheck, quick) {
        if (this.over)
            return 'the battle is over';
        const spec = this.ctx.cards.get(cardId);
        if (!spec)
            return `unknown card: ${cardId}`;
        if (!Number.isInteger(tick) || tick < 0 || tick >= this.setup.durationTicks)
            return 'tick is outside the timeline';
        if (!this.setup.fighters[side]?.loadout.includes(cardId))
            return 'the fighter does not carry this card';
        // A card can be locked until it reaches a level. That is one of its costs.
        // A card that resolves on entry is already on the timeline, before anything placed.
        if (spec.kind === 'entry')
            return 'this card resolves as its fighter enters, before anything can be placed; it is never placed';
        if (spec.lockedUntilLevel !== undefined && levelOf(this.ctx, side, cardId) < spec.lockedUntilLevel) {
            return `this card unlocks at level ${spec.lockedUntilLevel}`;
        }
        const state = this.#sim.states[tick];
        const fighter = state.fighters[side];
        if (fighter.dead)
            return 'the fighter is down on that tick';
        if (fighter.disabled.includes(cardId))
            return 'this card has been crippled';
        if (fighter.sacrificed.includes(cardId))
            return 'this card was sacrificed';
        if (!isPlayableTick(fighter, tick))
            return `tick ${tick} is not playable for this fighter`;
        // Trale's Persistence second wind makes every card free for its short stretch.
        const freeCast = tick < fighter.freeCardsUntil;
        // A consumable is used once in a battle, wherever it goes on the timeline.
        if (spec.consumable && this.timeline.some((other) => other.owner === side && other.cardId === cardId)) {
            return 'this card has been used';
        }
        if (!freeCast && (fighter.cooldowns[cardId] ?? 0) > tick)
            return 'the card is still cooling down';
        // The world on that tick has already paid for the fighter's cards on earlier
        // ticks. Cards on the same tick resolve in the order they were placed, and
        // this one would come last, so they still hold their cost.
        let energyHeld = 0;
        let massHeld = 0;
        for (const other of this.timeline) {
            if (other.owner !== side || other.cardId === null)
                continue;
            if (other.cardId === cardId) {
                if (other.tick === tick)
                    return 'this card is already placed on that tick';
                if (tick >= other.tick ? tick < other.tick + spec.cooldownTicks : other.tick < tick + spec.cooldownTicks) {
                    return 'the card is already placed close to this tick';
                }
            }
            if (other.tick === tick && !freeCast) {
                const earlier = this.ctx.cards.get(other.cardId);
                if (earlier?.kind === 'paradox-art' && fighter.freeParadoxArt)
                    continue;
                energyHeld += earlier?.energyCost ?? 0;
                massHeld += earlier?.massCost ?? 0;
            }
        }
        const tickEnergyCost = energyCostOf(this.ctx, fighter, spec, tick);
        const short = !freeCast && (fighter.energy < tickEnergyCost + energyHeld || fighter.mass < spec.massCost + massHeld);
        if (spec.kind === 'paradox-art') {
            if (fighter.paradoxSince < 0)
                return 'a paradox art can only be used inside a paradox';
            if (!freeCast && !fighter.freeParadoxArt && short)
                return 'not enough resources';
        }
        else if (short) {
            return 'not enough resources';
        }
        // A deflection answers a long-range shot that is already in flight, so it
        // steps onto the timeline at once instead of waiting out its lead time.
        // With no long shot to catch it keeps the normal lead.
        const lead = this.#responsiveLead(side, spec, tick);
        // A card with lead is placed some way ahead so that it can be seen and
        // interfered with. A card placed on an earlier tick of the timeline is
        // exempt.
        if (tick >= this.now && tick - this.now < lead) {
            return `this card needs ${lead} ticks of lead: the earliest tick is ${this.now + lead}`;
        }
        if (this.#strictLead && tick >= this.now && lead > 0) {
            // One committed action at a time: no other card of this fighter may
            // occupy the same lead interval. Intervals are [tick - lead, tick], not
            // the whole time since the card was logged.
            const start = tick - lead;
            const overlap = this.timeline.find((other) => {
                if (other.owner !== side || other.cardId === null)
                    return false;
                const otherLead = this.ctx.cards.get(other.cardId)?.leadTicks ?? 0;
                return start < other.tick && other.tick - otherLead < tick;
            });
            if (overlap)
                return 'another card is already in this lead interval';
            // Every prerequisite of the card must hold throughout the lead.
            const unmet = this.#leadPrerequisites(side, spec, tick);
            if (unmet)
                return unmet;
        }
        // In check, only a card that gets the fighter out of check may be placed.
        // (A quick precheck leaves the check test to place().)
        if (!quick && !ignoreCheck && this.inCheck(side) && !this.#wouldSurvive(side, cardId, tick)) {
            return 'this card does not get the fighter out of check';
        }
        // Cheap checks for the reasons a placement trial would fizzle on its
        // first resolution. Refusing here avoids a full timeline rebuild for both
        // bots and the player's single-tick status. Every refusal matches the
        // fizzle message the trial would give.
        if (tick < fighter.lockedUntil)
            return 'the fighter is locked down on that tick';
        if (tick <= fighter.interruptedUntil)
            return 'the fighter is interrupted on that tick';
        const target = state.fighters[(1 - side)];
        if (spec.rangeUnits !== null && target.dead)
            return 'the target will be down on that tick';
        if (spec.kind !== 'passive' && barrenBlocksCard(state, fighter, spec, tick))
            return 'a barren zone disables that ability on that tick';
        const reach = effectiveRange(fighter, spec, tick);
        if (reach !== null && !target.dead && combatDistance(fighter, target) > reach * UNIT + Math.max(0, fighter.y - target.y)) {
            return 'the target will be out of range on that tick';
        }
        const reveals = spec.effects.some((effect) => effect.kind === 'mark' || (effect.kind === 'add-marker' && effect.reveal === true));
        if (spec.needsVisibility && target.hiddenTicks > 0 && !reveals)
            return 'the target will be hidden on that tick';
        if (spec.needsVisibility && visionWarped(state, fighter, target, tick))
            return 'warped vision hides the target on that tick';
        if (spec.needsVisibility && !hasSightOf(fighter, target, state.terrain)) {
            return 'solid terrain will block line of sight';
        }
        if (!requirementsMet(this.ctx, state, { seq: this.#seq, owner: side, cardId, tick, placedAt: this.now, burn: null }, spec, tick)) {
            return 'its trigger condition is not met on that tick';
        }
        if (!successRoll({ seq: this.#seq, owner: side, cardId, tick, placedAt: this.now, burn: null }, fighter, state, tick)) {
            return 'its success chance fails on that tick';
        }
        if (quick)
            return null;
        // A card is only accepted if it would resolve on that tick, and so would every repeat of it.
        return this.#whyItWouldFail(side, cardId, tick);
    }
    /**
     * A bot takes over this side from the current timeline: from now on the
     * engine answers this fighter's checks automatically and settles any check
     * already open.
     */
    handOver(side, locked = []) {
        this.#checkModes[side] = 'full';
        this.lockCards(side, locked);
        if (!this.over)
            this.#settle();
    }
    /** Reserve cards for a side during bot placement and automatic check/paradox answers. */
    lockCards(side, locked) {
        this.#lockedForBot[side] = new Set(locked);
    }
    #botLocked(side, cardId) {
        return this.#lockedForBot[side]?.has(cardId) === true;
    }
    /** Place a card. Returns null on success, otherwise the reason for refusal. */
    place(side, cardId, tick) {
        const problem = this.canPlace(side, cardId, tick);
        if (problem)
            return problem;
        const trial = this.#lastTrial;
        this.#lastTrial = null;
        if (trial !== null && trial.seq === this.#seq && trial.side === side && trial.cardId === cardId && trial.tick === tick) {
            this.timeline.push(trial.placed);
            this.#seq += 1;
            this.#sim = trial.sim;
            for (const state of this.#sim.states)
                state.timeline = this.timeline;
        }
        else {
            this.#insert(side, cardId, tick, null);
        }
        this.#passes = 0;
        if (this.phase === 'revision')
            this.turn = this.turn === 0 ? 1 : 0;
        this.#settle();
        return null;
    }
    /** Let one more tick happen. Time does not move while a fighter is in check. */
    advance() {
        if (this.over || this.phase === 'revision')
            return;
        if (this.inCheck(0) || this.inCheck(1))
            return;
        this.now = Math.min(this.now + 1, this.setup.durationTicks);
        if (this.now >= this.setup.durationTicks)
            this.phase = 'revision';
        this.#settle();
    }
    /**
     * Place no card. Only allowed once time has stopped. Two passes in a row end
     * the battle as a stalemate, which is decided on health left.
     */
    pass() {
        if (this.phase !== 'revision')
            return 'time has not stopped yet';
        if (this.inCheck(this.turn))
            return 'a fighter in check must place a card';
        this.#passes += 1;
        if (this.#passes >= 2) {
            this.#stalemate();
            return null;
        }
        this.turn = this.turn === 0 ? 1 : 0;
        return null;
    }
    /**
     * Nobody could be checkmated. The fighter with more health left wins. If
     * health is equal, the fighter who burned less range of motion wins. If that
     * is equal too, the duel is a draw and the match decides it.
     */
    #stalemate() {
        this.reason = 'stalemate';
        const health = [this.fighter(0).health, this.fighter(1).health];
        const burns = this.burns;
        const state = this.#sim.states[this.now];
        const destroyed = state.permanentDestruction[0] + state.permanentDestruction[1];
        const capacity = Math.max(1, state.terrain.baseSolidCells());
        const share = Math.min(1000, Math.floor((destroyed * 1000) / capacity));
        // A stalemate edge does not reverse the result: it moves the victory line.
        // At `share` destruction, a fighter's effective health is raised by its
        // passive margin, so the opponent needs that much more life to win.
        const margin = [
            Math.floor((this.fighter(0).stalemateGamblePermille * share) / 1000),
            Math.floor((this.fighter(1).stalemateGamblePermille * share) / 1000),
        ];
        const score = [health[0] * (1000 + margin[0]), health[1] * (1000 + margin[1])];
        if (score[0] !== score[1])
            this.winner = score[0] > score[1] ? 0 : 1;
        else if (burns[0] !== burns[1])
            this.winner = burns[0] < burns[1] ? 0 : 1;
    }
    #insert(side, cardId, tick, burn, answer) {
        this.timeline.push({ seq: this.#seq++, owner: side, cardId, tick, placedAt: this.now, burn, ...(answer === undefined ? {} : { answer }) });
        this.#sim = runTimeline(this.ctx, this.timeline);
        this.#lastTrial = null;
    }
    /** Apply every consequence of the current timeline, in time order. */
    #settle() {
        for (let guard = 0; guard < 2000; guard++) {
            if (this.#answerFirstParadox())
                continue;
            if (this.over)
                return;
            const checked = [0, 1].filter((side) => this.inCheck(side)).sort((a, b) => this.deathTick(a) - this.deathTick(b));
            const victim = checked[0];
            if (victim === undefined)
                return;
            const mode = this.#checkModes[victim];
            if (mode === 'manual')
                return;
            // A passive can buy one extra card while in check, whether or not it
            // answers the check.
            if (this.#freeCheckPlay(victim))
                continue;
            if (mode === 'auto') {
                if (this.#answerCheck(victim))
                    continue;
                this.#checkmate(victim);
                return;
            }
            // A human gets to choose when more than one placement can save them.
            // Only a genuinely forced move is played for them. A handed-over
            // fighter searches every tick, so it does not miss an earlier answer.
            const capped = this.revisions[0] + this.revisions[1] >= this.#maxRevisions;
            const answers = capped ? [] : this.#checkAnswers(victim, mode === 'full' ? 1 : 2);
            if (answers.length === 0) {
                this.#checkmate(victim);
                return;
            }
            if (mode === 'unique' && answers.length > 1)
                return;
            const answer = answers[0];
            this.#insert(victim, answer.cardId, answer.tick, null, 'check');
            this.revisions[victim] += 1;
            if (this.phase === 'revision')
                this.turn = victim === 0 ? 1 : 0;
        }
        throw new Error('The battle could not be settled.');
    }
    /**
     * Answer the earliest paradox that has happened and is still open. True if
     * the timeline changed.
     *
     * A paradox is open while no answer of the same fighter comes on its tick or
     * after it. An answer covers every failure before it, since the fighter was
     * in paradox from the first of them until the answer.
     */
    #answerFirstParadox() {
        // A paradox answer is a revision, like a check answer. The cap keeps a
        // cascade of burns from rewriting the timeline without end; it also makes
        // the cost of a battle bounded. A fighter at the cap simply stops answering.
        const open = [0, 1]
            .filter((side) => this.revisions[side] < this.#maxRevisions)
            .flatMap((side) => this.#openParadoxes(side))
            .sort((a, b) => a.tick - b.tick)[0];
        if (!open)
            return false;
        const side = open.owner;
        const art = (this.setup.fighters[side]?.loadout ?? []).find((id) => !this.#botLocked(side, id) && this.ctx.cards.get(id)?.kind === 'paradox-art');
        if (art) {
            // The art may still be placed on a tick just ahead, for example when its target is about to come in range.
            const latest = Math.min(this.setup.durationTicks - 1, this.now + 12);
            for (let tick = open.tick; tick <= latest; tick++) {
                if (this.canPlace(side, art, tick, true) === null) {
                    this.#insert(side, art, tick, null, 'paradox');
                    this.revisions[side] += 1;
                    return true;
                }
            }
            // There is no tick where the art can be used, so range of motion is burned instead:
            // by the art's own rule where it has one, and otherwise by the character's.
            const own = this.ctx.cards.get(art)?.burn;
            this.#insert(side, null, open.tick, own ?? DEFAULT_BURN[this.setup.fighters[side]?.characterId ?? ''] ?? null, 'paradox');
            this.revisions[side] += 1;
            return true;
        }
        // No paradox art at all: the character's own rule says how range of motion is burned.
        this.#insert(side, null, open.tick, DEFAULT_BURN[this.setup.fighters[side]?.characterId ?? ''] ?? null, 'paradox');
        this.revisions[side] += 1;
        return true;
    }
    #openParadoxes(side) {
        const answered = this.#answers(side);
        return this.#sim.outcomes.filter((o) => o.paradox && o.owner === side && o.tick < this.now && !answered.some((tick) => tick >= o.tick));
    }
    /** Ticks on which this fighter answered a paradox, with an art that resolved or a burn that was paid. */
    #answers(side) {
        // An art answers from its tick whether it has resolved or is still waiting on a future tick.
        const arts = this.timeline
            .filter((placed) => placed.owner === side && placed.cardId !== null && this.#isArt(placed.seq))
            .map((placed) => placed.tick)
            .filter((tick) => {
            const outcome = this.#sim.outcomes.find((o) => o.tick === tick && o.owner === side && this.#isArt(o.seq));
            return outcome === undefined || outcome.result === 'resolved';
        });
        return [...arts, ...this.#paidBurnTicks(side)];
    }
    #paidBurnTicks(side) {
        return this.#sim.payments.filter((p) => p.owner === side && p.paid).map((p) => p.tick);
    }
    #isArt(seq) {
        return this.ctx.cards.get(this.timeline.find((p) => p.seq === seq)?.cardId ?? '')?.kind === 'paradox-art';
    }
    /**
     * Up to `limit` distinct placements that would get a fighter out of check.
     * Every tick before the fighter falls is considered, past ticks included.
     */
    #checkAnswers(victim, limit) {
        const death = this.deathTick(victim);
        if (death <= 0)
            return [];
        const loadout = this.setup.fighters[victim]?.loadout ?? [];
        const answers = [];
        for (const cardId of loadout) {
            if (this.#botLocked(victim, cardId))
                continue;
            const spec = this.ctx.cards.get(cardId);
            if (!spec)
                continue;
            if (spec.lockedUntilLevel !== undefined && levelOf(this.ctx, victim, cardId) < spec.lockedUntilLevel)
                continue;
            if (spec.consumable && this.timeline.some((other) => other.owner === victim && other.cardId === cardId))
                continue;
            for (let tick = 0; tick < death; tick++) {
                const state = this.stateAt(tick);
                const fighter = state.fighters[victim];
                if (fighter.dead || fighter.disabled.includes(cardId) || !isPlayableTick(fighter, tick))
                    continue;
                if ((fighter.cooldowns[cardId] ?? 0) > tick)
                    continue;
                if (this.canPlace(victim, cardId, tick, true) !== null)
                    continue;
                if (!this.#wouldSurvive(victim, cardId, tick))
                    continue;
                answers.push({ cardId, tick });
                if (answers.length >= limit)
                    return answers;
            }
        }
        return answers;
    }
    /**
     * A fighter in check may place a card on an earlier tick that gets them out of it.
     *
     * The search is structural rather than a scan of every tick: for each card
     * only a few meaningful ticks are tried, so the work is proportional to the
     * loadout, not to the length of the timeline. Defensive cards are tried
     * first. True if a card was placed.
     */
    #answerCheck(victim) {
        if (this.revisions[0] + this.revisions[1] >= this.#maxRevisions)
            return false;
        const death = this.deathTick(victim);
        if (death < 0)
            return false;
        const loadout = this.setup.fighters[victim]?.loadout ?? [];
        const priority = (cardId) => {
            const effects = this.ctx.cards.get(cardId)?.effects ?? [];
            const kinds = new Set(effects.map((effect) => effect.kind));
            const worth = ['invulnerable', 'heal', 'conceal', 'teleport', 'summon-spire', 'interrupt', 'reflect', 'slow', 'weaken', 'push', 'mark', 'damage'];
            for (let i = 0; i < worth.length; i++)
                if (kinds.has(worth[i]))
                    return worth.length - i;
            return 0;
        };
        const ordered = loadout.filter((cardId) => !this.#botLocked(victim, cardId)).sort((a, b) => priority(b) - priority(a));
        const tried = new Set();
        const tryTick = (cardId, tick) => {
            if (tick < 0 || tick >= death)
                return false;
            const key = `${cardId}:${tick}`;
            if (tried.has(key))
                return false;
            tried.add(key);
            if (this.canPlace(victim, cardId, tick, true) !== null)
                return false;
            if (!this.#wouldSurvive(victim, cardId, tick))
                return false;
            this.#insert(victim, cardId, tick, null, 'check');
            this.revisions[victim] += 1;
            if (this.phase === 'revision')
                this.turn = victim === 0 ? 1 : 0;
            return true;
        };
        // Earliest playable first: a saving effect covers the widest span of time.
        // Then the ticks just before the fatal one, where a reaction must land.
        for (const cardId of ordered) {
            const spec = this.ctx.cards.get(cardId);
            if (!spec)
                continue;
            const earliest = this.nextPlayable(victim, this.now);
            const candidates = [earliest, death - 1, death - 3, death - 6];
            for (const tick of candidates) {
                if (tryTick(cardId, tick))
                    return true;
            }
        }
        return false;
    }
    /**
     * Place one extra card while in check, ignoring whether it answers the check.
     * Only once per side, and only if a resolved passive granted it.
     */
    #freeCheckPlay(victim) {
        if (this.#freeCheckUsed[victim])
            return false;
        const fighter = this.#sim.states[this.now].fighters[victim];
        if (fighter.freeCheckPlays <= 0)
            return false;
        const loadout = this.setup.fighters[victim]?.loadout ?? [];
        const best = loadout.filter((cardId) => !this.#botLocked(victim, cardId)).sort((a, b) => {
            const damage = (id) => Math.max(0, ...(this.ctx.cards.get(id)?.effects ?? []).filter((effect) => effect.kind === 'damage').map((effect) => effect.amount));
            return damage(b) - damage(a);
        });
        for (const cardId of best) {
            let tick = this.nextPlayable(victim, this.now);
            for (let tries = 0; tick >= 0 && tick < this.setup.durationTicks && tries < 12; tries++) {
                if (this.canPlace(victim, cardId, tick, true) === null) {
                    this.#insert(victim, cardId, tick, null, 'free-check');
                    this.#freeCheckUsed[victim] = true;
                    return true;
                }
                tick = this.nextPlayable(victim, tick + 1);
            }
        }
        return false;
    }
    /**
     * The lead a card must respect when placed on `tick`. A card that can
     * deflect (retarget) ignores its lead while an opponent's long-range card is
     * in flight for a later tick, because it must resolve before that card does.
     */
    #responsiveLead(side, spec, tick) {
        if (spec.leadTicks === 0 || !spec.effects.some((effect) => effect.kind === 'retarget'))
            return spec.leadTicks;
        const threat = this.timeline.some((other) => {
            if (other.owner === side || other.cardId === null)
                return false;
            if (other.placedAt > tick || other.tick <= tick)
                return false;
            const otherSpec = this.ctx.cards.get(other.cardId);
            return otherSpec !== undefined && (otherSpec.rangeUnits ?? 0) > 30 && !this.#sim.states[tick]?.redirected.includes(other.seq);
        });
        return threat ? 0 : spec.leadTicks;
    }
    /**
     * Whether a card's prerequisites hold on every tick of its lead interval,
     * [tick - lead, tick]: the caster alive, the target in range and in sight,
     * and the resources available. Returns the first failure, or null.
     */
    #leadPrerequisites(side, spec, tick) {
        const foe = (1 - side);
        for (let t = Math.max(0, tick - spec.leadTicks); t <= tick; t++) {
            const state = this.stateAt(t);
            const caster = state.fighters[side];
            const target = state.fighters[foe];
            if (caster.dead)
                return 'the fighter will be down during the lead';
            const reach = effectiveRange(caster, spec, t);
            if (reach !== null &&
                !target.dead &&
                combatDistance(caster, target) > reach * UNIT + Math.max(0, caster.y - target.y)) {
                return 'the target is out of range during this card\'s lead';
            }
            if (spec.needsVisibility && target.hiddenTicks > 0)
                return 'the target is hidden during the lead';
            if (spec.needsVisibility && !hasSightOf(caster, target, state.terrain)) {
                return 'line of sight is lost during the lead';
            }
            if (t >= caster.freeCardsUntil && !(spec.kind === 'paradox-art' && caster.freeParadoxArt)) {
                if (caster.energy < energyCostOf(this.ctx, caster, spec, t) ||
                    caster.mass < spec.massCost ||
                    caster.soul < (spec.soulCost ?? 0) ||
                    caster.chromaticMass < (spec.chromaticMassCost ?? 0) ||
                    state.ambient.chroma < (spec.ambientChromaCost ?? 0)) {
                    return 'the fighter cannot pay throughout the lead';
                }
            }
        }
        return null;
    }
    /** Would this fighter stay alive to the end of the timeline if this card were placed there? */
    #wouldSurvive(victim, cardId, tick) {
        const trial = [...this.timeline, { seq: -1, owner: victim, cardId, tick, placedAt: this.now, burn: null }];
        return !runTimeline(this.ctx, trial).states.some((state) => state.fighters[victim].dead);
    }
    /**
     * Find a card placement that puts the opponent in check. Used by computer
     * players once time has stopped. Returns null if there is none.
     */
    findCheck(attacker, locked) {
        const opponent = (1 - attacker);
        for (const cardId of this.setup.fighters[attacker]?.loadout ?? []) {
            if (locked?.has(cardId) === true)
                continue;
            const spec = this.ctx.cards.get(cardId);
            if (!spec || !spec.effects.some((effect) => effect.kind === 'damage'))
                continue;
            // A check only has to land once: try the earliest legal ticks, spaced
            // so a card with a long span is not retested on every tick.
            let tick = this.nextPlayable(attacker, this.now);
            for (let tries = 0; tick >= 0 && tick < this.setup.durationTicks && tries < 12; tries++) {
                if (tries % 4 === 0 && this.canPlace(attacker, cardId, tick, true) === null) {
                    const trial = [...this.timeline, { seq: -1, owner: attacker, cardId, tick, placedAt: this.now, burn: null }];
                    if (runTimeline(this.ctx, trial).states.some((state) => state.fighters[opponent].dead)) {
                        return { cardId, tick };
                    }
                }
                tick = this.nextPlayable(attacker, tick + 1);
            }
        }
        return null;
    }
    /** Would this card, placed on that tick, resolve at every tick it is due, rather than fail? */
    wouldResolve(side, cardId, tick) {
        return this.#whyItWouldFail(side, cardId, tick) === null;
    }
    /** Why this card, placed on that tick, would fail. Null if it would resolve at every tick it is due. */
    #whyItWouldFail(side, cardId, tick) {
        const seq = this.#seq;
        const placed = { seq, owner: side, cardId, tick, placedAt: this.now, burn: null };
        const trial = [...this.timeline, placed];
        const sim = runTimeline(this.ctx, trial);
        const resolutions = sim.outcomes.filter((o) => o.seq === seq);
        const failed = resolutions.find((o) => o.result === 'fizzled');
        if (!failed) {
            if (resolutions.length === 0)
                return 'the card is not due on that tick';
            this.#lastTrial = { side, cardId, tick, seq, placed, sim };
            return null;
        }
        this.#lastTrial = null;
        if (failed.cause === null)
            return 'it would fail on that tick';
        // The first resolution may succeed while a repeat fails later on.
        const again = failed === resolutions[0] ? '' : ` again on tick ${failed.tick}`;
        return `${WHY_IT_FAILS[failed.cause]}${again}`;
    }
    #checkmate(victim) {
        this.winner = victim === 0 ? 1 : 0;
        this.reason = 'checkmate';
    }
}
/** How a card that would not resolve is described to the player. */
const WHY_IT_FAILS = {
    dead: 'the fighter will be down on that tick',
    'no-target': 'the target will be down on that tick',
    'no-paradox': 'the fighter will not be in paradox on that tick',
    interrupted: 'the fighter will be interrupted on that tick',
    resources: 'the fighter or the arena will not be able to pay for it on that tick',
    range: 'the target will be out of range on that tick',
    hidden: 'the target will be hidden on that tick',
    blocked: 'solid terrain will block line of sight',
    condition: 'its trigger condition is not met on that tick',
    locked: 'the fighter is locked down on that tick',
    barren: 'a barren zone disables that ability on that tick',
    failed: 'its success chance fails on that tick',
    vision: 'warped vision hides the target on that tick',
    sacrificed: 'the card has been sacrificed',
};
/** How a character with no usable paradox art burns range of motion. Placeholder choices. */
const DEFAULT_BURN = {
    kael: { kind: 'spacing', factor: 2 },
    anya: { kind: 'stretch', ticks: 10 },
};
