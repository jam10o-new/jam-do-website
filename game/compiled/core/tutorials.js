/**
 * Tutorial puzzles: seeded bot battles turned into check puzzles.
 *
 * A tutorial starts from a seeded game between the named character (side 0)
 * and a random opponent, both played by the balanced bots. The player barely
 * wins that game. One signature placement is removed from the winning line;
 * without it the battle leaves the player in check at the puzzle's starting
 * tick. The player must play that signature action at its original tick to get
 * out of check and checkmate the opponent. Each puzzle has at least two other
 * winning placements besides that original move.
 *
 * The puzzle data lives in content/tutorials.ts. Everything about the cards,
 * loadouts and arena is rebuilt deterministically from the seed and opponent,
 * so the stored timeline is all the puzzle needs.
 */
import { Rng } from './rng.js';
import { Battle } from './battle/engine.js';
import { BattleBots } from './battle/bots.js';
import { specOf } from './card/to-spec.js';
import { EXAMPLES, SIGNATURE_ACTIONS } from '../content/examples.js';
import { CHARACTERS } from '../content/characters.js';
import { addEntryCard, prepareLoadout } from './balance/direct.js';
import { ARCHETYPE_OF_COLOR } from './wheel.js';
import { environmentFor } from './battle/entry.js';
import { archetypeFighter, namedFighters, randomFighter } from './balance/fighters.js';
import { TUTORIALS } from '../content/tutorials.js';
/** The fixed options used to draft every tutorial fighter's cards. */
export const TUTORIAL_LOADOUT_OPTIONS = {
    examples: EXAMPLES,
    towerLevel: 3,
    cardsPerFighter: 8,
    maxCardLevel: 5,
};
/** Rebuild the opponent BalanceFighter described by a tutorial definition. */
export function tutorialOpponentFighter(opponent) {
    if (opponent.kind === 'archetype')
        return archetypeFighter(opponent.color);
    if (opponent.kind === 'named') {
        const found = namedFighters([characterOrThrow(opponent.id)])[0];
        if (!found)
            throw new Error(`unknown tutorial opponent: ${opponent.id}`);
        return found;
    }
    return randomFighter(new Rng(opponent.seed), opponent.index, 'varied', opponent.color);
}
function characterOrThrow(id) {
    const found = CHARACTERS.find((character) => character.id === id);
    if (!found)
        throw new Error(`unknown tutorial character: ${id}`);
    return found;
}
/** Build the setup, card map and compositions of a tutorial's players from its seed. */
function loadoutOptionsFor(def) {
    return {
        player: { ...TUTORIAL_LOADOUT_OPTIONS, cardsPerFighter: def.loadout?.playerCards ?? TUTORIAL_LOADOUT_OPTIONS.cardsPerFighter },
        opponent: { ...TUTORIAL_LOADOUT_OPTIONS, cardsPerFighter: def.loadout?.opponentCards ?? TUTORIAL_LOADOUT_OPTIONS.cardsPerFighter },
    };
}
export function buildTutorialLoadout(def) {
    const character = characterOrThrow(def.characterId);
    const player = namedFighters([character])[0];
    const opponent = tutorialOpponentFighter(def.opponent);
    const rng = new Rng(def.seed);
    const options = loadoutOptionsFor(def);
    const playerLoadout = prepareLoadout(rng, player, options.player);
    const botLoadout = prepareLoadout(rng, opponent, options.opponent);
    const cards = new Map();
    const compositions = new Map();
    const fighter = (balance, side, prepared) => {
        const loadout = [];
        const cardLevels = {};
        for (let i = 0; i < prepared.cards.length; i++) {
            const entry = prepared.cards[i];
            if (entry === undefined)
                continue;
            const id = `b${side}:${i}`;
            cards.set(id, specOf(id, entry.card, entry.level));
            compositions.set(id, entry.card);
            loadout.push(id);
            cardLevels[id] = entry.level;
        }
        const signature = SIGNATURE_ACTIONS[balance.character.id] ?? [];
        const signatureLevel = Math.max(1, ...Object.values(cardLevels));
        for (let j = 0; j < signature.length; j++) {
            const action = signature[j];
            if (action === undefined)
                continue;
            const id = `s${side}:${j}`;
            cards.set(id, specOf(id, action, signatureLevel));
            compositions.set(id, action);
            loadout.push(id);
            cardLevels[id] = signatureLevel;
        }
        if (balance.character.colorless !== true)
            addEntryCard(side, balance.character.primary, EXAMPLES, cards, loadout, cardLevels, 1);
        const body = balance.character.body ?? { health: 300, energy: 100 };
        return {
            characterId: balance.character.id,
            level: 1,
            loadout,
            cardLevels,
            maxHealth: body.health ?? 300,
            maxEnergy: body.energy ?? 100,
            ...(balance.character.body ? { body: balance.character.body } : {}),
        };
    };
    const setup = {
        durationTicks: 300,
        fighters: [fighter(player, 0, playerLoadout), fighter(opponent, 1, botLoadout)],
        environment: environmentFor(undefined, def.seed).id,
        arenaSeed: Math.abs(def.seed),
    };
    return { setup, cards, compositions, player, opponent };
}
/** Reconstruct the full original bot battle a tutorial was cut from. */
export function playTutorialSeed(def) {
    const { setup, cards, compositions, player, opponent } = buildTutorialLoadout(def);
    // buildTutorialLoadout consumed the loadout stream; replay it on a fresh Rng
    // so the bot stream matches the generator's original run.
    const buildRng = new Rng(def.seed);
    const options = loadoutOptionsFor(def);
    prepareLoadout(buildRng, player, options.player);
    prepareLoadout(buildRng, opponent, options.opponent);
    const battle = new Battle(setup, cards);
    const bots = new BattleBots(cards, {
        styles: def.styles,
        ...(opponent.character.colorless
            ? {}
            : { archetypes: [ARCHETYPE_OF_COLOR[player.character.primary], ARCHETYPE_OF_COLOR[opponent.character.primary]] }),
        rng: buildRng,
    });
    for (let steps = 0; !battle.over && steps < 3000; steps++) {
        bots.act(battle);
        battle.advance();
    }
    return { battle, setup, cards, compositions, player, opponent };
}
/** The stored puzzle timeline as the engine's placement list. */
export function tutorialTimeline(def) {
    return def.timeline.map((entry) => ({
        seq: entry.seq,
        owner: entry.owner,
        cardId: entry.cardId,
        tick: entry.tick,
        placedAt: entry.placedAt,
        burn: entry.burn ?? null,
        ...(entry.atEntry ? { atEntry: true } : {}),
    }));
}
const TUTORIAL_LOADOUT_CACHE = new WeakMap();
/** Build the live puzzle battle for a tutorial definition. */
export function buildTutorialBattle(def) {
    let loadout = TUTORIAL_LOADOUT_CACHE.get(def);
    if (loadout === undefined) {
        loadout = buildTutorialLoadout(def);
        TUTORIAL_LOADOUT_CACHE.set(def, loadout);
    }
    const battle = new Battle(loadout.setup, loadout.cards, {
        autoAnswerCheck: ['unique', 'auto'],
        loaded: { timeline: tutorialTimeline(def), now: def.now },
    });
    return { battle, ...loadout };
}
/** All tutorial definitions, indexed by character id. */
export const TUTORIAL_BY_CHARACTER = new Map(TUTORIALS.map((def) => [def.characterId, def]));
export function tutorialDefFor(characterId) {
    return TUTORIAL_BY_CHARACTER.get(characterId);
}
/**
 * Test one placement on a freshly loaded puzzle: is it legal, and does it
 * immediately end the battle in a checkmate for the player?
 */
export function tutorialPlacementOutcome(def, move) {
    const { battle } = buildTutorialBattle(def);
    const problem = battle.canPlace(0, move.cardId, move.tick);
    if (problem !== null)
        return { legal: false, checkmate: false, winner: null, reason: problem };
    const trial = buildTutorialBattle(def).battle;
    const error = trial.place(0, move.cardId, move.tick);
    if (error !== null)
        return { legal: false, checkmate: false, winner: null, reason: error };
    return {
        legal: true,
        checkmate: trial.over && trial.winner === 0 && trial.reason === 'checkmate',
        winner: trial.winner,
        reason: trial.reason,
    };
}
