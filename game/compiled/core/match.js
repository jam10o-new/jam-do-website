import { isEntry, isAfterBattle } from './card/composition.js';
import { generateCard } from './card/generate.js';
import { Rng } from './rng.js';
import { Hasher, toHex8 } from './hash.js';
import { ContentIndex, RARITY_WEIGHT, cardOfExample, makeUnit } from './units.js';
import { archetypeFighter, randomFighter } from './balance/fighters.js';
export const DEFAULT_CONFIG = {
    playerCount: 6,
    seed: 1,
    startingMoney: 200,
    lives: 12,
    incomePerUnit: 0,
    benchSlots: 8,
    benchSlotsPerTowerLevel: 1,
    summonSlots: 3,
    auctionTicks: 600,
    bidGapTicks: 40,
    lotArrivalPerMille: 15,
    minBid: 5,
    minIncrement: 1,
    ascendBaseCost: 60,
    ascensionPointCost: 1,
    maxTowerLevel: 6,
    deleteRefundPermille: 500,
    deleteXpPermille: 500,
    maxRounds: 400,
    checkmateCostsLife: false,
    collapseQuietRounds: 8,
    duelVictoryXp: 25,
    victoryMoneyBase: 10,
    victoryMoneyPerLoserLevel: 10,
    victoryAscensionBase: 10,
    victoryAscensionPerLoserLevel: 10,
    bottomLossLifeOverHalfBench: 1,
    victoryDecisivenessBonus: 1000,
    upsetLossLife: 1,
    verticalLifeDamagePerLevel: 1,
};
/** Whether a card is an entry card: one that reshapes the arena before the first tick and is never played. */
export function isEntryCard(card) {
    return card.effects.some(isEntry);
}
/** Numbers for the event log, one per way a duel can be decided. */
const DUEL_REASON = { checkmate: 0, stalemate: 1, draw: 2, strength: 3 };
export class Match {
    cfg;
    content;
    rng;
    players = [];
    /** Lots currently open for bidding. */
    lots = [];
    events = [];
    /** Every battle the temporal resolver recorded, in the order it happened. */
    battles = [];
    round = 0;
    /** Ticks since the start of the match. */
    tick = 0;
    phase = 'setup';
    auctioneerId = null;
    winnerId = null;
    endReason = null;
    #controller;
    #resolver;
    #hasher = new Hasher();
    #options;
    /** The seat reserved for a human player, or null when every seat is automated. */
    humanPlayerId;
    #nextUnitId = 1;
    #nextLotId = 1;
    #seq = 0;
    /** Rounds in a row, up to the end of the last one, in which nobody lost a life. */
    #quietRounds = 0;
    #lifeLostThisRound = false;
    #auctionStartTick = 0;
    #auctionStep = 0;
    #auctionActive = false;
    #combatStanding = new Set();
    #combatWave = 0;
    #combatOrder = [];
    #combatIndex = 0;
    #combatPending = null;
    #combatActive = false;
    /** Resources that roll over between duels in the current combat round; cleared at its start. */
    #duelCarry = new Map();
    constructor(content, cfg, controller, resolver, options = {}) {
        this.cfg = cfg;
        this.content = new ContentIndex(content);
        this.rng = new Rng(cfg.seed);
        this.#controller = controller;
        this.#resolver = resolver;
        this.#options = options;
        if (options.human !== undefined) {
            const humanId = options.human.playerId ?? 0;
            if (!Number.isInteger(humanId) || humanId < 0 || humanId >= cfg.playerCount) {
                throw new Error(`Human seat ${humanId} is outside a ${cfg.playerCount}-player match`);
            }
            this.humanPlayerId = humanId;
        }
        else {
            this.humanPlayerId = null;
        }
    }
    // ---------- Running the match ----------
    /** Plays the whole match to its end. */
    run() {
        this.start();
        while (this.active().length > 1 && this.round < this.cfg.maxRounds)
            this.playRound();
        this.finish();
    }
    /** Deals the players in. Call this before `playRound`. */
    start() {
        if (this.phase !== 'setup')
            throw new Error('A match can only be started once.');
        this.#setup();
        this.phase = 'auction';
    }
    /** Plays one auction phase and one combat phase. */
    playRound() {
        if (this.phase === 'ended')
            throw new Error('The match has already ended.');
        this.#runRound();
    }
    /**
     * Begin the next round's auction phase. For an interactive match call
     * `start()`, then `beginRound()`, then `stepAuction()` until it returns
     * false. `playRound()` runs the same steps in one call.
     */
    beginRound() {
        if (this.phase === 'ended')
            throw new Error('The match has already ended.');
        this.round += 1;
        this.phase = 'auction';
        this.#lifeLostThisRound = false;
        for (const p of this.players) {
            p.wonExternalThisRound = false;
            if (p.eliminated)
                continue;
            const income = (p.bench.length + p.summons.length) * this.cfg.incomePerUnit;
            if (income <= 0)
                continue;
            p.money += income;
            this.#emit('income', `${p.name} earns ${income} from ${p.bench.length + p.summons.length} units.`, {
                player: p.id,
                amount: income,
            });
        }
        const auctioneer = this.auctioneerId === null ? null : this.player(this.auctioneerId);
        this.#emit('round-start', auctioneer ? `Round ${this.round}. ${auctioneer.name} is the auctioneer.` : `Round ${this.round}.`, { round: this.round, auctioneer: this.auctioneerId ?? -1 });
        this.#auctionStartTick = this.tick;
        this.#auctionStep = 0;
        this.#auctionActive = true;
    }
    /** Whether an interactive auction still has ticks to step. */
    get auctionOpen() {
        return this.#auctionActive;
    }
    /**
     * Advance the auction by one tick (lot arrival, controllers, settlements).
     * Returns false once the auction phase has closed.
     */
    stepAuction() {
        if (!this.#auctionActive)
            return false;
        const cfg = this.cfg;
        const t = this.#auctionStep;
        this.tick = this.#auctionStartTick + t;
        if (this.rng.chance(cfg.lotArrivalPerMille)) {
            this.#openLot(makeUnit(this.content, this.rng, this.#nextUnitId++, this.maxTowerLevel()), null, null, true);
        }
        this.#controller.act(this);
        for (const lot of [...this.lots]) {
            if (lot.bids.length > 0 && this.tick - lot.lastBidTick >= cfg.bidGapTicks)
                this.#settle(lot);
        }
        this.#auctionStep += 1;
        if (this.#auctionStep >= cfg.auctionTicks) {
            this.tick = this.#auctionStartTick + cfg.auctionTicks;
            this.#closeAuction();
            this.#auctionActive = false;
            return false;
        }
        return true;
    }
    /** Whether interactive combat still has duels to resolve. */
    get combatOpen() {
        return this.#combatActive;
    }
    /** The duel waiting for an outcome from `resolveCombatDuel`, if one is pending. */
    get pendingDuel() {
        return this.#combatPending === null ? null : { ...this.#combatPending };
    }
    /** Deterministic third player who witnesses this duel, or null when only the two fighters remain. */
    witnessFor(attackerId, defenderId) {
        const candidates = this.players
            .filter((p) => !p.eliminated && p.id !== attackerId && p.id !== defenderId)
            .map((p) => p.id)
            .sort((a, b) => a - b);
        if (candidates.length === 0)
            return null;
        const index = (this.round * 31 + attackerId * 7 + defenderId * 13) % candidates.length;
        return candidates[index];
    }
    /** Resources carried into a duel between these two seats in the current combat round. */
    duelCarryFor(attackerId, defenderId) {
        const attacker = this.#duelCarry.get(attackerId);
        const defender = this.#duelCarry.get(defenderId);
        return {
            ...(attacker === undefined ? {} : { attacker }),
            ...(defender === undefined ? {} : { defender }),
        };
    }
    /** Begin the combat phase after the auction has closed. */
    beginCombat() {
        this.phase = 'combat';
        this.#duelCarry.clear();
        this.#combatStanding = new Set(this.active().map((p) => p.id));
        this.#combatWave = 0;
        this.#combatOrder = [];
        this.#combatIndex = 0;
        this.#combatPending = null;
        this.#combatActive = this.#combatStanding.size > 1;
    }
    /**
     * Select and return the next duel to resolve for interactive play. Returns
     * null once every wave is complete and the round winner has been seated.
     * If a duel is pending, it is returned again; resolve it with
     * `resolveCombatDuel` before asking for the next one.
     */
    nextCombatDuel() {
        if (!this.#combatActive)
            return null;
        if (this.#combatPending !== null)
            return { ...this.#combatPending };
        for (;;) {
            if (this.#combatStanding.size <= 1 || this.#combatWave >= this.players.length) {
                this.#finishCombat();
                return null;
            }
            if (this.#combatIndex >= this.#combatOrder.length) {
                this.#combatWave += 1;
                this.#emit('wave', `Wave ${this.#combatWave}: ${this.#combatStanding.size} players standing.`, {
                    wave: this.#combatWave,
                    standing: this.#combatStanding.size,
                });
                this.#combatOrder = this.rng.shuffle([...this.#combatStanding]);
                this.#combatIndex = 0;
            }
            while (this.#combatIndex < this.#combatOrder.length) {
                const attackerId = this.#combatOrder[this.#combatIndex++];
                if (!this.#combatStanding.has(attackerId))
                    continue;
                const defenderId = this.#controller
                    .rankTargets(this, attackerId)
                    .find((id) => id !== attackerId && this.#combatStanding.has(id));
                if (defenderId === undefined)
                    continue;
                this.#combatPending = { attackerId, defenderId };
                return { attackerId, defenderId };
            }
        }
    }
    /** Apply the outcome of the duel returned by `nextCombatDuel`. */
    resolveCombatDuel(outcome) {
        if (!this.#combatActive)
            return 'combat is not active';
        const pending = this.#combatPending;
        if (pending === null)
            return 'no duel is pending';
        const attacker = this.player(pending.attackerId);
        const defender = this.player(pending.defenderId);
        this.#applyDuelOutcome(attacker, defender, outcome);
        this.#combatPending = null;
        return null;
    }
    /** Apply a duel result: record its battle, eliminate the loser from the round, and act afterwards. */
    #applyDuelOutcome(attacker, defender, outcome) {
        const loser = this.player(outcome.loserId);
        const winner = this.player(outcome.winnerId);
        // Snapshot the loser's Tower state at the moment of defeat; after-duel card
        // effects can change these before the consequences below are applied.
        const loserTowerLevel = loser.towerLevel;
        const winnerTowerLevel = winner.towerLevel;
        const bottomBenchPenalty = this.losesLifeForBottomLoss(loser);
        const upsetPenalty = this.losesLifeForUpsetLoss(loserTowerLevel, winnerTowerLevel);
        // The outcome's life damage: the fixed penalties above, plus a term for the
        // vertical distance between the two players on the Tower. The further apart
        // they stand, the harder the defeat lands.
        const verticalDistance = Math.abs(loserTowerLevel - winnerTowerLevel);
        const verticalLifeDamage = Math.max(0, Math.floor(verticalDistance * this.cfg.verticalLifeDamagePerLevel));
        if (outcome.carry?.attacker !== undefined)
            this.#duelCarry.set(attacker.id, outcome.carry.attacker);
        if (outcome.carry?.defender !== undefined)
            this.#duelCarry.set(defender.id, outcome.carry.defender);
        const battleIndex = outcome.battle === undefined ? -1 : this.battles.length;
        if (outcome.battle !== undefined)
            this.battles.push(outcome.battle);
        this.#combatStanding.delete(loser.id);
        const decided = outcome.reason === 'checkmate'
            ? 'checkmates'
            : outcome.reason === 'stalemate'
                ? 'beats on health left'
                : outcome.reason === 'draw'
                    ? 'is given, as defender, a drawn duel against'
                    : 'beats';
        this.#emit('duel', `${winner.name} ${decided} ${loser.name}.`, {
            attacker: attacker.id,
            defender: defender.id,
            winner: winner.id,
            loser: loser.id,
            attackerPower: outcome.attackerPower,
            defenderPower: outcome.defenderPower,
            reason: DUEL_REASON[outcome.reason],
            ...(battleIndex < 0 ? {} : { battle: battleIndex }),
        });
        if (this.cfg.checkmateCostsLife)
            this.#loseLife(loser, 'checkmated');
        this.#applyPlayedCards(winner, loser, outcome.played);
        this.#gainFromVictory(winner, outcome.played);
        if (!winner.eliminated)
            this.#rewardDuelVictory(winner, loser, loserTowerLevel, outcome, attacker.id);
        if (bottomBenchPenalty && !loser.eliminated) {
            for (let i = 0; i < this.cfg.bottomLossLifeOverHalfBench && !loser.eliminated; i++) {
                this.#loseLife(loser, 'lost a duel at the bottom of the Tower with an over-half-full bench');
            }
        }
        if (upsetPenalty && !loser.eliminated) {
            for (let i = 0; i < this.cfg.upsetLossLife && !loser.eliminated; i++) {
                this.#loseLife(loser, 'lost a duel to a rival standing lower on the Tower');
            }
        }
        if (verticalLifeDamage > 0 && !loser.eliminated) {
            const levels = verticalDistance === 1 ? 'level' : 'levels';
            for (let i = 0; i < verticalLifeDamage && !loser.eliminated; i++) {
                this.#loseLife(loser, `lost a duel to a rival standing ${verticalDistance} Tower ${levels} away`);
            }
        }
    }
    /**
     * The life damage a duel outcome deals the loser, before after-duel card
     * effects: the fixed defeat penalties, plus the vertical distance between
     * the two players on the Tower, one life per level apart by default.
     */
    duelLifeDamage(loser, winner) {
        let damage = 0;
        if (this.losesLifeForBottomLoss(loser))
            damage += this.cfg.bottomLossLifeOverHalfBench;
        if (this.losesLifeForUpsetLoss(loser.towerLevel, winner.towerLevel))
            damage += this.cfg.upsetLossLife;
        damage += Math.max(0, Math.floor(Math.abs(loser.towerLevel - winner.towerLevel) * this.cfg.verticalLifeDamagePerLevel));
        return Math.max(0, damage);
    }
    /**
     * How decisively a duel was won, as a share in per-mille of the victory
     * reward. A checkmate is worth more than a win on health left. Health kept
     * compared with the loser adds up to another share, and a checkmate that
     * lands before the timeline runs out adds a little for speed. The placeholder
     * strength comparison and a drawn duel add nothing. The total never passes
     * `victoryDecisivenessBonus`.
     */
    decisivenessBonus(outcome, attackerId) {
        const cap = this.cfg.victoryDecisivenessBonus;
        if (cap <= 0 || outcome.reason === 'strength' || outcome.reason === 'draw')
            return 0;
        let bonus = outcome.reason === 'checkmate' ? 400 : 200;
        // Health left at the end of a temporal duel, for whoever won and lost.
        if (outcome.battle !== undefined) {
            const winnerHealth = Math.max(0, outcome.winnerId === attackerId ? outcome.attackerPower : outcome.defenderPower);
            const loserHealth = Math.max(0, outcome.loserId === attackerId ? outcome.attackerPower : outcome.defenderPower);
            const total = winnerHealth + loserHealth;
            if (total > 0)
                bonus += Math.floor((Math.max(0, winnerHealth - loserHealth) * 400) / total);
            const duration = outcome.battle.setup.durationTicks;
            if (outcome.reason === 'checkmate' && duration > 0)
                bonus += Math.floor((Math.max(0, duration - outcome.battle.ticks) * 200) / duration);
        }
        return Math.min(cap, bonus);
    }
    /** Pay the victor money and ascension points from the loser's Tower level, more for a decisive win. */
    #rewardDuelVictory(winner, loser, loserTowerLevel, outcome, attackerId) {
        const base = this.victoryReward(loserTowerLevel);
        if (base.money <= 0 && base.ascension <= 0)
            return;
        const decisiveness = this.decisivenessBonus(outcome, attackerId);
        const reward = {
            money: Math.floor((base.money * (1000 + decisiveness)) / 1000),
            ascension: Math.floor((base.ascension * (1000 + decisiveness)) / 1000),
        };
        winner.money += reward.money;
        winner.towerProgress += reward.ascension;
        const forWin = decisiveness > 0 ? `, plus ${Math.floor(decisiveness / 10)}% for a decisive win` : '';
        this.#emit('victory-reward', `${winner.name} earns $${reward.money} and ${reward.ascension} ascension point${reward.ascension === 1 ? '' : 's'} for defeating ${loser.name} (Tower L${loserTowerLevel})${forWin}.`, {
            player: winner.id,
            loser: loser.id,
            towerLevel: loserTowerLevel,
            money: reward.money,
            ascension: reward.ascension,
            decisiveness,
        });
    }
    /**
     * Resolve the remaining combat phase with the configured duel resolver.
     * Interactive play instead walks `nextCombatDuel` and `resolveCombatDuel`.
     */
    runCombat() {
        this.beginCombat();
        for (;;) {
            const duel = this.nextCombatDuel();
            if (duel === null)
                break;
            const attacker = this.player(duel.attackerId);
            const defender = this.player(duel.defenderId);
            const outcome = this.#resolver(attacker, defender, this.content, this.rng, this.duelCarryFor(attacker.id, defender.id));
            const problem = this.resolveCombatDuel(outcome);
            if (problem !== null)
                throw new Error(problem);
        }
    }
    /** Apply end-of-round Tower collapse after combat. */
    finishRound() {
        this.#collapseCheck();
    }
    /** Decides the winner from whoever is left. */
    finish() {
        const alive = this.active();
        if (alive.length === 1) {
            this.winnerId = alive[0]?.id ?? null;
            this.endReason = 'escape';
            if (this.winnerId !== null) {
                this.#emit('escaped', `${this.player(this.winnerId).name} escapes the repeating eternity.`, {
                    player: this.winnerId,
                });
            }
        }
        else {
            this.winnerId = this.#stalemateWinner(alive)?.id ?? null;
            this.endReason = 'stalemate';
            this.#emit('stalemate', 'The round limit was reached. The match is decided by Tower level.', {
                player: this.winnerId ?? -1,
            });
        }
        this.phase = 'ended';
    }
    /** A fingerprint of everything that happened. Equal inputs give an equal hash. */
    get hash() {
        return toHex8(this.#hasher.value);
    }
    // ---------- Things a player may do ----------
    /**
     * Raise the bid on a lot. Returns null when the bid was accepted, otherwise
     * the reason it was refused.
     */
    bid(playerId, lotId, amount) {
        if (this.phase !== 'auction')
            return 'not in the auction phase';
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        const lot = this.lots.find((l) => l.id === lotId);
        if (!lot)
            return 'no such lot';
        if (lot.sellerId === playerId)
            return 'cannot bid on your own unit';
        if (!Number.isInteger(amount))
            return 'bid must be a whole number';
        const top = this.topBid(lot);
        const required = (top?.amount ?? 0) + (top ? this.cfg.minIncrement : this.cfg.minBid);
        if (amount < required)
            return `bid must be at least ${required}`;
        const alreadyTop = top?.playerId === playerId;
        // A player with no free bench slot may not bid. Raising your own top bid
        // does not take a second slot.
        if (!alreadyTop && this.freeBench(playerId) <= 0)
            return 'no free bench slot';
        const released = alreadyTop ? (top?.amount ?? 0) : 0;
        if (amount > player.money - this.committed(playerId) + released)
            return 'not enough money';
        // A blind summon stays hidden until someone competes for it.
        const rivalled = lot.bids.length > 0;
        if (alreadyTop)
            lot.bids.pop();
        lot.bids.push({ playerId, amount, tick: this.tick });
        lot.lastBidTick = this.tick;
        lot.bidlessRounds = 0;
        if (rivalled)
            lot.revealed = true;
        this.#emit('bid', `${player.name} bids ${amount} on ${lot.unit.card.name}.`, {
            player: playerId,
            lot: lot.id,
            amount,
        });
        return null;
    }
    /**
     * Pay to summon a unit nobody has seen. An auctioneer with bench room keeps it
     * at once. Anyone else starts an auction for it with themselves as first bidder.
     */
    blindSummon(playerId, amount) {
        if (this.phase !== 'auction')
            return 'not in the auction phase';
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        if (!Number.isInteger(amount) || amount < this.cfg.minBid) {
            return `a summon costs at least ${this.cfg.minBid}`;
        }
        if (this.freeBench(playerId) <= 0)
            return 'no free bench slot';
        if (amount > player.money - this.committed(playerId))
            return 'not enough money';
        const character = this.content.character(player.characterId);
        const preferColor = character.colorless === true ? undefined : character.primary;
        const unit = makeUnit(this.content, this.rng, this.#nextUnitId++, this.maxTowerLevel(), preferColor);
        if (player.isAuctioneer && this.benchLoad(player) + this.pendingWins(playerId) < this.benchSlotsFor(player)) {
            player.money -= amount;
            player.towerProgress += amount;
            unit.lastAuctionValue = amount;
            player.bench.push(unit);
            this.#emit('summon-to-bench', `${player.name}, as auctioneer, summons a unit to the bench for ${amount}.`, {
                player: playerId,
                unit: unit.id,
                amount,
            });
            return null;
        }
        const lot = this.#openLot(unit, null, player.isAuctioneer ? playerId : null, false);
        this.#emit('blind-summon', `${player.name} summons an unseen unit into the auction for ${amount}.`, {
            player: playerId,
            lot: lot.id,
            amount,
        });
        return this.bid(playerId, lot.id, amount);
    }
    /**
     * Throw away a unit. Anyone may do this. A share of its value is refunded as
     * money and another share becomes experience shared by the remaining cards.
     */
    deleteUnit(playerId, unitId) {
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        for (const list of [player.bench, player.summons]) {
            const index = list.findIndex((u) => u.id === unitId);
            if (index >= 0) {
                const unit = list.splice(index, 1)[0];
                const value = deletionValue(unit);
                const refund = Math.floor((value * this.cfg.deleteRefundPermille) / 1000);
                const xpPool = Math.floor((value * this.cfg.deleteXpPermille) / 1000);
                if (refund > 0)
                    player.money += refund;
                const remaining = [...player.bench, ...player.summons];
                const share = remaining.length > 0 ? Math.floor(xpPool / remaining.length) : 0;
                if (share > 0)
                    for (const other of remaining)
                        this.#gainExperience(player, other, share);
                const extras = [];
                if (refund > 0)
                    extras.push(`refunds $${refund}`);
                if (share > 0)
                    extras.push(`${share} experience goes to each of ${remaining.length} remaining card${remaining.length === 1 ? '' : 's'}`);
                this.#emit('unit-deleted', `${player.name} deletes ${unit.card.name}${extras.length > 0 ? `: ${extras.join('; ')}` : ''}.`, {
                    player: playerId,
                    unit: unit.id,
                    refund,
                    xp: share,
                    xpPool,
                });
                return null;
            }
        }
        return 'unit is not held';
    }
    /** The auctioneer puts one of their own benched units up for auction. */
    listBenchedUnit(playerId, unitId) {
        if (this.phase !== 'auction')
            return 'not in the auction phase';
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        if (!player.isAuctioneer)
            return 'only the auctioneer may sell benched units';
        const index = player.bench.findIndex((u) => u.id === unitId);
        if (index < 0)
            return 'unit is not on the bench';
        const unit = player.bench.splice(index, 1)[0];
        this.#openLot(unit, playerId, playerId, true);
        this.#emit('listed', `${player.name} puts their ${unit.card.name} up for auction.`, {
            player: playerId,
            unit: unit.id,
        });
        return null;
    }
    /** Buy ascension points directly with money during the auction phase. */
    buyAscension(playerId, points = 1) {
        if (this.phase !== 'auction')
            return 'not in the auction phase';
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        if (!Number.isInteger(points) || points <= 0)
            return 'ascension points must be a positive whole number';
        if (player.towerLevel >= this.cfg.maxTowerLevel)
            return 'already at the top of the Tower';
        const cost = points * this.cfg.ascensionPointCost;
        if (cost > player.money - this.committed(playerId))
            return 'not enough money';
        player.money -= cost;
        player.towerProgress += points;
        this.#emit('buy-ascension', `${player.name} buys ${points} ascension point${points === 1 ? '' : 's'} for $${cost}.`, {
            player: playerId,
            points,
            cost,
        });
        return null;
    }
    /** Climb one level of the Tower. Only the auctioneer can, and only after enough payments. */
    ascend(playerId) {
        if (this.phase !== 'auction')
            return 'not in the auction phase';
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        const problem = this.#cannotAscend(player);
        if (problem)
            return problem;
        player.towerProgress -= this.ascendCost(player.towerLevel);
        player.towerLevel += 1;
        this.#emit('ascend', `${player.name} ascends the Tower to level ${player.towerLevel}.`, {
            player: playerId,
            level: player.towerLevel,
        });
        return null;
    }
    // ---------- Things a player may ask ----------
    player(playerId) {
        const player = this.players[playerId];
        if (!player)
            throw new Error(`No player with id ${playerId}`);
        return player;
    }
    character(player) {
        return this.content.character(player.characterId);
    }
    active() {
        return this.players.filter((p) => !p.eliminated);
    }
    topBid(lot) {
        return lot.bids.at(-1);
    }
    /** Sum of a player's current highest bids. Money that is already spoken for. */
    committed(playerId) {
        let total = 0;
        for (const lot of this.lots) {
            const top = this.topBid(lot);
            if (top?.playerId === playerId)
                total += top.amount;
        }
        return total;
    }
    /** Auctions this player is currently winning. */
    pendingWins(playerId) {
        let count = 0;
        for (const lot of this.lots)
            if (this.topBid(lot)?.playerId === playerId)
                count += 1;
        return count;
    }
    /** Bench capacity for this player: the base slots plus any Tower-level scaling. */
    benchSlotsFor(player) {
        return this.cfg.benchSlots + this.cfg.benchSlotsPerTowerLevel * player.towerLevel;
    }
    /** Bench slots that are not taken and not promised to an auction being won. */
    freeBench(playerId) {
        const player = this.player(playerId);
        return this.benchSlotsFor(player) - this.benchLoad(player) - this.pendingWins(playerId);
    }
    /**
     * Bench slots a player's cards take. Every card takes one, and a card can
     * cost more as one of its costs. An entry card takes none: it is the shape
     * of the arena its fighter brings, not a card to play, so it does not make
     * the bench heavy.
     */
    benchLoad(player) {
        return player.bench.reduce((sum, unit) => sum + (isEntryCard(unit.card) ? 0 : 1 + benchSlotsCost(unit.card.costs)), 0);
    }
    ascendCost(level) {
        return this.cfg.ascendBaseCost * (level + 1);
    }
    /** Victory reward for defeating a player whose Tower level was `loserLevel`. */
    victoryReward(loserLevel) {
        const level = Math.max(0, Math.floor(loserLevel));
        return {
            money: Math.max(0, this.cfg.victoryMoneyBase + this.cfg.victoryMoneyPerLoserLevel * level),
            ascension: Math.max(0, this.cfg.victoryAscensionBase + this.cfg.victoryAscensionPerLoserLevel * level),
        };
    }
    /** Whether this loser is subject to the bottom-of-the-Tower over-half-full-bench life loss. */
    losesLifeForBottomLoss(loser) {
        if (this.cfg.bottomLossLifeOverHalfBench <= 0)
            return false;
        if (loser.towerLevel !== 0)
            return false;
        return this.benchLoad(loser) * 2 > this.benchSlotsFor(loser);
    }
    /**
     * Whether a duel loser standing on `loserLevel` loses a life for being beaten
     * by a rival standing on `winnerLevel`. Only a loss to someone lower counts.
     */
    losesLifeForUpsetLoss(loserLevel, winnerLevel) {
        return this.cfg.upsetLossLife > 0 && loserLevel > winnerLevel;
    }
    maxTowerLevel() {
        return this.players.reduce((best, p) => (p.eliminated ? best : Math.max(best, p.towerLevel)), 0);
    }
    canAscend(playerId) {
        const player = this.players[playerId];
        return !!player && !player.eliminated && this.#cannotAscend(player) === null;
    }
    /** A plain-data copy of the state, for reports and replays. */
    snapshot() {
        return {
            round: this.round,
            tick: this.tick,
            auctioneerId: this.auctioneerId,
            winnerId: this.winnerId,
            endReason: this.endReason,
            players: this.players.map((p) => ({
                id: p.id,
                characterId: p.characterId,
                money: p.money,
                lives: p.lives,
                towerLevel: p.towerLevel,
                towerProgress: p.towerProgress,
                bench: p.bench.map((u) => u.card.name),
                eliminated: p.eliminated,
                eliminatedRound: p.eliminatedRound,
            })),
        };
    }
    // ---------- Internals ----------
    #setup() {
        const count = this.cfg.playerCount;
        const baseCast = [...this.content.characters.values()];
        const human = this.#options.human;
        const humanId = this.humanPlayerId;
        let humanCharacter;
        let starterOverride;
        let seatCast;
        if (human !== undefined && humanId !== null) {
            starterOverride = human.starterCards;
            let botPool = baseCast;
            if (human.character !== undefined) {
                humanCharacter = human.character;
                this.content.register(humanCharacter);
                botPool = baseCast.filter((character) => character.id !== humanCharacter?.id);
            }
            else if (human.archetype !== undefined) {
                humanCharacter = archetypeFighter(human.archetype).character;
                this.content.register(humanCharacter);
            }
            else if (human.random === true) {
                const random = randomFighter(this.rng, 1000 + humanId, 'varied');
                humanCharacter = { ...random.character, id: `random:${humanId}`, title: 'Uncoloured', colorless: true };
                this.content.register(humanCharacter);
            }
            else if (human.characterId !== undefined) {
                humanCharacter = this.content.characters.get(human.characterId);
                if (!humanCharacter)
                    throw new Error(`Unknown human character: ${human.characterId}`);
                botPool = baseCast.filter((character) => character.id !== humanCharacter?.id);
            }
            else {
                const shuffled = this.rng.shuffle(baseCast);
                humanCharacter = shuffled[0];
                botPool = baseCast.filter((character) => character.id !== humanCharacter?.id);
            }
            const shuffledPool = this.rng.shuffle(botPool);
            const others = [...shuffledPool, ...baseCast];
            let otherIndex = 0;
            seatCast = [];
            for (let i = 0; i < count; i++) {
                if (i === humanId)
                    seatCast.push(humanCharacter);
                else
                    seatCast.push(others[otherIndex++ % Math.max(1, others.length)]);
            }
        }
        else {
            const cast = count <= baseCast.length ? this.rng.shuffle(baseCast) : baseCast;
            seatCast = [];
            for (let i = 0; i < count; i++)
                seatCast.push(cast[i % cast.length]);
        }
        for (let i = 0; i < count; i++) {
            const character = seatCast[i];
            const bench = this.#starterUnits(character, human !== undefined && i === humanId ? starterOverride : undefined);
            this.players.push({
                id: i,
                name: human !== undefined && i === humanId ? (human.name ?? 'You') : `P${i + 1}`,
                characterId: character.id,
                money: this.cfg.startingMoney,
                lives: this.cfg.lives,
                towerLevel: 0,
                towerProgress: 0,
                bench,
                summons: [],
                isAuctioneer: false,
                eliminated: false,
                eliminatedRound: null,
                wonExternalThisRound: false,
                descentShields: 0,
                maxHealthBonus: 0,
                maxEnergyBonus: 0,
            });
        }
        this.#emit('setup', `${count} players enter the Tower.`, { players: count });
        // The loop has run before: one player already holds the auctioneer's seat.
        const first = this.rng.intBelow(count);
        this.#seatAuctioneer(this.players[first]);
    }
    #seatAuctioneer(player) {
        const previous = this.auctioneerId === null ? null : this.player(this.auctioneerId);
        if (previous && previous !== player)
            previous.isAuctioneer = false;
        player.isAuctioneer = true;
        this.auctioneerId = player.id;
        this.#emit('auctioneer', `${player.name} is the auctioneer.`, { player: player.id });
    }
    /** A starter card, the character's entry card and its signature actions, all held as ordinary bench cards. */
    #starterUnits(character, override) {
        if (override !== undefined) {
            return override.map((example) => ({
                id: this.#nextUnitId++,
                card: cardOfExample(example),
                level: 1,
                xp: 0,
                lastAuctionValue: 0,
            }));
        }
        const units = [this.#starterUnit(character)];
        // The entry card of the character's colour reshapes the arena at the start
        // of every duel, for as long as the player keeps it on the bench.
        const entry = character.colorless === true ? undefined : this.content.entryOf(character.primary);
        if (entry !== undefined)
            units.push({ id: this.#nextUnitId++, card: cardOfExample(entry), level: 1, xp: 0, lastAuctionValue: 0 });
        for (const action of this.content.signatureOf(character.id)) {
            units.push({ id: this.#nextUnitId++, card: cardOfExample(action), level: 1, xp: 0, lastAuctionValue: 0 });
        }
        return units;
    }
    /**
     * One foundational card in the character's own colour, generated like any
     * other, so that round one is not fought bare-handed. An uncoloured fighter
     * gets a random-colour starter instead.
     */
    #starterUnit(character) {
        const card = generateCard(this.rng, this.content.examples, {
            towerLevel: 0,
            tier: 'foundational',
            ...(character.colorless === true ? {} : { color: character.primary }),
        });
        return { id: this.#nextUnitId++, card, level: 1, xp: 0, lastAuctionValue: 0 };
    }
    #runRound() {
        this.beginRound();
        this.#runAuction();
        if (this.active().length > 1)
            this.runCombat();
        this.finishRound();
    }
    #runAuction() {
        if (this.cfg.auctionTicks <= 0) {
            this.#auctionActive = false;
            this.tick = this.#auctionStartTick;
            this.#closeAuction();
            return;
        }
        while (this.stepAuction()) {
            // Each step processes one auction tick and settles quiet lots.
        }
    }
    #closeAuction() {
        for (const lot of [...this.lots]) {
            if (lot.bids.length > 0)
                this.#settle(lot);
            else
                this.#passUnbid(lot);
        }
        const auctioneer = this.auctioneerId === null ? null : this.player(this.auctioneerId);
        if (auctioneer && !auctioneer.wonExternalThisRound) {
            this.#descend(auctioneer, 'won no auction this round');
        }
    }
    /**
     * A lot nobody bid on when the auction closes leaves the auction: the card is
     * lost. Nobody descends or loses a life for it, whoever introduced it. A lot
     * that opened less than one bid gap before the close has not had a fair
     * chance, so it waits for the next round instead.
     */
    #passUnbid(lot) {
        if (this.tick - lot.openedTick < this.cfg.bidGapTicks) {
            lot.bidlessRounds += 1;
            this.#emit('lot-passed', `No bids on ${lot.unit.card.name}. It opened late and waits for another round.`, {
                lot: lot.id,
                unit: lot.unit.id,
            });
            return;
        }
        this.#removeLot(lot);
        this.#emit('unit-destroyed', `${lot.unit.card.name} went unbid and is removed from the auction.`, {
            lot: lot.id,
            unit: lot.unit.id,
            introducedBy: lot.introducerId ?? -1,
        });
    }
    #settle(lot) {
        const top = this.topBid(lot);
        if (!top)
            return;
        const buyer = this.player(top.playerId);
        const auctioneer = this.auctioneerId === null ? null : this.player(this.auctioneerId);
        const seller = lot.sellerId === null ? null : this.player(lot.sellerId);
        this.#removeLot(lot);
        // Money route: an ordinary winner pays the auctioneer. The auctioneer's own
        // payments go to the Tower. A sale by the auctioneer pays the auctioneer.
        let route = 'leaves the game';
        buyer.money -= top.amount;
        if (buyer.isAuctioneer) {
            buyer.towerProgress += top.amount;
            route = 'goes to the Tower';
        }
        else {
            const recipient = seller ?? auctioneer;
            if (recipient && recipient !== buyer) {
                recipient.money += top.amount;
                route = `goes to ${recipient.name}`;
            }
        }
        lot.unit.lastAuctionValue = top.amount;
        buyer.bench.push(lot.unit);
        if (buyer.isAuctioneer && lot.sellerId !== buyer.id)
            buyer.wonExternalThisRound = true;
        this.#emit('sold', `${buyer.name} wins ${lot.unit.card.name} for ${top.amount}, which ${route}.`, {
            buyer: buyer.id,
            unit: lot.unit.id,
            amount: top.amount,
            toTower: buyer.isAuctioneer ? 1 : 0,
        });
    }
    #openLot(unit, sellerId, introducerId, revealed) {
        const lot = {
            id: this.#nextLotId++,
            unit,
            sellerId,
            introducerId,
            revealed,
            openedRound: this.round,
            openedTick: this.tick,
            lastBidTick: this.tick,
            bids: [],
            bidlessRounds: 0,
        };
        this.lots.push(lot);
        if (revealed) {
            this.#emit('lot-opened', `${unit.card.name}, a ${unit.card.rarity} ${unit.card.color} card, is put up for auction.`, {
                lot: lot.id,
                unit: unit.id,
            });
        }
        return lot;
    }
    #removeLot(lot) {
        const index = this.lots.indexOf(lot);
        if (index >= 0)
            this.lots.splice(index, 1);
    }
    #cannotAscend(player) {
        if (!player.isAuctioneer)
            return 'only the auctioneer may ascend';
        if (player.towerLevel >= this.cfg.maxTowerLevel)
            return 'already at the top of the Tower';
        if (player.towerProgress < this.ascendCost(player.towerLevel)) {
            return `needs ${this.ascendCost(player.towerLevel) - player.towerProgress} more paid to the Tower`;
        }
        return null;
    }
    /**
     * Fall one Tower level. The payments that bought the lost ground become
     * experience for the player's units. At the bottom of the Tower there is no
     * level left to lose, so a life is lost instead.
     */
    #descend(player, reason) {
        if (player.eliminated)
            return;
        if (player.descentShields > 0) {
            player.descentShields -= 1;
            this.#emit('descent-shielded', `${player.name} is shielded from a descent (${reason}).`, { player: player.id });
            return;
        }
        if (player.towerLevel > 0) {
            const lost = this.ascendCost(player.towerLevel - 1) + player.towerProgress;
            player.towerLevel -= 1;
            player.towerProgress = 0;
            const units = [...player.bench, ...player.summons];
            const share = units.length > 0 ? Math.floor(lost / units.length) : 0;
            for (const unit of units)
                this.#gainExperience(player, unit, share);
            this.#emit('descend', `${player.name} descends the Tower to level ${player.towerLevel} (${reason}). ${share} experience goes to each unit.`, {
                player: player.id,
                level: player.towerLevel,
                xp: share,
            });
            return;
        }
        this.#loseLife(player, `already at the bottom of the Tower, and ${reason}`);
    }
    #loseLife(player, reason) {
        player.lives -= 1;
        this.#lifeLostThisRound = true;
        this.#emit('life-lost', `${player.name} loses a life: ${reason}. ${Math.max(player.lives, 0)} left.`, {
            player: player.id,
            lives: Math.max(player.lives, 0),
        });
        if (player.lives <= 0)
            this.#eliminate(player);
    }
    /**
     * The Tower collapses from the bottom when a match stalls. After enough
     * rounds in a row in which nobody lost a life, the lowest level is lost.
     */
    #collapseCheck() {
        if (this.cfg.collapseQuietRounds <= 0)
            return;
        if (this.#lifeLostThisRound) {
            this.#quietRounds = 0;
            return;
        }
        this.#quietRounds += 1;
        if (this.#quietRounds < this.cfg.collapseQuietRounds)
            return;
        this.#quietRounds = 0;
        this.#collapse();
    }
    /**
     * Everyone standing on the lowest level loses a life. The levels above it
     * move down one, so a player who does not keep climbing is caught next time.
     */
    #collapse() {
        const caught = this.active().filter((p) => p.towerLevel === 0);
        for (const player of this.active()) {
            if (player.towerLevel > 0)
                player.towerLevel -= 1;
        }
        this.#emit('tower-collapse', `The bottom of the Tower collapses. ${caught.length} player${caught.length === 1 ? '' : 's'} standing there lose${caught.length === 1 ? 's' : ''} a life.`, {
            players: caught.length,
        });
        for (const player of caught)
            this.#loseLife(player, 'the bottom of the Tower collapsed');
    }
    /** Experience makes a card rise one level for every hundred points, up to level fifteen. */
    #gainExperience(player, unit, amount) {
        unit.xp += amount;
        while (unit.xp >= 100 && unit.level < 15) {
            unit.xp -= 100;
            unit.level += 1;
            this.#emit('card-level', `${unit.card.name} reaches level ${unit.level}.`, { player: player.id, unit: unit.id, level: unit.level });
        }
    }
    /** The winner's cards that were played in the duel learn from the victory. Nobody else's do. */
    #gainFromVictory(winner, played) {
        if (this.cfg.duelVictoryXp <= 0 || winner.eliminated)
            return;
        for (const entry of played) {
            if (entry.playerId !== winner.id || entry.unitId === null)
                continue;
            const unit = winner.bench.find((held) => held.id === entry.unitId);
            if (unit)
                this.#gainExperience(winner, unit, this.cfg.duelVictoryXp);
        }
    }
    #eliminate(player) {
        if (player.eliminated)
            return;
        player.eliminated = true;
        player.eliminatedRound = this.round;
        for (const lot of this.lots)
            lot.bids = lot.bids.filter((bid) => bid.playerId !== player.id);
        if (player.isAuctioneer) {
            player.isAuctioneer = false;
            this.auctioneerId = null;
        }
        this.#emit('eliminated', `${player.name} is eliminated.`, { player: player.id });
    }
    /**
     * Combat round. Every player still standing attacks the target they want most.
     * The loser of each duel is checkmated and leaves the round. The last player
     * left wins the round and becomes the auctioneer.
     */
    #finishCombat() {
        this.#combatActive = false;
        this.#combatPending = null;
        const standing = this.#combatStanding;
        let roundWinner;
        if (standing.size === 1) {
            roundWinner = this.player([...standing][0]);
        }
        else {
            // More than one player left after every wave: the highest total of last
            // auction values among their units wins.
            let best = -1;
            for (const id of standing) {
                const candidate = this.player(id);
                const value = [...candidate.bench, ...candidate.summons].reduce((sum, u) => sum + u.lastAuctionValue, 0);
                if (value > best) {
                    best = value;
                    roundWinner = candidate;
                }
            }
            this.#emit('tiebreak', `${roundWinner?.name ?? 'Nobody'} wins the round on auction value.`, {
                player: roundWinner?.id ?? -1,
                value: best,
            });
        }
        if (!roundWinner)
            return;
        this.#seatAuctioneer(roundWinner);
        this.#emit('round-winner', `${roundWinner.name} wins the round and becomes the auctioneer.`, {
            player: roundWinner.id,
        });
    }
    /**
     * Apply what the cards played in the duel cost and do once the duel is over.
     *
     * A card's costs in the match are paid by the player who played it. Its
     * effects after the battle name the duel's winner or loser, so the player
     * who played it can be the one an effect falls on.
     */
    #applyPlayedCards(winner, loser, played) {
        for (const entry of played) {
            const owner = this.player(entry.playerId);
            const index = entry.unitId === null ? -1 : owner.bench.findIndex((u) => u.id === entry.unitId);
            const unit = index >= 0 ? owner.bench[index] : undefined;
            const card = unit?.card ?? this.content.signatureOf(owner.characterId).find((action) => action.id === entry.signatureId);
            if (!card || owner.eliminated || winner.eliminated || loser.eliminated)
                continue;
            for (const cost of card.costs) {
                if (cost.kind === 'life') {
                    this.#emit('card-cost', `${owner.name} pays a life to play ${card.name}.`, { player: owner.id, cost: 0 });
                    this.#loseLife(owner, `playing ${card.name}`);
                }
                else if (unit && cost.kind === 'sacrifice') {
                    // The least valuable other card on the bench is destroyed as fuel.
                    const fuel = owner.bench
                        .filter((held) => held !== unit)
                        .sort((a, b) => a.lastAuctionValue - b.lastAuctionValue || a.level - b.level || a.id - b.id)[0];
                    if (fuel) {
                        owner.bench.splice(owner.bench.indexOf(fuel), 1);
                        this.#emit('card-cost', `${fuel.card.name} is destroyed to fuel ${card.name}.`, { player: owner.id, cost: 1, unit: fuel.id });
                    }
                }
            }
            if (owner.eliminated || winner.eliminated || loser.eliminated)
                continue;
            for (const effect of card.effects) {
                if (isAfterBattle(effect))
                    this.#afterBattle(effect, winner, loser, owner, card.name);
            }
            // A card lost within the match, or beyond it, leaves the bench when it is played.
            const at = unit ? owner.bench.indexOf(unit) : -1;
            if (unit && at >= 0 && card.costs.some((cost) => cost.kind === 'lost' && cost.scope !== 'duel')) {
                owner.bench.splice(at, 1);
                this.#emit('unit-consumed', `${card.name} was used up by the duel.`, { player: owner.id, unit: unit.id });
            }
        }
    }
    /** One effect that acts after a duel. */
    #afterBattle(effect, winner, loser, owner, name) {
        const named = effect.target === 'winner' ? winner : loser;
        const other = effect.target === 'winner' ? loser : winner;
        const role = effect.target;
        switch (effect.kind) {
            case 'lose-life': {
                this.#emit('after-duel', `${owner.name} played ${name}, which costs the duel's ${role} a life.`, { player: named.id, effect: 0 });
                this.#loseLife(named, `a card played by ${owner.name} in the duel`);
                return;
            }
            case 'money': {
                const amount = Math.min(effect.amount, named.money);
                named.money -= amount;
                other.money += amount;
                this.#emit('after-duel', `${named.name} pays ${other.name} ${amount} after the duel, from ${name} that ${owner.name} played.`, {
                    player: named.id,
                    effect: 1,
                    amount,
                });
                return;
            }
            case 'unit': {
                const taken = [...named.bench].sort((a, b) => b.lastAuctionValue - a.lastAuctionValue || b.level - a.level || b.id - a.id)[0];
                if (!taken)
                    return;
                const takenName = taken.card.name;
                named.bench.splice(named.bench.indexOf(taken), 1);
                if (effect.mode === 'take' && this.benchLoad(other) + 1 <= this.benchSlotsFor(other)) {
                    other.bench.push(taken);
                    this.#emit('after-duel', `${other.name} takes ${takenName} from ${named.name} after the duel, from ${name} that ${owner.name} played.`, {
                        player: named.id,
                        effect: 2,
                        mode: 1,
                        unit: taken.id,
                    });
                }
                else {
                    this.#emit('after-duel', `${takenName} is destroyed after the duel, from ${name} that ${owner.name} played.`, {
                        player: named.id,
                        effect: 2,
                        mode: 0,
                        unit: taken.id,
                    });
                }
                return;
            }
            case 'tower': {
                if (effect.mode === 'shield') {
                    named.descentShields += 1;
                    this.#emit('after-duel', `${named.name} is shielded from their next descent, from ${name} that ${owner.name} played.`, {
                        player: named.id,
                        effect: 3,
                        mode: 1,
                    });
                    return;
                }
                this.#emit('after-duel', `${named.name} goes down a Tower level after the duel, from ${name} that ${owner.name} played.`, {
                    player: named.id,
                    effect: 3,
                    mode: 0,
                });
                this.#descend(named, 'a card played in a duel');
                return;
            }
            case 'stats': {
                named.maxHealthBonus += effect.maxHealth;
                named.maxEnergyBonus += effect.maxEnergy;
                this.#emit('after-duel', `${named.name}'s health changes by ${effect.maxHealth} and energy by ${effect.maxEnergy} for the rest of the match, from ${name} that ${owner.name} played.`, {
                    player: named.id,
                    effect: 4,
                    health: effect.maxHealth,
                    energy: effect.maxEnergy,
                });
                return;
            }
        }
    }
    #stalemateWinner(alive) {
        let best;
        for (const p of alive) {
            if (!best ||
                p.towerLevel > best.towerLevel ||
                (p.towerLevel === best.towerLevel && p.lives > best.lives) ||
                (p.towerLevel === best.towerLevel && p.lives === best.lives && p.money > best.money)) {
                best = p;
            }
        }
        return best;
    }
    #emit(type, text, data = {}) {
        const event = {
            seq: this.#seq++,
            tick: this.tick,
            round: this.round,
            phase: this.phase,
            type,
            text,
            data,
        };
        this.events.push(event);
        this.#hasher.text(type);
        for (const key of Object.keys(data).sort()) {
            this.#hasher.text(key);
            this.#hasher.int(data[key]);
        }
    }
}
/** Sum of a card's rarity weight and level. Used for the temporary duel model. */
/** Strength of a card for the placeholder duel. */
export function unitStrength(unit, perLevel) {
    return RARITY_WEIGHT[unit.card.rarity] * perLevel * unit.level;
}
/** The extra bench slots a card's costs make it take. */
export function benchSlotsCost(costs) {
    return costs.reduce((sum, cost) => sum + (cost.kind === 'bench-slots' ? cost.slots : 0), 0);
}
/** Intrinsic value of a card that has never been bought at auction, from rarity and level. */
export function cardIntrinsicValue(unit) {
    return RARITY_WEIGHT[unit.card.rarity] * 10 * unit.level;
}
/** Value a deleted card refunds and turns into experience: its last auction price, or its intrinsic value. */
export function deletionValue(unit) {
    return unit.lastAuctionValue > 0 ? unit.lastAuctionValue : cardIntrinsicValue(unit);
}
