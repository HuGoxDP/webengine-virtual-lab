// Pure parts of `explore`: the action PRNG, which keys a scenario mentions, and what counts as a finding. No session in here.
export const FINDING_KINDS = ["exception", "console-error", "nan", "runaway", "lint", "spike"];
export const ACTION_KINDS = ["key", "click", "pointer"];
export const RUNAWAY = 1e6;
export const SPIKE_WARMUP = 2;
export const SPIKE_MIN_SAMPLES = 5;
export const SPIKE_FLOOR_MS = 5;
const MAX_MESSAGE = 500;

/** A seeded generator of floats in [0, 1) (mulberry32): the same seed gives the same sequence on every machine. */
export function mulberry32(seed) {
    let a = (seed ^ 0x9e3779b9) >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The first line of a message, cut short: stacks carry ports and line numbers that differ between runs. */
export const firstLine = message => String(message ?? "").split(/\r?\n/, 1)[0].slice(0, MAX_MESSAGE);

/** The KeyCode values a scenario's scripts spell as `KeyCode.Value` or as a quoted string, in the order of `keyCodes`. */
export function scriptKeys(texts, keyCodes) {
    const body = texts.join("\n");
    return keyCodes.filter(key => new RegExp(`(?:KeyCode\\.|["'])${key}\\b`).test(body));
}

const CALLBACK_THREW = /^\[Engine\] .* threw in \w+\(\)/;

/** The finding kind of one bridge log entry, or null: an `exception` entry and the engine's "threw in update()" error are exceptions, any other error is a console-error. */
export function classifyLog(entry) {
    if (entry.level === "exception") return "exception";
    if (entry.level !== "error") return null;
    return CALLBACK_THREW.test(String(entry.message)) ? "exception" : "console-error";
}

/** `{kind, message}` when a world position is not a finite number (NaN reads as null) or beyond RUNAWAY, else null. */
export function badPose(path, world) {
    const position = world?.position;
    if (!Array.isArray(position)) return null;
    const bad = position.find(v => typeof v !== "number" || !Number.isFinite(v));
    if (bad !== undefined) return { kind: "nan", message: `${path} has a position that is not a number: ${JSON.stringify(position)}` };
    if (position.some(v => Math.abs(v) > RUNAWAY)) return { kind: "runaway", message: `${path} is at ${JSON.stringify(position)}, beyond ${RUNAWAY}` };
    return null;
}

const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};

/** True when the newest sample of `times` (ms per frame) is above `factor` x the median of the earlier ones; the first SPIKE_WARMUP samples (shader compiles) are not compared and need SPIKE_MIN_SAMPLES others before. */
export function isSpike(times, factor) {
    const earlier = times.slice(SPIKE_WARMUP, -1);
    return times.length > SPIKE_WARMUP && earlier.length >= SPIKE_MIN_SAMPLES && times.at(-1) > Math.max(SPIKE_FLOOR_MS, factor * median(earlier));
}

/**
 * One random action, or null when no kind has a target. `have`: {keys, buttons} (paths); `kinds` the enabled kinds; `size` the canvas.
 * @returns {{type: "key", key: string, hold: number} | {type: "click", id: string} | {type: "pointer", x: number, y: number} | null}
 */
export function pickAction(rng, { kinds, keys, buttons, size }) {
    const options = ACTION_KINDS.filter(k => kinds.includes(k) && (k === "key" ? keys.length : k === "click" ? buttons.length : true));
    if (options.length === 0) return null;
    const kind = options[Math.floor(rng() * options.length)];
    const from = list => list[Math.floor(rng() * list.length)];
    if (kind === "key") return { type: "key", key: from(keys), hold: 1 + Math.floor(rng() * 3) };
    if (kind === "click") return { type: "click", id: from(buttons) };
    return { type: "pointer", x: Math.floor(rng() * size.width), y: Math.floor(rng() * size.height) };
}
