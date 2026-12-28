/**
 * Browser-side match session for the client-only player.
 *
 * One human seat plays against computer rivals. Auction ticks and combat
 * waves are stepped one at a time by the host, while a human duel is handed to
 * the same temporal battle Session the standalone battle view uses.
 * Everything here is deterministic and DOM-free, so it runs in a Worker or on
 * the main thread as a fallback.
 *
 * Netcode seam. The match is host-authoritative: the host runs the rules and
 * sends every player what happened, and players only send actions. While the
 * game is played against computer rivals this browser is the host as well as
 * a player, so both roles meet here. A networked host keeps this module and
 * forwards `actMatch` calls to the seat of the player who asked; a networked
 * player does not call `advanceMatch` at all and reads the host's snapshots.
 *
 * There is deliberately no way for a player to pause, skip or end a phase:
 * every player shares the same clock, so none of them could be allowed to.
 */
import { CONTENT } from '../content/examples.js';
import { Bots } from '../core/bots.js';
import { DEFAULT_CONFIG, Match, benchSlotsCost, deletionValue, } from '../core/match.js';
import { skirmishDuel, temporalDuel } from '../core/duel.js';
import { cardHandView, duelOutcomeFromSession, startDuelSession } from './session.js';
/** Routes bot seats to Bots and leaves the human seat alone; owns human target priority. */
export class InteractiveController {
    humanId;
    #bots;
    #botIds;
    #priority = [];
    constructor(humanId, playerCount, bots) {
        this.humanId = humanId;
        this.#bots = bots;
        this.#botIds = [];
        for (let id = 0; id < playerCount; id++)
            if (id !== humanId)
                this.#botIds.push(id);
    }
    act(match) {
        this.#bots.act(match, this.#botIds);
    }
    rankTargets(match, playerId) {
        if (playerId !== this.humanId)
            return this.#bots.rankTargets(match, playerId);
        const alive = match.players.filter((p) => !p.eliminated && p.id !== playerId).map((p) => p.id);
        const ordered = this.#priority.filter((id) => alive.includes(id));
        for (const id of this.#bots.rankTargets(match, playerId)) {
            if (!ordered.includes(id))
                ordered.push(id);
        }
        for (const id of alive)
            if (!ordered.includes(id))
                ordered.push(id);
        return ordered;
    }
    setPriority(order) {
        if (!order.every((id) => Number.isInteger(id)))
            return 'priority must be player ids';
        this.#priority = [...new Set(order)];
        return null;
    }
    get priority() {
        return this.#priority;
    }
}
let nextDuelBattleId = 1;
export function startMatchSession(request = {}) {
    const players = request.players ?? 4;
    if (!Number.isInteger(players) || players < 3 || players > 8)
        throw new Error('a match needs 3 to 8 players');
    const seed = request.seed ?? 1;
    const config = {
        ...DEFAULT_CONFIG,
        playerCount: players,
        seed,
        ...(request.auctionTicks === undefined ? {} : { auctionTicks: request.auctionTicks }),
        ...(request.lotArrivalPerMille === undefined ? {} : { lotArrivalPerMille: request.lotArrivalPerMille }),
    };
    const bots = new Bots();
    const humanId = 0;
    const controller = new InteractiveController(humanId, players, bots);
    const duels = request.duels ?? 'temporal';
    const resolver = duels === 'temporal' ? temporalDuel : skirmishDuel;
    const human = { playerId: humanId, name: 'You' };
    if (request.character !== undefined)
        human.characterId = request.character;
    else if (request.random === true)
        human.random = true;
    else if (request.archetype !== undefined)
        human.archetype = request.archetype;
    else if (request.color !== undefined)
        human.archetype = request.color;
    const match = new Match(CONTENT, config, controller, resolver, { human });
    match.start();
    // Interactive rounds start when the host asks for them, mirroring playRound.
    match.beginRound();
    return {
        match,
        controller,
        humanId,
        duels,
        seed,
        autoDefend: request.autoDefend === true,
        autoAttack: request.autoAttack === true,
        humanBattle: null,
        activeDuel: null,
        duelCounter: 0,
        lockedCards: new Set(),
        unlockedCards: new Set(),
    };
}
/**
 * Cards the human's bot must leave alone in a duel it plays for the human,
 * on attack or on defence: locked cards, plus match consumables by default.
 */
export function humanBotLocks(session) {
    const human = session.match.player(session.humanId);
    const locked = [];
    for (const unit of human.bench) {
        const id = `c${unit.id}`;
        if (session.unlockedCards.has(id))
            continue;
        const consumableForMatch = unit.card.costs.some((cost) => cost.kind === 'lost' && (cost.scope === 'match' || cost.scope === 'beyond'));
        if (session.lockedCards.has(id) || consumableForMatch)
            locked.push(id);
    }
    return locked;
}
/** Resolve a finished human duel back into the match, if one is waiting. */
export function syncHumanBattle(session) {
    const duel = session.activeDuel;
    const battleSession = session.humanBattle;
    if (duel === null || battleSession === null)
        return;
    if (!battleSession.battle.over)
        return;
    const attacker = session.match.player(duel.attackerId);
    const defender = session.match.player(duel.defenderId);
    const outcome = duelOutcomeFromSession(attacker, defender, battleSession);
    const problem = session.match.resolveCombatDuel(outcome);
    if (problem !== null)
        throw new Error(problem);
    session.humanBattle = null;
    session.activeDuel = null;
}
/**
 * Advance one match step: one auction tick while the auction is open, or, once
 * the auction has run out of ticks, begin combat and resolve duels until the
 * human is needed or the round ends. The host's clock calls this; nothing the
 * human does can hold it up. Returns the updated session state.
 */
export function advanceMatch(session) {
    syncHumanBattle(session);
    const match = session.match;
    if (session.activeDuel !== null)
        return matchStateOf(session);
    if (match.phase === 'ended' || match.endReason !== null)
        return matchStateOf(session);
    // Auction phase.
    if (match.auctionOpen) {
        match.stepAuction();
        if (match.auctionOpen)
            return matchStateOf(session);
    }
    if (match.active().length <= 1) {
        finishMatch(session);
        return matchStateOf(session);
    }
    // Combat phase.
    if (match.phase === 'auction' || (!match.combatOpen && match.pendingDuel === null && match.phase !== 'combat')) {
        match.beginCombat();
    }
    if (match.combatOpen) {
        for (;;) {
            const duel = match.nextCombatDuel();
            if (duel === null) {
                // Combat completed and the round winner was seated.
                match.finishRound();
                if (match.active().length <= 1 || match.round >= match.cfg.maxRounds) {
                    finishMatch(session);
                    return matchStateOf(session);
                }
                match.beginRound();
                return matchStateOf(session);
            }
            const humanAttacks = duel.attackerId === session.humanId;
            const humanDefends = duel.defenderId === session.humanId;
            const autoAttack = humanAttacks && session.autoAttack;
            const autoDefence = humanDefends && session.autoDefend;
            // The human plays a duel unless the bot has been asked to play that side for them.
            if ((humanAttacks || humanDefends) && !autoAttack && !autoDefence) {
                const duelSeed = (session.seed * 1009 + match.round * 9176 + session.duelCounter * 53 + 17) % 2147483647;
                session.duelCounter += 1;
                const attacker = match.player(duel.attackerId);
                const defender = match.player(duel.defenderId);
                const carry = match.duelCarryFor(attacker.id, defender.id);
                session.humanBattle = startDuelSession(attacker, defender, match.content, session.humanId, duelSeed, carry);
                session.activeDuel = {
                    battleId: `d${nextDuelBattleId++}`,
                    attackerId: duel.attackerId,
                    defenderId: duel.defenderId,
                    humanSide: duel.attackerId === session.humanId ? 0 : 1,
                    witnessId: match.witnessFor(duel.attackerId, duel.defenderId),
                    seed: duelSeed,
                };
                return matchStateOf(session);
            }
            const attacker = match.player(duel.attackerId);
            const defender = match.player(duel.defenderId);
            const carry = match.duelCarryFor(attacker.id, defender.id);
            const outcome = session.duels === 'temporal'
                ? temporalDuel(attacker, defender, match.content, match.rng, carry, 
                // The locks belong to whichever side the bot is playing for the human.
                autoAttack || autoDefence ? [autoAttack ? humanBotLocks(session) : [], autoDefence ? humanBotLocks(session) : []] : undefined)
                : skirmishDuel(attacker, defender, match.content, match.rng, carry);
            const problem = match.resolveCombatDuel(outcome);
            if (problem !== null)
                throw new Error(problem);
        }
    }
    // The phase was combat but no duel is active and no round is open; start the next round.
    if (match.active().length > 1)
        match.beginRound();
    return matchStateOf(session);
}
function finishMatch(session) {
    if (session.match.phase !== 'ended')
        session.match.finish();
}
/** Apply one human action during the auction. Returns an error message or null. */
export function actMatch(session, action) {
    if (!action || typeof action !== 'object')
        return 'invalid match action';
    const raw = action;
    const type = String(raw.type ?? '');
    if (type === 'autoDefend') {
        session.autoDefend = raw.value === true || raw.value === 'true';
        return null;
    }
    if (type === 'autoAttack') {
        session.autoAttack = raw.value === true || raw.value === 'true';
        return null;
    }
    if (type === 'locks') {
        session.lockedCards = new Set(Array.isArray(raw.locked) ? raw.locked.map(String) : []);
        session.unlockedCards = new Set(Array.isArray(raw.unlocked) ? raw.unlocked.map(String) : []);
        return null;
    }
    if (type === 'priority') {
        if (session.match.phase !== 'auction')
            return 'priority can only be changed during an auction round';
        const order = Array.isArray(raw.order) ? raw.order.map(Number) : [];
        return session.controller.setPriority(order);
    }
    const human = session.humanId;
    // Deleting a bench unit is allowed at any time, like the core rule.
    if (type === 'delete')
        return session.match.deleteUnit(human, Number(raw.unitId));
    if (session.match.phase !== 'auction')
        return 'not in the auction phase';
    switch (type) {
        case 'bid': {
            const lotId = Number(raw.lotId);
            const amount = Number(raw.amount);
            if (!Number.isInteger(lotId))
                return 'no such lot';
            return session.match.bid(human, lotId, amount);
        }
        case 'summon':
            return session.match.blindSummon(human, Number(raw.amount));
        case 'list':
            return session.match.listBenchedUnit(human, Number(raw.unitId));
        case 'ascend':
            return session.match.ascend(human);
        case 'buyAscension':
            return session.match.buyAscension(human, Number(raw.points));
        default:
            return `unknown match action: ${type}`;
    }
}
function describeCosts(card) {
    const parts = [];
    for (const cost of card.costs) {
        switch (cost.kind) {
            case 'energy':
                parts.push(`${cost.amount} energy`);
                break;
            case 'mass':
                parts.push(`${cost.amount} mass`);
                break;
            case 'soul':
                parts.push(`${cost.amount} soul`);
                break;
            case 'chromatic-mass':
                parts.push(`${cost.amount} chromatic`);
                break;
            case 'ambient-chroma':
                parts.push(`${cost.amount} ambient chroma`);
                break;
            case 'cooldown':
                parts.push(`cooldown ${cost.ticks}`);
                break;
            case 'lead-time':
                parts.push(`lead ${cost.ticks}`);
                break;
            case 'lost':
                parts.push(`lost (${cost.scope})`);
                break;
            case 'life':
                parts.push('costs 1 life');
                break;
            case 'bench-slots':
                parts.push(`takes up ${cost.slots} extra bench slot${cost.slots === 1 ? '' : 's'}`);
                break;
            case 'sacrifice':
                parts.push(cost.lasting ? 'sacrifices a card permanently' : 'sacrifices a card this duel');
                break;
            case 'unlock-level':
                parts.push(`effect waits for level ${cost.level}`);
                break;
            case 'weak-until-level':
                parts.push(`weakened until level ${cost.level}`);
                break;
            default:
                break;
        }
    }
    return parts;
}
function describeEffects(card) {
    const parts = [];
    for (const effect of card.effects) {
        if (effect.kind === 'damage')
            parts.push(`damage ${effect.amount}`);
        else if (effect.kind === 'heal')
            parts.push(`heal ${effect.amount}`);
        else if (effect.kind === 'lose-life')
            parts.push(`after duel: ${effect.target} loses a life`);
        else if (effect.kind === 'money')
            parts.push(`after duel: ${effect.target} pays ${effect.amount}`);
        else if (effect.kind === 'unit')
            parts.push(`after duel: ${effect.target}'s card ${effect.mode === 'take' ? 'taken' : 'destroyed'}`);
        else if (effect.kind === 'tower')
            parts.push(`after duel: ${effect.target} ${effect.mode === 'shield' ? 'shielded from descent' : 'descends'}`);
        else if (effect.kind === 'stats')
            parts.push(`after duel: ${effect.target} +${effect.maxHealth} hp/+${effect.maxEnergy} energy`);
        else if (effect.kind === 'passive')
            parts.push('passive');
        else
            parts.push(effect.kind.replaceAll('-', ' '));
    }
    return parts;
}
function unitView(match, unit) {
    const lostScopes = unit.card.costs
        .filter((cost) => cost.kind === 'lost')
        .map((cost) => cost.scope);
    const extraBenchSlots = benchSlotsCost(unit.card.costs);
    const value = deletionValue(unit);
    return {
        id: unit.id,
        name: unit.card.name,
        color: unit.card.color,
        rarity: unit.card.rarity,
        level: unit.level,
        xp: unit.xp,
        value: unit.lastAuctionValue,
        costs: describeCosts(unit.card),
        effects: describeEffects(unit.card),
        benchSlots: 1 + extraBenchSlots,
        extraBenchSlots,
        battleConsumable: lostScopes.length > 0,
        matchConsumable: lostScopes.some((scope) => scope === 'match' || scope === 'beyond'),
        passive: unit.card.effects.some((effect) => effect.kind === 'passive'),
        deleteRefund: Math.floor((value * match.cfg.deleteRefundPermille) / 1000),
        deleteXpPool: Math.floor((value * match.cfg.deleteXpPermille) / 1000),
        battleCard: cardHandView(`c${unit.id}`, unit.card, unit.level),
    };
}
function playerView(match, player, humanId) {
    const character = match.content.character(player.characterId);
    return {
        id: player.id,
        name: player.name,
        isYou: player.id === humanId,
        characterId: player.characterId,
        characterName: character.name,
        characterTitle: character.title,
        primary: character.primary,
        secondary: character.secondary ?? null,
        colorless: character.colorless === true,
        money: player.money,
        lives: player.lives,
        towerLevel: player.towerLevel,
        towerProgress: player.towerProgress,
        nextAscendCost: match.ascendCost(player.towerLevel),
        isAuctioneer: player.isAuctioneer,
        eliminated: player.eliminated,
        eliminatedRound: player.eliminatedRound,
        wonExternalThisRound: player.wonExternalThisRound,
        descentShields: player.descentShields,
        maxHealthBonus: player.maxHealthBonus,
        maxEnergyBonus: player.maxEnergyBonus,
        benchSlots: match.benchSlotsFor(player),
        benchLoad: match.benchLoad(player),
        freeBench: match.freeBench(player.id),
        pendingWins: match.pendingWins(player.id),
        committed: match.committed(player.id),
        canAscend: match.canAscend(player.id),
        /** Whether losing a duel right now would cost this player a life for an over-half-full bench at the foot of the Tower. */
        bottomLossCostsLife: match.losesLifeForBottomLoss(player),
        bench: player.bench.map((unit) => unitView(match, unit)),
    };
}
function lotView(match, lot, humanId) {
    const top = match.topBid(lot);
    const visible = lot.revealed || top?.playerId === humanId || lot.sellerId === humanId;
    const nameOf = (id) => match.players[id]?.name ?? `#${id}`;
    const human = match.player(humanId);
    // The default bid is always one above the current highest bid.
    const nextBid = top === undefined ? match.cfg.minBid : top.amount + Math.max(1, match.cfg.minIncrement);
    const alreadyTop = top?.playerId === humanId;
    const available = human.money - match.committed(humanId) + (alreadyTop ? (top?.amount ?? 0) : 0);
    const hasSlot = alreadyTop || match.freeBench(humanId) > 0;
    const canBid = match.phase === 'auction' &&
        match.auctionOpen &&
        !human.eliminated &&
        lot.sellerId !== humanId &&
        hasSlot &&
        nextBid <= available;
    const seller = lot.sellerId === null ? null : nameOf(lot.sellerId);
    return {
        id: lot.id,
        hidden: !visible,
        canBid,
        unit: visible ? unitView(match, lot.unit) : null,
        revealed: lot.revealed,
        sellerId: lot.sellerId,
        sellerName: seller,
        introducerId: lot.introducerId,
        introducerName: lot.introducerId === null ? null : nameOf(lot.introducerId),
        bids: lot.bids.slice(-6).map((bid) => ({ playerId: bid.playerId, name: nameOf(bid.playerId), amount: bid.amount })),
        topBid: top === undefined ? null : { playerId: top.playerId, name: nameOf(top.playerId), amount: top.amount },
        yourBid: top?.playerId === humanId,
        nextBid,
        bidGapRemaining: top === undefined ? null : Math.max(0, match.cfg.bidGapTicks - (match.tick - lot.lastBidTick)),
        bidlessRounds: lot.bidlessRounds,
    };
}
/** Full UI payload for the match view. */
export function matchStateOf(session) {
    const match = session.match;
    const human = match.player(session.humanId);
    const duel = session.activeDuel;
    const auctionTick = match.cfg.auctionTicks > 0 ? match.tick % match.cfg.auctionTicks : 0;
    const events = match.events.slice(-60);
    return {
        phase: match.phase,
        round: match.round,
        tick: match.tick,
        auctionTicks: match.cfg.auctionTicks,
        auctionTick,
        auctionOpen: match.auctionOpen,
        bidGapTicks: match.cfg.bidGapTicks,
        minBid: match.cfg.minBid,
        minIncrement: match.cfg.minIncrement,
        benchSlots: match.benchSlotsFor(human),
        maxRounds: match.cfg.maxRounds,
        maxLives: match.cfg.lives,
        maxTowerLevel: match.cfg.maxTowerLevel,
        ascensionPointCost: match.cfg.ascensionPointCost,
        /** What a duel loss costs, so the interface can show the stakes before the fight. */
        lifeRules: {
            bottomLossLifeOverHalfBench: match.cfg.bottomLossLifeOverHalfBench,
            upsetLossLife: match.cfg.upsetLossLife,
            verticalLifeDamagePerLevel: match.cfg.verticalLifeDamagePerLevel,
            collapseQuietRounds: match.cfg.collapseQuietRounds,
        },
        playerId: session.humanId,
        auctioneerId: match.auctioneerId,
        ended: match.phase === 'ended' || match.endReason !== null,
        winnerId: match.winnerId,
        winnerName: match.winnerId === null ? null : (match.players[match.winnerId]?.name ?? null),
        endReason: match.endReason,
        players: match.players.map((p) => playerView(match, p, session.humanId)),
        lots: match.lots.map((lot) => lotView(match, lot, session.humanId)),
        events: events.map((event) => ({
            seq: event.seq,
            round: event.round,
            phase: event.phase,
            tick: event.tick,
            type: event.type,
            text: event.text,
            data: event.data,
        })),
        eventCount: match.events.length,
        priority: session.controller.rankTargets(match, session.humanId),
        priorities: match.players
            .filter((player) => !player.eliminated)
            .map((player) => ({ playerId: player.id, order: session.controller.rankTargets(match, player.id) })),
        autoDefend: session.autoDefend,
        autoAttack: session.autoAttack,
        human: (() => {
            const availableMoney = Math.max(0, human.money - match.committed(session.humanId));
            const pointCost = Math.max(1, match.cfg.ascensionPointCost);
            const atMaxTower = human.towerLevel >= match.cfg.maxTowerLevel;
            const missing = atMaxTower ? 0 : Math.max(0, match.ascendCost(human.towerLevel) - human.towerProgress);
            const buyPoints = Math.min(missing, Math.floor(availableMoney / pointCost));
            return {
                canAct: match.phase === 'auction' && match.auctionOpen && !human.eliminated,
                freeBench: match.freeBench(session.humanId),
                benchLoad: match.benchLoad(human),
                pendingWins: match.pendingWins(session.humanId),
                committed: match.committed(session.humanId),
                benchSlots: match.benchSlotsFor(human),
                canAscend: match.canAscend(session.humanId),
                ascendCost: match.ascendCost(human.towerLevel),
                towerProgress: human.towerProgress,
                isAuctioneer: human.isAuctioneer,
                availableMoney,
                atMaxTower,
                buyAscensionPoints: buyPoints,
                buyAscensionCost: buyPoints * pointCost,
            };
        })(),
        duel: duel === null || session.humanBattle === null
            ? null
            : {
                battleId: duel.battleId,
                attackerId: duel.attackerId,
                defenderId: duel.defenderId,
                attackerName: match.players[duel.attackerId]?.name ?? '',
                defenderName: match.players[duel.defenderId]?.name ?? '',
                humanSide: duel.humanSide,
                witnessId: duel.witnessId,
                witnessName: duel.witnessId === null ? null : (match.players[duel.witnessId]?.name ?? null),
                active: !session.humanBattle.battle.over,
                over: session.humanBattle.battle.over,
            },
        duels: session.duels,
    };
}
