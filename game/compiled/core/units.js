import { isEntry } from './card/composition.js';
import { Rng } from './rng.js';
import { generateCard } from './card/generate.js';
/** Relative strength of each rarity tier. Used for prices and, for now, for battle power. */
export const RARITY_WEIGHT = {
    foundational: 1,
    advanced: 2,
    mastery: 3,
    unique: 4,
    legendary: 5,
    mythical: 6,
};
/**
 * How often, in per-mille, the auction offers one of the named example cards
 * from the notes as it is written. The designer ruled that this happens almost
 * never: auction cards are generated.
 */
export const EXAMPLE_PER_MILLE = 10;
/** Fast lookup of characters and of the cards that come with them. */
export class ContentIndex {
    examples;
    characters = new Map();
    signature;
    constructor(content) {
        this.examples = content.examples;
        this.signature = content.signature;
        for (const ch of content.characters) {
            if (this.characters.has(ch.id))
                throw new Error(`Duplicate character id: ${ch.id}`);
            this.characters.set(ch.id, ch);
        }
    }
    character(id) {
        const ch = this.characters.get(id);
        if (!ch)
            throw new Error(`Unknown character: ${id}`);
        return ch;
    }
    /** The signature actions that come with a character. */
    signatureOf(characterId) {
        return this.signature[characterId] ?? [];
    }
    /** The entry card that reshapes the arena in this colour's way. */
    entryOf(color) {
        return this.examples.find((example) => example.color === color && example.effects.some(isEntry));
    }
    /** Add a synthetic character (archetype, random fighter or imported character) for one match. */
    register(character) {
        this.characters.set(character.id, character);
    }
}
/** A copy of an example card, as a player may hold it. */
export function cardOfExample(example) {
    const { id, approximate, ...card } = example;
    void approximate;
    return { ...card, example: id };
}
/**
 * Create a new card for the auction. It is generated from the pools of costs
 * and effects, near one of the example cards. Almost never, it is an example
 * card as written.
 *
 * With `preferColor` set, there is a 40% chance the card has that colour.
 */
export function makeUnit(index, rng, id, towerLevel, preferColor) {
    const card = rng.chance(EXAMPLE_PER_MILLE)
        ? cardOfExample(rng.pick(index.examples))
        : generateCard(rng, index.examples, preferColor === undefined ? { towerLevel } : { towerLevel, preferColor });
    return { id, card, level: 1, xp: 0, lastAuctionValue: 0 };
}
