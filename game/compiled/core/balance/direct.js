import { Battle } from '../battle/engine.js';
import { BattleBots } from '../battle/bots.js';
import { ENVIRONMENTS } from '../battle/entry.js';
import { isEntry } from '../card/composition.js';
import { specOf } from '../card/to-spec.js';
import { generateCard } from '../card/generate.js';
import { ARCHETYPE_OF_COLOR } from '../wheel.js';
export const BATTLE_STYLES = ['balanced', 'aggressive', 'defensive', 'economy', 'random'];
export function pickStyle(rng) {
    return rng.pick(BATTLE_STYLES);
}
/** Build a loadout once, so a fixed fighter can fight many battles. */
/**
 * The entry card of a colour, from the examples. Undefined when the pool has none.
 */
export function entryCardOf(color, examples) {
    return examples.find((example) => example.color === color && example.effects.some(isEntry));
}
/**
 * Put a fighter's entry card at the front of its loadout. It is the first
 * thing to resolve: the arena is reshaped before the battle starts.
 */
export function addEntryCard(side, color, examples, cards, loadout, cardLevels, level) {
    const example = entryCardOf(color, examples);
    if (example === undefined)
        return undefined;
    const id = `e${side}`;
    cards.set(id, specOf(id, example, level));
    loadout.unshift(id);
    cardLevels[id] = level;
    return id;
}
export function prepareLoadout(rng, fighter, options) {
    const color = fighter.character.primary;
    const secondary = fighter.character.secondary;
    const deckColors = secondary !== undefined && secondary !== color ? [color, secondary] : [color];
    const scaffoldExamples = options.examples.filter((example) => example.id.startsWith('scaffold-'));
    const nullExamples = options.examples.filter((example) => example.nullCost === true);
    const instantExamples = options.examples.filter((example) => example.instant === true);
    const counterExamples = nullExamples.filter((example) => example.effects.some((effect) => effect.kind === 'interrupt' || effect.kind === 'destroy-terrain'));
    const allSpecialExamples = color === 'blue' ? scaffoldExamples : color === 'orange' ? nullExamples : color === 'red' ? instantExamples : [];
    const specialExamples = color === 'blue'
        ? scaffoldExamples
        : color === 'orange'
            ? counterExamples.length > 0
                ? counterExamples
                : nullExamples
            : color === 'red'
                ? instantExamples
                : [];
    // The special archetype is one card in a competent deck, not the whole pool.
    const regularExamples = allSpecialExamples.length > 0
        ? options.examples.filter((example) => !allSpecialExamples.includes(example))
        : options.examples;
    const fromExamples = regularExamples.length > 0 ? regularExamples : options.examples;
    const cards = [];
    const generate = () => generateCard(rng, fromExamples, {
        towerLevel: options.towerLevel,
        color,
    });
    for (let i = 0; i < options.cardsPerFighter; i++) {
        // A dual-colour character draws from both colours: alternate the slots so
        // both sides of the hybrid identity are represented in every deck.
        const cardColor = deckColors.length > 1 ? (i % 2 === 0 ? color : secondary) : color;
        cards.push({
            card: generateCard(rng, fromExamples, { towerLevel: options.towerLevel, color: cardColor }),
            level: 1 + rng.intBelow(options.maxCardLevel),
        });
    }
    // A competent deck carries more than one way to close a fight. Without this,
    // a random eight-card pool can contain no damage at all and the bot has no
    // threat to play, which makes the archetype look weaker than it is.
    const hasDamage = (card) => card.effects.some((effect) => effect.kind === 'damage');
    for (let i = 0; i < cards.length && cards.filter((entry) => hasDamage(entry.card)).length < 2; i++) {
        const entry = cards[i];
        if (entry === undefined || hasDamage(entry.card))
            continue;
        let card = generate();
        for (let tries = 0; !hasDamage(card) && tries < 40; tries++)
            card = generate();
        if (hasDamage(card))
            cards[i] = { card, level: 1 + rng.intBelow(options.maxCardLevel) };
    }
    // Green's cripple and Purple's check-response passive are identity cards;
    // guarantee one of each in their prepared pools.
    if (color === 'green' || color === 'purple') {
        const wanted = color === 'green'
            ? options.examples.filter((example) => example.effects.some((effect) => effect.kind === 'cripple'))
            : options.examples.filter((example) => example.effects.some((effect) => effect.kind === 'passive' && effect.passive.freeCheckPlay === true));
        const present = color === 'green'
            ? cards.some((entry) => entry.card.effects.some((effect) => effect.kind === 'cripple'))
            : cards.some((entry) => entry.card.effects.some((effect) => effect.kind === 'passive' && effect.passive.freeCheckPlay === true));
        if (wanted.length > 0 && !present) {
            const card = generateCard(rng, wanted, { towerLevel: options.towerLevel, color, tier: 'mastery' });
            let level = 1 + rng.intBelow(options.maxCardLevel);
            for (const cost of card.costs)
                if (cost.kind === 'unlock-level')
                    level = Math.max(level, cost.level);
            let index = cards.findIndex((entry) => !hasDamage(entry.card));
            if (index < 0)
                index = cards.length - 1;
            if (index >= 0)
                cards[index] = { card, level };
        }
    }
    // Purple's prepared pool always carries a deflection for long-range shots.
    if (color === 'purple') {
        const deflections = options.examples.filter((example) => example.effects.some((effect) => effect.kind === 'retarget'));
        const hasDeflection = cards.some((entry) => entry.card.effects.some((effect) => effect.kind === 'retarget'));
        if (deflections.length > 0 && !hasDeflection) {
            const card = generateCard(rng, deflections, { towerLevel: options.towerLevel, color, tier: 'advanced', exact: true });
            let level = 1 + rng.intBelow(options.maxCardLevel);
            for (const cost of card.costs)
                if (cost.kind === 'unlock-level')
                    level = Math.max(level, cost.level);
            let index = cards.findIndex((entry) => !hasDamage(entry.card));
            if (index < 0)
                index = cards.length - 1;
            if (index >= 0)
                cards[index] = { card, level };
        }
    }
    // Orange's finisher is the payoff of its denial plan: guarantee one.
    if (color === 'orange') {
        const finisherExamples = options.examples.filter((example) => example.effects.some((effect) => effect.kind === 'damage' && effect.destructionScalePermille !== undefined));
        const hasFinisher = cards.some((entry) => entry.card.effects.some((effect) => effect.kind === 'damage' && effect.destructionScalePermille !== undefined));
        if (finisherExamples.length > 0 && !hasFinisher) {
            const card = generateCard(rng, finisherExamples, { towerLevel: options.towerLevel, color, tier: 'mastery' });
            let level = 1 + rng.intBelow(options.maxCardLevel);
            for (const cost of card.costs)
                if (cost.kind === 'unlock-level')
                    level = Math.max(level, cost.level);
            const index = cards.findIndex((entry) => !hasDamage(entry.card));
            if (index >= 0)
                cards[index] = { card, level };
        }
    }
    // One special card for Blue/Orange. Red carries both instant answers: the
    // Mass reprisal and the damage/iframe/dash.
    if (color === 'red' && instantExamples.length > 0) {
        for (const example of instantExamples) {
            if (cards.filter((entry) => entry.card.instant === true).length >= instantExamples.length)
                break;
            const card = generateCard(rng, [example], {
                towerLevel: options.towerLevel,
                color,
                tier: 'advanced',
            });
            let level = 1 + rng.intBelow(options.maxCardLevel);
            for (const cost of card.costs) {
                if (cost.kind === 'unlock-level')
                    level = Math.max(level, cost.level);
            }
            let index = cards.findIndex((entry) => !hasDamage(entry.card) && entry.card.instant !== true);
            if (index < 0)
                index = cards.findIndex((entry) => entry.card.instant !== true);
            if (index >= 0)
                cards[index] = { card, level };
        }
    }
    else if (specialExamples.length > 0) {
        // Orange's absorb is split across its free cards: several sources, each
        // rolling independently, so the combined chance is not additive.
        const wanted = color === 'orange' ? 3 : 1;
        const tier = color === 'blue' ? 'mastery' : 'advanced';
        for (let placed = 0; placed < wanted; placed++) {
            const card = generateCard(rng, specialExamples, {
                towerLevel: options.towerLevel,
                color,
                tier,
            });
            let level = 1 + rng.intBelow(options.maxCardLevel);
            for (const cost of card.costs) {
                if (cost.kind === 'unlock-level')
                    level = Math.max(level, cost.level);
            }
            let index = cards.findIndex((entry) => !hasDamage(entry.card) && entry.card.nullCost !== true && entry.card.instant !== true);
            if (index < 0)
                index = cards.findIndex((entry) => entry.card.nullCost !== true && entry.card.instant !== true);
            if (index < 0)
                break;
            cards[index] = { card, level };
        }
    }
    // Green's breach card is carried by every prepared hunter. Its passive
    // sits last in the loadout so its long-range stance decides how the hunter
    // keeps its distance.
    if (color === 'green') {
        const breaches = options.examples.filter((example) => example.id === 'horizon-break');
        if (breaches.length > 0 && cards.length > 0) {
            const card = generateCard(rng, breaches, { towerLevel: options.towerLevel, color, tier: 'advanced', exact: true });
            let level = 1 + rng.intBelow(options.maxCardLevel);
            for (const cost of card.costs)
                if (cost.kind === 'unlock-level')
                    level = Math.max(level, cost.level);
            cards[cards.length - 1] = { card, level };
        }
    }
    // A hybrid's signature and package injections must not accidentally leave
    // the deck monocoloured. Keep at least one card of the secondary colour.
    if (deckColors.length > 1 && !cards.some((entry) => entry.card.color === secondary)) {
        const index = cards.findIndex((entry) => entry.card.color === color);
        if (index >= 0) {
            cards[index] = {
                card: generateCard(rng, fromExamples, { towerLevel: options.towerLevel, color: secondary }),
                level: 1 + rng.intBelow(options.maxCardLevel),
            };
        }
    }
    return { cards };
}
export function runDirectBattle(options) {
    const { rng, attacker, defender, examples } = options;
    const styles = options.styles ?? [pickStyle(rng), pickStyle(rng)];
    const archetypes = options.archetypes ?? [
        ARCHETYPE_OF_COLOR[attacker.character.primary],
        ARCHETYPE_OF_COLOR[defender.character.primary],
    ];
    const cards = new Map();
    const compositions = new Map();
    const fighter = (balance, side, prepared) => {
        const loadout = [];
        const cardLevels = {};
        if (options.entry !== false && balance.character.colorless !== true)
            addEntryCard(side, balance.character.primary, options.examples, cards, loadout, cardLevels, 1);
        for (let i = 0; i < options.cardsPerFighter; i++) {
            const id = `b${side}:${i}`;
            const entry = prepared?.cards[i];
            const card = entry?.card ?? generateCard(rng, examples, {
                towerLevel: options.towerLevel,
                color: balance.character.primary,
            });
            const level = entry?.level ?? 1 + rng.intBelow(options.maxCardLevel);
            cards.set(id, specOf(id, card, level));
            compositions.set(id, card);
            loadout.push(id);
            cardLevels[id] = level;
        }
        // Named characters bring their signature actions in addition to their
        // drafted cards. They are at the level of the character's best card.
        const signature = options.signature?.[balance.character.id] ?? [];
        const signatureLevel = Math.max(1, ...Object.values(cardLevels));
        for (let j = 0; j < signature.length; j++) {
            const action = signature[j];
            const id = `s${side}:${j}`;
            cards.set(id, specOf(id, action, signatureLevel));
            compositions.set(id, action);
            loadout.push(id);
            cardLevels[id] = signatureLevel;
        }
        const body = balance.character.body;
        return {
            characterId: balance.character.id,
            level: 1,
            loadout,
            cardLevels,
            maxHealth: body?.health ?? 300,
            maxEnergy: body?.energy ?? 100,
            ...(body === undefined ? {} : { body }),
        };
    };
    const setup = {
        durationTicks: options.durationTicks ?? 300,
        fighters: [fighter(attacker, 0, options.attackerLoadout), fighter(defender, 1, options.defenderLoadout)],
        // The duel is fought on a piece of the Tower that fell away. Which one is
        // drawn like the rest of the battle, so a balance run sees all of them.
        environment: options.environment ?? (ENVIRONMENTS[rng.intBelow(ENVIRONMENTS.length)]?.id ?? 'floor-slab'),
    };
    const battle = new Battle(setup, cards);
    const bots = new BattleBots(cards, { styles, archetypes, rng });
    for (let steps = 0; !battle.over && steps < 3_000; steps++) {
        bots.act(battle);
        battle.advance();
    }
    const winner = battle.winner;
    const winnerSide = winner === 0 ? 'attacker' : winner === 1 ? 'defender' : 'none';
    const winnerIdentity = winner === 0 ? attacker.identity.key : winner === 1 ? defender.identity.key : 'none';
    const loserIdentity = winner === 0 ? defender.identity.key : winner === 1 ? attacker.identity.key : 'none';
    const placed = new Map(battle.timeline.map((entry) => [entry.seq, entry]));
    const cardsPlayed = [];
    const damageByColor = {};
    for (const outcome of battle.outcomes) {
        if (outcome.result !== 'resolved')
            continue;
        const entry = placed.get(outcome.seq);
        if (entry === undefined || entry.cardId === null)
            continue;
        const spec = cards.get(entry.cardId);
        const composition = compositions.get(entry.cardId);
        if (spec === undefined || composition === undefined)
            continue;
        cardsPlayed.push({
            cardId: entry.cardId,
            name: spec.name,
            color: spec.color,
            rarity: spec.rarity,
            level: setup.fighters[outcome.owner]?.cardLevels?.[entry.cardId] ?? 1,
            owner: outcome.owner,
            costs: composition.costs.map((cost) => cost.kind),
            effects: composition.effects.map((effect) => effect.kind),
            damage: outcome.damage,
        });
        damageByColor[spec.color] = (damageByColor[spec.color] ?? 0) + outcome.damage;
    }
    const record = {
        setup,
        cards: Object.fromEntries(cards),
        timeline: battle.timeline,
        outcomes: [...battle.outcomes],
        hooks: [...battle.state.hooks],
        ticks: battle.now,
        winner: battle.winner,
        reason: battle.reason,
    };
    return {
        record,
        summary: {
            attacker: attacker.identity,
            defender: defender.identity,
            styles,
            winner: winnerSide,
            winnerIdentity,
            loserIdentity,
            reason: battle.reason ?? 'draw',
            ticks: battle.now,
            health: [battle.fighter(0).health, battle.fighter(1).health],
            burns: battle.burns,
            ambient: { ...battle.state.ambient },
            cards: cardsPlayed,
            damageByColor,
            destruction: [battle.state.permanentDestruction[0], battle.state.permanentDestruction[1]],
            solidCells: battle.state.terrain.baseSolidCells(),
        },
    };
}
