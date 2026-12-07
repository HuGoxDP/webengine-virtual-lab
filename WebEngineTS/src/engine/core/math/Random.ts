/**
 * Seedable pseudo-random numbers, after Unity's `Random`.
 *
 * @remarks
 * Unseeded, the sequence differs on every page load. After {@link seed} it is
 * the same every time, which is what a reproducible test run needs. One
 * generator is shared by the whole page; `Math.random` stays unseeded.
 */
export class Random {
    private static _state: number = (Math.random() * 0x100000000) >>> 0;

    /** Restarts the sequence from `s` (taken modulo 2^32; fractions are dropped). */
    public static seed(s: number): void {
        Random._state = s >>> 0;
    }

    /** mulberry32: the next 32 random bits. */
    private static _next(): number {
        let t = (Random._state = (Random._state + 0x6d2b79f5) >>> 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (t ^ (t >>> 14)) >>> 0;
    }

    /** A random number in `[0, 1)`. Unity's `Random.value` is `[0, 1]`; this one never reaches 1. */
    public static get value(): number {
        return Random._next() / 0x100000000;
    }

    /**
     * A random number between `a` and `b`, as Unity's `Random.Range`: a float
     * in `[a, b]` (both ends possible), or, when both arguments are integers,
     * an integer in `[a, b)` (the upper end excluded). Non-finite arguments
     * give `NaN`.
     */
    public static range(a: number, b: number): number {
        if (Number.isInteger(a) && Number.isInteger(b)) {
            const lo = Math.min(a, b), hi = Math.max(a, b);
            return lo + Math.floor(Random.value * (hi - lo));
        }
        return a + (Random._next() / 0xffffffff) * (b - a);
    }
}
