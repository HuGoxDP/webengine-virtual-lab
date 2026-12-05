// Searches the engine's `docs/ai/api.json` (TypeDoc JSON) for api_lookup.
import { readFileSync, statSync } from "node:fs";

const KINDS = { 8: "enum", 16: "enum-member", 32: "variable", 64: "function", 128: "class", 256: "interface", 512: "constructor", 1024: "property", 2048: "method", 262144: "accessor", 2097152: "type" };
const CONTAINERS = new Set([8, 128, 256]);
const SUMMARY_CHARS = 240;
const cache = new Map();

const text = comment => (comment?.summary ?? []).map(part => part.text).join("").replace(/\s+/g, " ").trim();

function typeText(t, depth = 0) {
    if (!t || depth > 4) return "unknown";
    const next = x => typeText(x, depth + 1);
    switch (t.type) {
        case "intrinsic": return t.name;
        case "reference": return t.typeArguments?.length ? `${t.name}<${t.typeArguments.map(next).join(", ")}>` : t.name;
        case "array": return `${next(t.elementType)}[]`;
        case "union": return t.types.map(next).join(" | ");
        case "intersection": return t.types.map(next).join(" & ");
        case "literal": return JSON.stringify(t.value);
        case "tuple": return `[${(t.elements ?? []).map(next).join(", ")}]`;
        case "typeOperator": return `${t.operator} ${next(t.target)}`;
        case "reflection": return t.declaration?.signatures ? "Function" : "object";
        default: return t.name ?? "unknown";
    }
}

const signatureText = sig => `(${(sig.parameters ?? []).map(p => `${p.name}${p.flags?.isOptional || p.defaultValue !== undefined ? "?" : ""}: ${typeText(p.type)}`).join(", ")})${sig.type ? `: ${typeText(sig.type)}` : ""}`;

function collect(node, parent, out) {
    for (const child of node.children ?? []) {
        const kind = KINDS[child.kind];
        if (!kind) continue;
        const path = parent ? `${parent}.${child.name}` : child.name;
        const sig = child.signatures?.[0];
        const summary = (text(child.comment) || text(sig?.comment)).slice(0, SUMMARY_CHARS);
        const signature = sig ? signatureText(sig) : child.type ? typeText(child.type) : undefined;
        out.push({ name: child.name, path, kind, summary, ...(signature ? { signature } : {}), lname: child.name.toLowerCase(), lpath: path.toLowerCase(), lsummary: summary.toLowerCase() });
        if (CONTAINERS.has(child.kind)) collect(child, path, out);
    }
    return out;
}

/** The flat, searchable list of documented symbols; parsed once per file version. */
function index(file) {
    const stamp = `${file}:${statSync(file).mtimeMs}`;
    if (!cache.has(stamp)) cache.set(stamp, collect(JSON.parse(readFileSync(file, "utf8")), "", []));
    return cache.get(stamp);
}

function score(entry, token) {
    if (entry.lname === token || entry.lpath === token) return 100;
    if (entry.lname.startsWith(token)) return 60;
    if (entry.lname.includes(token)) return 40;
    if (entry.lpath.includes(token)) return 30;
    return entry.lsummary.includes(token) ? 10 : 0;
}

/**
 * @param {string} file  path of api.json (throws if unreadable)
 * @returns {{ query: string, total: number, results: object[] }}  `results` is empty when nothing matches
 */
export function lookupApi(file, query, limit) {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    for (const entry of index(file)) {
        const scores = tokens.map(token => score(entry, token));
        if (scores.length && scores.every(s => s > 0)) hits.push({ entry, total: scores.reduce((a, b) => a + b, 0) });
    }
    hits.sort((a, b) => b.total - a.total || a.entry.path.length - b.entry.path.length || a.entry.path.localeCompare(b.entry.path));
    const results = hits.slice(0, limit).map(({ entry: { name, kind, path, signature, summary } }) => ({ name, kind, path, ...(signature ? { signature } : {}), summary }));
    return { query, total: hits.length, results };
}
