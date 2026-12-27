import { ARCHETYPE_OF_COLOR, wheelModifier } from './wheel.js';
import { RARITY_WEIGHT } from './units.js';
/**
 * Computer players. They follow simple rules of thumb:
 *
 * - climb the Tower whenever the Tower allows it;
 * - bid on units that suit their character, within a budget;
 * - make bench room by discarding weak units, and as auctioneer by selling them;
 * - summon blind when the market has nothing for them;
 * - as auctioneer, make sure of winning at least one auction before the round ends;
 * - attack the players their archetype beats on the counter wheel.
 */
export class Bots {
    #profiles = new Map();
    act(match, playerIds) {
        for (const player of match.players) {
            if (player.eliminated)
                continue;
            if (playerIds !== undefined && !playerIds.includes(player.id))
                continue;
            this.#actPlayer(match, player);
        }
    }
    rankTargets(match, playerId) {
        const mine = match.content.character(match.player(playerId).characterId);
        const myArchetype = ARCHETYPE_OF_COLOR[mine.primary];
        return match.players
            .filter((other) => other.id !== playerId && !other.eliminated)
            .map((other) => {
            const theirs = match.content.character(other.characterId);
            const edge = mine.colorless === true || theirs.colorless === true
                ? 0
                : wheelModifier(myArchetype, ARCHETYPE_OF_COLOR[theirs.primary]);
            const group = edge > 0 ? 0 : edge < 0 ? 2 : 1;
            // Prefer an opponent the wheel favours, then the auctioneer, then the poorest.
            const key = group * 1_000_000 + (other.isAuctioneer ? 0 : 10_000) + Math.min(other.money, 9_999);
            return { id: other.id, key };
        })
            .sort((a, b) => a.key - b.key || a.id - b.id)
            .map((entry) => entry.id);
    }
    #profile(match, player) {
        let profile = this.#profiles.get(player.id);
        if (!profile) {
            const rng = match.rng;
            profile = {
                bidBoldness: 500 + rng.intBelow(501),
                reservePerMille: 200 + rng.intBelow(201),
                summonPerMille: 5 + rng.intBelow(21),
            };
            this.#profiles.set(player.id, profile);
        }
        return profile;
    }
    #actPlayer(match, player) {
        const cfg = match.cfg;
        const profile = this.#profile(match, player);
        const tickInPhase = match.tick % cfg.auctionTicks;
        // Climb whenever the Tower allows it.
        if (match.canAscend(player.id))
            match.ascend(player.id);
        this.#makeRoom(match, player);
        // Bid on anything worth its price.
        let sawSomethingWorthBidding = false;
        for (const lot of [...match.lots]) {
            const top = match.topBid(lot);
            if (lot.sellerId === player.id || top?.playerId === player.id)
                continue;
            const next = (top?.amount ?? 0) + (top ? cfg.minIncrement : cfg.minBid);
            const worth = lot.revealed ? this.#unitWorth(match, player, lot.unit) : 40;
            const limit = Math.floor((worth * profile.bidBoldness) / 1000);
            if (next > limit)
                continue;
            sawSomethingWorthBidding = true;
            if (!this.#affordable(match, player, next, profile))
                continue;
            // With a full bench, buy only if the unit on offer is a clear improvement
            // on the weakest unit held. The auctioneer keeps a slot free instead.
            if (match.freeBench(player.id) <= 0) {
                if (player.isAuctioneer || !this.#isUpgrade(match, player, worth, next))
                    continue;
                const worst = this.#worstUnit(match, player);
                if (worst)
                    match.deleteUnit(player.id, worst.id);
            }
            match.bid(player.id, lot.id, next);
        }
        // An auctioneer who has won nothing yet must win something before the round
        // closes. Near the end of the phase, take whatever is cheapest.
        if (player.isAuctioneer && !player.wonExternalThisRound && tickInPhase >= cfg.auctionTicks - 2 * cfg.bidGapTicks) {
            if (match.freeBench(player.id) > 0) {
                const cheapest = [...match.lots]
                    .filter((lot) => lot.sellerId !== player.id && match.topBid(lot)?.playerId !== player.id)
                    .map((lot) => ({ lot, next: (match.topBid(lot)?.amount ?? 0) + (match.topBid(lot) ? cfg.minIncrement : cfg.minBid) }))
                    .sort((a, b) => a.next - b.next || a.lot.id - b.lot.id)[0];
                if (cheapest && this.#affordable(match, player, cheapest.next, profile)) {
                    match.bid(player.id, cheapest.lot.id, cheapest.next);
                }
                else if (cheapest === undefined && this.#affordable(match, player, cfg.minBid, profile)) {
                    match.blindSummon(player.id, cfg.minBid);
                }
            }
            return;
        }
        // Summon blind when the market held nothing of interest.
        const summonChance = player.isAuctioneer ? 80 : profile.summonPerMille;
        if (!sawSomethingWorthBidding && match.rng.chance(summonChance)) {
            const amount = cfg.minBid + player.towerLevel * 2;
            if (this.#affordable(match, player, amount, profile))
                match.blindSummon(player.id, amount);
        }
    }
    /**
     * The auctioneer keeps at least one bench slot free, because the rules require
     * winning an auction every round and forbid bidding without room. A weak unit
     * is deleted. A better one is put up for auction, which only the auctioneer may do.
     */
    #makeRoom(match, player) {
        if (!player.isAuctioneer || match.freeBench(player.id) > 0)
            return;
        const worst = this.#worstUnit(match, player);
        if (!worst)
            return;
        const worth = this.#unitWorth(match, player, worst);
        // Selling is risky: a unit that nobody bids on for two rounds is destroyed
        // and costs the seller a descent. So only valuable units go up, and at most
        // three times per auction phase. Weak ones are simply deleted.
        const canSell = match.tick % 200 === 0;
        if (worth >= 30 && canSell)
            match.listBenchedUnit(player.id, worst.id);
        else if (worth < 30 || canSell)
            match.deleteUnit(player.id, worst.id);
    }
    /** Whether a unit on offer is worth more than the weakest unit held, once its price is counted. */
    #isUpgrade(match, player, worth, price) {
        const worst = this.#worstUnit(match, player);
        if (!worst)
            return true;
        const held = this.#unitWorth(match, player, worst) * worst.level;
        return worth > held + Math.floor(price / 2);
    }
    #affordable(match, player, amount, profile) {
        const reserve = Math.floor((player.money * profile.reservePerMille) / 1000);
        return amount + match.committed(player.id) + reserve <= player.money;
    }
    #worstUnit(match, player) {
        return [...player.bench].sort((a, b) => this.#unitWorth(match, player, a) - this.#unitWorth(match, player, b) || a.level - b.level || a.id - b.id)[0];
    }
    /** What a held card is worth to this player. */
    #unitWorth(match, player, unit) {
        return this.#cardWorth(match, player, unit.card);
    }
    /** How well a card suits a player's character: 15 for the primary color, 12 for the secondary, 7 otherwise. */
    #affinity(match, player, card) {
        const character = match.content.character(player.characterId);
        if (character.colorless === true)
            return 10;
        if (card.color === character.primary)
            return 15;
        if (card.color === character.secondary)
            return 12;
        return 7;
    }
    /** What a card is worth to this player, in money. */
    #cardWorth(match, player, card) {
        return RARITY_WEIGHT[card.rarity] * this.#affinity(match, player, card);
    }
}
