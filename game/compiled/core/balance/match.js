/**
 * A full balance match: auction, Tower, several temporal battles and the
 * consequences between them. The only difference from a normal match is that
 * each side of a battle uses a balance policy and the battles are recorded.
 */
import { Bots } from '../bots.js';
import { archetypeTemporalDuel } from '../duel.js';
import { DEFAULT_CONFIG, Match } from '../match.js';
const REASONS = ['checkmate', 'stalemate', 'draw', 'strength'];
export function runBalanceMatch(options) {
    const content = {
        characters: options.characters,
        examples: options.examples,
        signature: options.signature ?? {},
    };
    const config = {
        ...DEFAULT_CONFIG,
        playerCount: options.playerCount,
        seed: options.seed,
        ...options.config,
    };
    const match = new Match(content, config, new Bots(), archetypeTemporalDuel);
    match.run();
    const identityOf = (playerId) => {
        const player = match.player(playerId);
        return options.identities.get(player.characterId) ?? {
            key: `named:${player.characterId}`,
            label: player.name,
            kind: 'named',
            colors: [],
        };
    };
    const battlesWon = new Map();
    const battlesLost = new Map();
    const livesLost = new Map();
    const ascents = new Map();
    const descents = new Map();
    const battles = [];
    for (const event of match.events) {
        if (event.type === 'life-lost') {
            const player = event.data.player;
            if (player !== undefined)
                livesLost.set(player, (livesLost.get(player) ?? 0) + 1);
            continue;
        }
        if (event.type === 'ascend' || event.type === 'descend') {
            const player = event.data.player;
            if (player !== undefined) {
                const tally = event.type === 'ascend' ? ascents : descents;
                tally.set(player, (tally.get(player) ?? 0) + 1);
            }
            continue;
        }
        if (event.type !== 'duel')
            continue;
        const attackerId = event.data.attacker ?? -1;
        const defenderId = event.data.defender ?? -1;
        const winnerId = event.data.winner ?? -1;
        const loserId = event.data.loser ?? -1;
        battlesWon.set(winnerId, (battlesWon.get(winnerId) ?? 0) + 1);
        battlesLost.set(loserId, (battlesLost.get(loserId) ?? 0) + 1);
        battles.push({
            index: event.data.battle ?? -1,
            attackerId,
            defenderId,
            winnerId,
            loserId,
            attacker: identityOf(attackerId).key,
            defender: identityOf(defenderId).key,
            winner: identityOf(winnerId).key,
            loser: identityOf(loserId).key,
            reason: REASONS[event.data.reason ?? 2] ?? 'draw',
        });
    }
    const players = match.players.map((player) => {
        const identity = identityOf(player.id);
        return {
            id: player.id,
            name: player.name,
            identity: identity.key,
            identityLabel: identity.label,
            winner: player.id === match.winnerId,
            lives: player.lives,
            towerLevel: player.towerLevel,
            money: player.money,
            battlesWon: battlesWon.get(player.id) ?? 0,
            battlesLost: battlesLost.get(player.id) ?? 0,
            livesLost: livesLost.get(player.id) ?? 0,
            ascents: ascents.get(player.id) ?? 0,
            descents: descents.get(player.id) ?? 0,
        };
    });
    const winner = match.winnerId === null ? null : players.find((player) => player.id === match.winnerId) ?? null;
    return {
        match,
        summary: {
            seed: options.seed,
            rounds: match.round,
            endReason: match.endReason ?? 'none',
            winnerId: match.winnerId,
            winnerIdentity: winner?.identity ?? 'none',
            winnerLabel: winner?.identityLabel ?? 'none',
            players,
            battles,
        },
    };
}
