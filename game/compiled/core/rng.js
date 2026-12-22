/**
 * Seeded random generator (sfc32, seeded with splitmix32).
 *
 * It produces 32-bit integers only. Nothing in the core may scale these into
 * fractions with floating-point division in a way that differs between
 * platforms; callers work in per-mille or use `intBelow`.
 */
export class Rng {
    #a = 0;
    #b = 0;
    #c = 0;
    #d = 0;
    constructor(seed) {
        let s = seed >>> 0;
        const mix = () => {
            s = (s + 0x9e3779b9) >>> 0;
            let z = s;
            z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
            z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
            return (z ^ (z >>> 15)) >>> 0;
        };
        this.#a = mix();
        this.#b = mix();
        this.#c = mix();
        this.#d = mix();
        for (let i = 0; i < 15; i++)
            this.nextU32();
    }
    /** A uniform integer from 0 to 2^32 - 1. */
    nextU32() {
        const a = this.#a;
        const b = this.#b;
        const c = this.#c;
        const d = this.#d;
        const t = (((a + b) >>> 0) + d) >>> 0;
        this.#d = (d + 1) >>> 0;
        this.#a = b ^ (b >>> 9);
        this.#b = (c + (c << 3)) >>> 0;
        this.#c = ((c << 21) | (c >>> 11)) >>> 0;
        this.#c = (this.#c + t) >>> 0;
        return t >>> 0;
    }
    /** A uniform integer from 0 to n - 1, exact (rejection sampling). */
    intBelow(n) {
        if (!Number.isInteger(n) || n <= 0 || n > 4294967296) {
            throw new Error(`intBelow: bound must be an integer in 1..2^32, got ${n}`);
        }
        const limit = Math.floor(4294967296 / n) * n;
        for (;;) {
            const r = this.nextU32();
            if (r < limit)
                return r % n;
        }
    }
    /** True with probability `permille` out of 1000. */
    chance(permille) {
        return this.intBelow(1000) < permille;
    }
    pick(items) {
        if (items.length === 0)
            throw new Error('pick: empty list');
        return items[this.intBelow(items.length)];
    }
    /** A new array in a random order. The input is not changed. */
    shuffle(items) {
        const out = [...items];
        for (let i = out.length - 1; i > 0; i--) {
            const j = this.intBelow(i + 1);
            const tmp = out[i];
            out[i] = out[j];
            out[j] = tmp;
        }
        return out;
    }
}
