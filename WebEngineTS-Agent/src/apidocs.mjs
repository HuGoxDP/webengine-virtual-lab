// Searches the engine's `docs/ai/api.json` (TypeDoc JSON) for api_lookup.
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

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
        const accessor = child.getSignature ?? child.setSignature;
        const summary = (text(child.comment) || text(sig?.comment) || text(child.getSignature?.comment) || text(child.setSignature?.comment)).slice(0, SUMMARY_CHARS);
        const accessorType = child.getSignature?.type ?? child.setSignature?.parameters?.[0]?.type;
        const signature = sig ? signatureText(sig) : child.type ? typeText(child.type) : accessor ? typeText(accessorType) : undefined;
        const inherited = Boolean(child.inheritedFrom ?? sig?.inheritedFrom ?? accessor?.inheritedFrom);
        out.push({ name: child.name, path, kind, summary, inherited, signature: signature ?? `${kind} ${child.name}`, lname: child.name.toLowerCase(), lpath: path.toLowerCase(), lsummary: summary.toLowerCase() });
        if (CONTAINERS.has(child.kind)) collect(child, path, out);
    }
    return out;
}

/** The flat, searchable list of documented symbols; parsed once per file version. */
function index(file) {
    const stamp = `${file}:${statSync(file).mtimeMs}`;
    if (!cache.has(stamp)) cache.set(stamp, withInheritors(collect(JSON.parse(readFileSync(file, "utf8")), "", [])));
    return cache.get(stamp);
}

/** Members re-listed on every subclass are hidden; the declaring entry (unique by name) records how many inherit it. */
function withInheritors(entries) {
    const declared = new Map();
    const inheritedCount = new Map();
    for (const e of entries) {
        if (e.path === e.name) continue;
        if (e.inherited) inheritedCount.set(e.name, (inheritedCount.get(e.name) ?? 0) + 1);
        else declared.set(e.name, [...(declared.get(e.name) ?? []), e]);
    }
    for (const [name, list] of declared) if (list.length === 1 && inheritedCount.has(name)) list[0].inheritedBy = inheritedCount.get(name);
    return entries;
}

const warned = new Set();

/** known-issues.json beside api.json: `{symbol -> issue}`; absent or malformed means none (malformed warns once). */
function readKnownIssues(apiFile) {
    const file = join(dirname(apiFile), "known-issues.json");
    let raw;
    try { raw = readFileSync(file, "utf8"); } catch { return new Map(); }
    try {
        const { issues } = JSON.parse(raw);
        if (!Array.isArray(issues)) throw new Error("`issues` is not an array");
        return new Map(issues.filter(i => typeof i?.symbol === "string").map(({ symbol, gap, summary, workaround }) => [symbol, { gap, summary, workaround }]));
    } catch (e) {
        if (!warned.has(file)) { warned.add(file); process.stderr.write(`wetools: ignoring malformed ${file}: ${e.message}
`); }
        return new Map();
    }
}

function score(entry, token) {
    if (entry.lname === token || entry.lpath === token) return 100;
    if (entry.lname.startsWith(token)) return 60;
    if (entry.lname.includes(token)) return 40;
    if (entry.lpath.includes(token)) return 30;
    return entry.lsummary.includes(token) ? 10 : 0;
}

const NO_HIT_HINT = "No symbol matches. Try one distinctive word, a class name (e.g. Transform) or Class.member; llms-full.txt lists the whole API.";

/**
 * @param {string} file  path of api.json (throws if unreadable); known-issues.json is read from the same folder
 * @returns {{ query: string, total: number, results: object[], note?: string, hint?: string, staleKnownIssues?: string[] }}
 *   Hits are `{name, kind, path, signature, summary, knownIssue?, inheritedBy?, fallback?}`. A member inherited by
 *   subclasses is reported once, on its declaring class. When no entry matches every word, entries matching any
 *   word are returned with `fallback: true`. `staleKnownIssues` lists known-issue symbols that api.json lacks.
 */
export function lookupApi(file, query, limit) {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    const entries = index(file);
    const visible = entries.filter(e => !e.inherited);
    const rank = (pool, matches) => {
        const hits = [];
        for (const entry of pool) {
            const scores = tokens.map(token => score(entry, token));
            if (scores.length && matches(scores)) hits.push({ entry, total: scores.reduce((a, b) => a + b, 0) });
        }
        return hits.sort((a, b) => b.total - a.total || a.entry.path.length - b.entry.path.length || a.entry.path.localeCompare(b.entry.path));
    };
    let hits = rank(visible, scores => scores.every(s => s > 0));
    const fallback = !hits.length && tokens.length > 1;
    if (fallback) hits = rank(visible, scores => scores.some(s => s > 0));
    const issues = readKnownIssues(file);
    const results = hits.slice(0, limit).map(({ entry: { name, kind, path, signature, summary, inheritedBy } }) => ({
        name, kind, path, signature, summary,
        ...(inheritedBy ? { inheritedBy } : {}),
        ...(issues.has(path) ? { knownIssue: issues.get(path) } : {}),
        ...(fallback ? { fallback: true } : {}),
    }));
    const known = new Set(entries.map(e => e.path));
    const stale = [...issues.keys()].filter(symbol => !known.has(symbol));
    return {
        query, total: hits.length, results,
        ...(fallback && hits.length ? { note: "No symbol matched every word; these match some of them." } : {}),
        ...(hits.length ? {} : { hint: NO_HIT_HINT }),
        ...(stale.length ? { staleKnownIssues: stale } : {}),
    };
}
