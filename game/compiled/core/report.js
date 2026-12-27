import { ARCHETYPE_OF_COLOR } from './wheel.js';
/** A short text report of a finished match, for reading in a terminal. */
export function formatReport(match) {
    const out = [];
    const cfg = match.cfg;
    out.push(`Match seed ${cfg.seed}: ${cfg.playerCount} players, ${cfg.startingMoney} starting money, ${cfg.lives} lives. ` +
        `Ended by ${match.endReason ?? 'nothing'} after ${match.round} rounds. Hash ${match.hash}.`);
    out.push('');
    const header = ['Player', 'Character', 'Archetype', 'Money', 'Tower', 'Lives', 'Units', 'Result'];
    const rows = match.players.map((p) => {
        const character = match.character(p);
        const units = (p.bench.length + p.summons.length).toString();
        const result = p.id === match.winnerId
            ? 'escaped'
            : p.eliminated
                ? `eliminated round ${p.eliminatedRound}`
                : 'left behind';
        return [
            p.name,
            `${character.name} "${character.title}"`,
            character.colorless === true ? 'uncoloured' : ARCHETYPE_OF_COLOR[character.primary],
            p.money.toString(),
            p.towerLevel.toString(),
            p.lives.toString(),
            units,
            result,
        ];
    });
    out.push(table(header, rows));
    out.push('');
    const roundHeader = ['Round', 'Auctioneer', 'Offered', 'Sold', 'Destroyed', 'Tower moves', 'Lives lost', 'Duels (winner over loser)', 'Round winner'];
    const roundRows = [];
    for (let r = 1; r <= match.round; r++) {
        const events = match.events.filter((e) => e.round === r);
        const auctioneer = events.find((e) => e.type === 'round-start')?.data.auctioneer;
        const tower = [
            ...events.filter((e) => e.type === 'ascend').map((e) => `${name(match, e.data.player ?? -1)} up`),
            ...events.filter((e) => e.type === 'descend').map((e) => `${name(match, e.data.player ?? -1)} down`),
        ].join(', ');
        const lost = tally(events, 'life-lost');
        const livesLost = [...lost.entries()].sort((a, b) => a[0] - b[0]).map(([id, n]) => `${name(match, id)} x${n}`).join(', ');
        const duels = events
            .filter((e) => e.type === 'duel')
            .map((e) => `${name(match, e.data.winner ?? -1)} over ${name(match, e.data.loser ?? -1)}`)
            .join(', ');
        roundRows.push([
            r.toString(),
            auctioneer === undefined || auctioneer < 0 ? '-' : name(match, auctioneer),
            count(events, 'lot-opened').toString(),
            `${count(events, 'sold')} (${sum(events, 'sold', 'amount')})`,
            count(events, 'unit-destroyed').toString(),
            tower || '-',
            livesLost || '-',
            duels || '-',
            events.some((e) => e.type === 'round-winner')
                ? name(match, events.find((e) => e.type === 'round-winner')?.data.player ?? -1)
                : '-',
        ]);
    }
    out.push(table(roundHeader, roundRows));
    out.push('');
    out.push(`Battles recorded: ${match.battles.length}.`);
    return out.join('\n');
}
/** Everything needed to replay or analyse the match later. */
export function replayOf(match) {
    return {
        format: 1,
        game: 'collapsing-world',
        config: match.cfg,
        hash: match.hash,
        final: match.snapshot(),
        events: match.events,
        battles: match.battles,
    };
}
function name(match, playerId) {
    return match.players[playerId]?.name ?? `#${playerId}`;
}
function count(events, type) {
    return events.filter((e) => e.type === type).length;
}
/** How many times each player appears in events of one type. */
function tally(events, type) {
    const counts = new Map();
    for (const event of events) {
        if (event.type !== type)
            continue;
        const player = event.data.player;
        if (player !== undefined)
            counts.set(player, (counts.get(player) ?? 0) + 1);
    }
    return counts;
}
function sum(events, type, key) {
    return events.filter((e) => e.type === type).reduce((total, e) => total + (e.data[key] ?? 0), 0);
}
/** A plain-text table with a two-space gutter. */
function table(header, rows) {
    const widths = header.map((cell, column) => Math.max(cell.length, ...rows.map((row) => (row[column] ?? '').length)));
    const line = (cells) => cells.map((cell, i) => (cell ?? '').padEnd(widths[i] ?? 0)).join('  ');
    return [line(header), ...rows.map(line)].join('\n');
}
