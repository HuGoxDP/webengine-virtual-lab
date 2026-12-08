// scenario_lint rules: static ones over a scenario folder or ZIP, live ones over bridge data, and the baseline filter.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { listEntries, readEntry } from "./zipinfo.mjs";

const MAX_TEXT = 4 * 1024 * 1024;
const MAX_LIVE_OBJECTS = 2000;
const SCRIPT_EXT = /\.(ts|js|mjs)$/;
const META_TYPES = { id: "string", name: "string", description: "string", version: "string", category: "string", entryScene: "string", contentVersion: "number", graded: "boolean", author: "object", streaming: "object" };
const MANIFEST_KEYS = ["manifestVersion", "engineVersion", "entryPoint", "assets", "metadata"];

const finding = (rule, severity, message, fix, where = {}) => ({ rule, severity, ...where, message, fix });

/** A scenario reader over a folder or a ZIP: `names` (forward-slash, relative) and `text(name)`; `zip` marks the ZIP layout. */
export function openSource(target, zipBuffer) {
    if (zipBuffer) {
        const files = listEntries(zipBuffer);
        const byName = new Map(files.map(f => [f.name, f]));
        return { zip: true, names: files.map(f => f.name), text: name => (byName.has(name) ? readEntry(zipBuffer, byName.get(name), MAX_TEXT)?.toString("utf8") ?? null : null) };
    }
    const names = [];
    const walk = dir => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
            if (e.name === "node_modules" || e.name.startsWith(".")) continue;
            const full = join(dir, e.name);
            if (e.isDirectory()) walk(full);
            else if (e.isFile()) names.push(relative(target, full).replace(/\\/g, "/"));
        }
    };
    walk(target);
    return { zip: false, names, text: name => (statSync(join(target, name), { throwIfNoEntry: false })?.size <= MAX_TEXT ? readFileSync(join(target, name), "utf8") : null) };
}

const stem = name => name.replace(SCRIPT_EXT, "");

/** Script stems reachable from `entry` through relative imports. */
function reachable(src, entry, scripts) {
    const known = new Set(scripts.map(stem));
    const seen = new Set();
    const queue = [stem(entry)];
    while (queue.length) {
        const from = queue.pop();
        if (seen.has(from)) continue;
        seen.add(from);
        const file = scripts.find(s => stem(s) === from);
        const body = file && src.text(file);
        if (!body) continue;
        for (const m of body.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
            const base = stem(posix.normalize(posix.join(posix.dirname(file), m[1])));
            const next = [base, `${base}/index`].find(c => known.has(c));
            if (next) queue.push(next);
        }
    }
    return seen;
}

/** The entry script: the manifest's entryPoint (ZIP) or the one class extending ScenarioBehaviour (folder). */
function findEntry(src, scripts, manifest) {
    if (src.zip) return scripts.find(s => s === `scripts/${manifest?.entryPoint}` || s.endsWith(`/${manifest?.entryPoint}`));
    return scripts.find(s => /class\s+\w+\s+extends\s+ScenarioBehaviour\b/.test(src.text(s) ?? ""));
}

/** Static findings for a folder or ZIP reader. */
export function staticFindings(src) {
    const out = [];
    const file = src.zip ? "manifest.json" : "scenario.meta.json";
    let meta = {};
    const raw = src.text(file);
    if (raw === null && src.zip) {
        out.push(finding("not-found", "error", "the ZIP has no manifest.json", "pack the scenario with ScenarioCreator build-package.mjs", { file }));
    } else if (raw !== null) {
        try {
            meta = JSON.parse(raw);
        } catch (e) {
            out.push(finding("meta-type", "error", `${file} is not valid JSON (${e.message})`, "fix the JSON syntax", { file }));
        }
        if (meta === null || typeof meta !== "object" || Array.isArray(meta)) {
            out.push(finding("meta-type", "error", `${file} must hold a JSON object`, "make the top level an object", { file }));
            meta = {};
        }
    }
    for (const [key, value] of Object.entries(meta)) {
        const want = META_TYPES[key];
        if (want && typeof value !== want) out.push(finding("meta-type", "error", `${file}: "${key}" must be a ${want}, got ${JSON.stringify(value)}`, `make "${key}" a ${want}`, { file }));
        else if (!want && !key.startsWith("_") && !(src.zip && MANIFEST_KEYS.includes(key))) out.push(finding("meta-unknown-key", "warn", `${file}: unknown key "${key}"`, `remove "${key}" or fix its spelling (known: ${Object.keys(META_TYPES).join(", ")})`, { file }));
    }
    const scene = typeof meta.entryScene === "string" ? meta.entryScene.replace(/\\/g, "/").replace(/^(\.\/|assets\/)+/, "") : "";
    if (scene && !src.names.includes(`assets/${scene}`)) out.push(finding("entry-missing", "error", `entryScene "${meta.entryScene}" is not in assets/`, `add assets/${scene} or remove entryScene`, { file }));

    const scripts = src.names.filter(n => n.startsWith("scripts/") && SCRIPT_EXT.test(n) && !n.endsWith(".d.ts"));
    const hasTests = src.names.some(n => n.startsWith("tests/") && SCRIPT_EXT.test(n));
    if (!hasTests) {
        const user = scripts.find(s => /\bScenarioTest\b/.test(src.text(s) ?? ""));
        if (user) out.push(finding("tests-missing", "warn", `${user} uses ScenarioTest but the scenario has no tests/ files`, "add tests/*.ts that call ScenarioTest.define", { file: user }));
    }
    const entry = findEntry(src, scripts, meta);
    if (entry) {
        const used = reachable(src, entry, scripts);
        for (const s of scripts) if (!used.has(stem(s))) out.push(finding("script-unused", "warn", `${s} is never imported from the entry script ${entry}`, "import it from the entry script or delete it", { file: s }));
    }
    if (src.zip && Array.isArray(meta.assets)) {
        for (const a of meta.assets) if (typeof a?.path === "string" && !src.names.includes(a.path)) out.push(finding("asset-missing", "error", `manifest asset ${a.path} is not in the ZIP`, "rebuild the package or remove the asset from the manifest", { file: a.path }));
    }
    return out;
}

/** True for a scale component that cannot draw anything. */
const badNumber = n => typeof n !== "number" || !Number.isFinite(n) || n === 0;
/** A scale array/object with a NaN, Infinity or 0 component. */
const badScale = scale => (Array.isArray(scale) ? scale : scale && typeof scale === "object" ? [scale.x, scale.y, scale.z] : []).some(badNumber);

/**
 * Live findings from bridge data: `rows` (flattened tree, with `path`), `scales` ({path: scale}), `memory`, budgets `{textureBytes, drawCalls}`.
 */
export function liveFindings({ rows, scales, memory, budgets }) {
    const out = [];
    const seen = new Map();
    for (const r of rows) {
        const key = `${r.parent ?? ""}\0${r.name}`;
        if (seen.has(key)) out.push(finding("dup-sibling", "warn", `"${r.name}" has the same name as a sibling`, "rename one of them: paths and queries by name cannot tell them apart", { path: r.id }));
        seen.set(key, true);
        if (r.components.includes("MissingComponent")) out.push(finding("missing-component", "error", `${r.id} has a component whose script is not registered`, "import the script from the entry module or remove the component", { path: r.id }));
    }
    for (const [path, scale] of Object.entries(scales)) if (badScale(scale)) out.push(finding("bad-scale", "error", `${path} has scale ${JSON.stringify(scale)} (NaN, Infinity or 0)`, "set a finite non-zero scale", { path }));
    if (!rows.some(r => r.components.includes("Camera"))) out.push(finding("no-camera", "error", "the scene has no Camera", "add a GameObject with a Camera component"));
    if (!rows.some(r => r.components.some(c => /Light$/.test(c)))) out.push(finding("no-light", "warn", "the scene has no light", "add a DirectionalLight or AmbientLight"));
    const vram = memory?.renderer?.estimatedTextureVramBytes;
    if (typeof vram === "number" && vram > budgets.textureBytes) out.push(finding("texture-budget", "warn", `texture memory ${(vram / 1048576).toFixed(1)} MB exceeds the ${(budgets.textureBytes / 1048576).toFixed(0)} MB budget`, "shrink textures or compress them (KTX2), mark unused ones Lazy"));
    const calls = memory?.renderStats?.drawCalls;
    if (typeof calls === "number" && calls > budgets.drawCalls) out.push(finding("drawcall-budget", "warn", `${calls} draw calls exceed the budget of ${budgets.drawCalls}`, "share materials, merge meshes or use instancing"));
    return out;
}

export const MAX_SCANNED = MAX_LIVE_OBJECTS;

/** The findings a baseline entry `{rule, file?, path?}` hides: same rule, and every given file/path equal. */
export function applyBaseline(findings, baseline) {
    const hidden = f => baseline.some(b => b.rule === f.rule && (b.file === undefined || b.file === f.file) && (b.path === undefined || b.path === f.path));
    const kept = findings.filter(f => !hidden(f));
    return { findings: kept, suppressed: findings.length - kept.length };
}

/** Parsed baseline text: an array of objects with a string `rule`; throws a plain Error naming the problem. */
export function parseBaseline(text) {
    let list;
    try {
        list = JSON.parse(text);
    } catch {
        throw new Error("the baseline is not valid JSON");
    }
    if (!Array.isArray(list) || list.some(b => b === null || typeof b !== "object" || typeof b.rule !== "string")) throw new Error("the baseline must be a JSON list of {rule, file?, path?}");
    return list;
}
