/**
 * FNV-1a hashing over integers and text, used to fingerprint replays.
 * A replay is correct when replaying it produces the same hash.
 */
export class Hasher {
    #h = 0x811c9dc5;
    int(v) {
        if (!Number.isInteger(v))
            throw new Error(`Hasher.int: not an integer: ${v}`);
        this.#h = Math.imul(this.#h ^ (v | 0), 16777619) >>> 0;
        return this;
    }
    text(s) {
        this.int(s.length);
        for (let i = 0; i < s.length; i++)
            this.int(s.charCodeAt(i));
        return this;
    }
    get value() {
        return this.#h >>> 0;
    }
}
export function toHex8(n) {
    return (n >>> 0).toString(16).padStart(8, '0');
}
