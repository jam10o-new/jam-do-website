import { isAfterBattle } from './card/composition.js';
import { generateCard } from './card/generate.js';
import { Rng } from './rng.js';
import { Hasher, toHex8 } from './hash.js';
import { ContentIndex, RARITY_WEIGHT, makeUnit } from './units.js';
export const DEFAULT_CONFIG = {
    playerCount: 6,
    seed: 1,
    startingMoney: 200,
    lives: 12,
    incomePerUnit: 3,
    benchSlots: 5,
    summonSlots: 3,
    auctionTicks: 600,
    bidGapTicks: 40,
    lotArrivalPerMille: 15,
    minBid: 5,
    minIncrement: 1,
    ascendBaseCost: 60,
    maxTowerLevel: 6,
    maxRounds: 400,
    checkmateCostsLife: false,
    collapseQuietRounds: 8,
    duelVictoryXp: 25,
};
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
    #nextUnitId = 1;
    #nextLotId = 1;
    #seq = 0;
    /** Rounds in a row, up to the end of the last one, in which nobody lost a life. */
    #quietRounds = 0;
    #lifeLostThisRound = false;
    constructor(content, cfg, controller, resolver) {
        this.cfg = cfg;
        this.content = new ContentIndex(content);
        this.rng = new Rng(cfg.seed);
        this.#controller = controller;
        this.#resolver = resolver;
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
        const unit = makeUnit(this.content, this.rng, this.#nextUnitId++, this.maxTowerLevel(), character.primary);
        if (player.isAuctioneer && this.benchLoad(player) + this.pendingWins(playerId) < this.cfg.benchSlots) {
            player.money -= amount;
            player.towerProgress += amount;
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
    /** Throw away a unit. Anyone may do this. Nothing is paid back. */
    deleteUnit(playerId, unitId) {
        const player = this.players[playerId];
        if (!player || player.eliminated)
            return 'no such player';
        for (const list of [player.bench, player.summons]) {
            const index = list.findIndex((u) => u.id === unitId);
            if (index >= 0) {
                const unit = list.splice(index, 1)[0];
                this.#emit('unit-deleted', `${player.name} deletes ${unit.card.name}.`, {
                    player: playerId,
                    unit: unit.id,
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
    /** Bench slots that are not taken and not promised to an auction being won. */
    freeBench(playerId) {
        const player = this.player(playerId);
        return this.cfg.benchSlots - this.benchLoad(player) - this.pendingWins(playerId);
    }
    /** Bench slots a player's cards take. Every card takes one. A card can cost more as one of its costs. */
    benchLoad(player) {
        return player.bench.reduce((sum, unit) => sum + 1 + benchSlotsCost(unit.card.costs), 0);
    }
    ascendCost(level) {
        return this.cfg.ascendBaseCost * (level + 1);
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
        const cast = count <= this.content.characters.size
            ? this.rng.shuffle([...this.content.characters.values()])
            : [...this.content.characters.values()];
        for (let i = 0; i < count; i++) {
            const character = cast[i % cast.length];
            const unit = this.#starterUnit(character);
            this.players.push({
                id: i,
                name: `P${i + 1}`,
                characterId: character.id,
                money: this.cfg.startingMoney,
                lives: this.cfg.lives,
                towerLevel: 0,
                towerProgress: 0,
                bench: [unit],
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
    /**
     * One foundational card in the character's own colour, generated like any
     * other, so that round one is not fought bare-handed.
     */
    #starterUnit(character) {
        const card = generateCard(this.rng, this.content.examples, { towerLevel: 0, color: character.primary, tier: 'foundational' });
        return { id: this.#nextUnitId++, card, level: 1, xp: 0, lastAuctionValue: 0 };
    }
    #runRound() {
        this.round += 1;
        this.phase = 'auction';
        this.#lifeLostThisRound = false;
        for (const p of this.players) {
            p.wonExternalThisRound = false;
            if (p.eliminated)
                continue;
            const income = (p.bench.length + p.summons.length) * this.cfg.incomePerUnit;
            p.money += income;
            this.#emit('income', `${p.name} earns ${income} from ${p.bench.length + p.summons.length} units.`, {
                player: p.id,
                amount: income,
            });
        }
        const auctioneer = this.auctioneerId === null ? null : this.player(this.auctioneerId);
        this.#emit('round-start', auctioneer ? `Round ${this.round}. ${auctioneer.name} is the auctioneer.` : `Round ${this.round}.`, { round: this.round, auctioneer: this.auctioneerId ?? -1 });
        this.#runAuction();
        if (this.active().length > 1)
            this.#runCombat();
        this.#collapseCheck();
    }
    #runAuction() {
        const start = this.tick;
        for (let t = 0; t < this.cfg.auctionTicks; t++) {
            this.tick = start + t;
            if (this.rng.chance(this.cfg.lotArrivalPerMille)) {
                this.#openLot(makeUnit(this.content, this.rng, this.#nextUnitId++, this.maxTowerLevel()), null, null, true);
            }
            this.#controller.act(this);
            for (const lot of [...this.lots]) {
                if (lot.bids.length > 0 && this.tick - lot.lastBidTick >= this.cfg.bidGapTicks)
                    this.#settle(lot);
            }
        }
        this.tick = start + this.cfg.auctionTicks;
        this.#closeAuction();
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
    /** A lot nobody bid on by the end of a round. After two such rounds in a row it is destroyed. */
    #passUnbid(lot) {
        lot.bidlessRounds += 1;
        if (lot.bidlessRounds < 2) {
            this.#emit('lot-passed', `No bids on ${lot.unit.card.name}. It stays for another round.`, {
                lot: lot.id,
                unit: lot.unit.id,
            });
            return;
        }
        this.#removeLot(lot);
        this.#emit('unit-destroyed', `${lot.unit.card.name} went unbid for two rounds and is destroyed.`, {
            lot: lot.id,
            unit: lot.unit.id,
            introducedBy: lot.introducerId ?? -1,
        });
        // An auctioneer whose own offering goes unsold pays for it, if they still hold the role.
        if (lot.introducerId !== null && lot.introducerId === this.auctioneerId) {
            this.#descend(this.player(lot.introducerId), 'a unit they introduced went unbid for two rounds');
        }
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
    #runCombat() {
        this.phase = 'combat';
        const standing = new Set(this.active().map((p) => p.id));
        const waveCount = this.players.length;
        for (let wave = 1; wave <= waveCount && standing.size > 1; wave++) {
            this.#emit('wave', `Wave ${wave}: ${standing.size} players standing.`, { wave, standing: standing.size });
            for (const attackerId of this.rng.shuffle([...standing])) {
                if (!standing.has(attackerId))
                    continue;
                const defenderId = this.#controller
                    .rankTargets(this, attackerId)
                    .find((id) => id !== attackerId && standing.has(id));
                if (defenderId === undefined)
                    continue;
                const attacker = this.player(attackerId);
                const defender = this.player(defenderId);
                const outcome = this.#resolver(attacker, defender, this.content, this.rng);
                const loser = this.player(outcome.loserId);
                const winner = this.player(outcome.winnerId);
                const battleIndex = outcome.battle === undefined ? -1 : this.battles.length;
                if (outcome.battle !== undefined)
                    this.battles.push(outcome.battle);
                standing.delete(loser.id);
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
            }
        }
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
                if (effect.mode === 'take' && this.benchLoad(other) + 1 <= this.cfg.benchSlots) {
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
