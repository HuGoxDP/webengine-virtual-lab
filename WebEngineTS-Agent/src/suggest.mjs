// "Did you mean": the closest valid name for a misspelled argument, enum value or KeyCode, and the valid KeyCode list.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE_DTS = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "engine", "WebEngineTS.d.ts");

/** Optimal-string-alignment distance: insert, delete, substitute and swap of neighbours cost 1 each. */
function distance(a, b) {
    const rows = [];
    for (let i = 0; i <= a.length; i++) {
        rows.push([i]);
        for (let j = 1; j <= b.length; j++) {
            rows[i][j] = i === 0 ? j : Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
        }
    }
    return rows[a.length][b.length];
}

/**
 * The candidate closest to `name` (a case-only difference counts as 0), or null when none is close enough:
 * one edit up to 4 characters, two up to 8, three beyond.
 * @param {unknown} name
 * @param {readonly string[]} candidates
 */
export function suggest(name, candidates) {
    if (typeof name !== "string" || name === "") return null;
    const limit = name.length <= 4 ? 1 : name.length <= 8 ? 2 : 3;
    let best = null;
    let bestDistance = limit + 1;
    for (const candidate of candidates) {
        const d = distance(name.toLowerCase(), candidate.toLowerCase());
        if (d < bestDistance) [best, bestDistance] = [candidate, d];
    }
    return best;
}

/** `message`, plus the suggestion when there is one. */
export const withSuggestion = (message, suggestion) => (suggestion ? `${message}; did you mean "${suggestion}"?` : message);

/** The KeyboardEvent.code values, used when the engine's KeyCode enum cannot be read. */
export const FALLBACK_KEY_CODES = Object.freeze([
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(c => `Key${c}`),
    ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
    ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
    ...Array.from({ length: 10 }, (_, i) => `Numpad${i}`),
    "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Enter", "Escape", "Tab", "Backspace", "Delete", "Insert",
    "Home", "End", "PageUp", "PageDown", "CapsLock", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight",
    "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Backquote", "Comma", "Period", "Slash",
]);

/** The KeyCode values declared in `declaration` (a .d.ts text), or null without a usable enum. */
export function parseKeyCodes(declaration) {
    const body = /declare enum KeyCode \{([^}]*)\}/.exec(declaration)?.[1];
    const values = body ? [...body.matchAll(/=\s*"([^"]+)"/g)].map(m => m[1]) : [];
    return values.length ? values : null;
}

/** The engine's KeyCode values from its .d.ts (read once, at startup), else the fixed list. */
export function loadKeyCodes(file = ENGINE_DTS) {
    try {
        return parseKeyCodes(readFileSync(file, "utf8")) ?? FALLBACK_KEY_CODES;
    } catch {
        return FALLBACK_KEY_CODES; // no engine bundle yet: doctor-style problems are reported elsewhere
    }
}

export const KEY_CODES = loadKeyCodes();
