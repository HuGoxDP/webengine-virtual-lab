// Maps stack frames of scenario scripts and tests (`scripts/X.js:line:col`, `tests/X.js:…`) back to `X.ts` through the `.js.map` files of a built ZIP.
// A map is untrusted input: size-capped, parsed defensively, never evaluated, and its `sources` are never read; the TypeScript
// name comes from the script's own ZIP path, so nothing a map says can point outside the scenario.
import { listEntries, readEntry } from "./zipinfo.mjs";

export const MAX_MAP_BYTES = 5 * 1024 * 1024;
const ERROR_LEVELS = new Set(["error", "exception"]);
// An optional page origin, then the ZIP path the engine names in `//# sourceURL`, then line and column.
const FRAME = /(?:https?:\/\/[^\s()/]+\/)?((?:scripts|tests)\/[^\s():]+?\.js):(\d+):(\d+)/g;
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** One segment's VLQ fields; throws on a character outside base64. */
function vlq(text) {
    const values = [];
    let value = 0;
    let shift = 0;
    for (const ch of text) {
        const digit = BASE64.indexOf(ch);
        if (digit < 0) throw new SyntaxError("bad VLQ");
        value += (digit & 31) << shift;
        if (digit & 32) {
            shift += 5;
        } else {
            values.push(value & 1 ? -(value >> 1) : value >> 1);
            value = 0;
            shift = 0;
        }
    }
    if (shift !== 0) throw new SyntaxError("truncated VLQ");
    return values;
}

/** @returns {number[][][]}  per generated line, segments `[genCol, srcLine, srcCol]` ordered by column; throws on bad input */
function decode(mappings, sourceCount) {
    let source = 0;
    let line = 0;
    let col = 0;
    return mappings.split(";").map(part => {
        let gen = 0;
        const segments = [];
        for (const text of part.split(",")) {
            if (text === "") continue;
            const v = vlq(text);
            gen += v[0];
            if (v.length < 4) continue;
            source += v[1];
            line += v[2];
            col += v[3];
            if (source < 0 || source >= sourceCount || line < 0 || col < 0 || gen < 0) throw new RangeError("segment out of range");
            segments.push([gen, line, col]);
        }
        return segments;
    });
}

/** The segment at or before `col` on the line; before the first one, the first. */
function lookup(lines, line, col) {
    const segments = lines[line];
    if (!segments?.length) return null;
    let found = segments[0];
    for (const s of segments) if (s[0] <= col) found = s;
    return found;
}

/** @param {Buffer} zip  a built scenario ZIP; maps are read from it lazily, once per script */
export function createStackMapper(zip) {
    let entries;
    const maps = new Map();

    const entryFor = name => {
        if (!entries) {
            try {
                entries = new Map(listEntries(zip).map(f => [f.name, f]));
            } catch {
                entries = new Map();
            }
        }
        return entries.get(name);
    };

    /** The decoded lines of `scripts/X.js`'s map, or null (none, oversized, malformed): the frame then stays as it is. */
    function mapOf(jsPath) {
        if (maps.has(jsPath)) return maps.get(jsPath);
        let lines = null;
        try {
            const file = entryFor(`${jsPath}.map`);
            const bytes = file && readEntry(zip, file, MAX_MAP_BYTES);
            if (bytes) {
                const map = JSON.parse(bytes.toString("utf8"));
                if (map?.version === 3 && typeof map.mappings === "string" && Array.isArray(map.sources) && map.sources.length > 0) lines = decode(map.mappings, map.sources.length);
            }
        } catch {
            lines = null;
        }
        maps.set(jsPath, lines);
        return lines;
    }

    function frame(path, line, col) {
        let jsPath = path;
        try {
            jsPath = decodeURIComponent(path);
        } catch { /* keeps the raw name */ }
        const hit = lookup(mapOf(jsPath) ?? [], line - 1, col - 1);
        return hit && { file: jsPath.replace(/\.js$/, ".ts"), line: hit[1] + 1, col: hit[2] + 1 };
    }

    return {
        /** @returns {{ stack: string, source?: { file: string, line: number, col: number } }}  `source` is the first frame that mapped */
        map(stack) {
            if (typeof stack !== "string") return { stack };
            let source;
            const mapped = stack.replace(FRAME, (all, path, line, col) => {
                const at = frame(path, Number(line), Number(col));
                if (!at) return all;
                source ??= at;
                return `${at.file}:${at.line}:${at.col}`;
            });
            return source ? { stack: mapped, source } : { stack };
        },

        /** A log entry with its stack rewritten and `source` set; error and exception entries only, others come back as given. */
        entry(entry) {
            if (!entry || !ERROR_LEVELS.has(entry.level) || typeof entry.stack !== "string") return entry;
            const { stack, source } = this.map(entry.stack);
            return source ? { ...entry, stack, source } : entry;
        },
    };
}
