// A scripted Session and toolbox plumbing for tests that need no browser.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createToolbox } from "../src/toolbox.mjs";
import { FIXTURES } from "./helpers.mjs";

export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const refs = new Map();
const refOf = name => { if (!refs.has(name)) refs.set(name, `n${refs.size + 1}`); return refs.get(name); };
export const node = (name, children = [], over = {}) => ({ id: name, ref: refOf(name), name, path: name, active: true, components: ["Transform"], ...(children.length ? { children } : {}), ...over });
const walk = (nodes, visit) => nodes.forEach(n => { visit(n); walk(n.children ?? [], visit); });

/** The bridge's query over a fake tree: name/match/with/without/active/limit. */
function fakeQuery(tree, q = {}) {
    const hits = [];
    const mode = q.match ?? "exact";
    let cut = false;
    walk(tree, n => {
        const names = n.components.filter(c => c !== "Transform");
        if (q.name !== undefined && !(mode === "exact" ? n.name === q.name : mode === "prefix" ? n.name.startsWith(q.name) : n.name.includes(q.name))) return;
        if (q.active !== undefined && n.active !== q.active) return;
        if (q.with?.some(t => !n.components.includes(t)) || q.without?.some(t => n.components.includes(t))) return;
        if (hits.length >= (q.limit ?? 100)) { cut = true; return; }
        hits.push({ ref: n.ref, path: n.path, name: n.name, components: names });
    });
    return { ok: true, value: hits, ...(cut ? { truncated: true } : {}) };
}

function fakeGet(tree, id) {
    let hit;
    walk(tree, n => { if (!hit && (n.id === id || n.ref === id)) hit = n; });
    if (!hit && /^n\d+$/.test(id)) return { ok: false, code: "not-found", message: `no object at "${id}".` };
    const n = hit ?? { name: id, ref: "n0", components: [] };
    return { ok: true, value: { name: n.name, components: [], ref: n.ref, parent: null, activeInHierarchy: n.active ?? true, world: { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } } };
}
/** Holder with `n` children, plus the Camera. */
export const bigTree = n => [node("Camera"), node("Holder", Array.from({ length: n }, (_, i) => node(`Holder/Item${i}`)))];

/** @param {object} [over]  replaces any field; `answers` overrides bridge results by method */
export function fakeSession(over = {}) {
    const calls = [];
    const session = {
        lost: false,
        closed: 0,
        calls,
        timings: { launchMs: 1, loadMs: 2, firstFrameMs: 3 },
        loadResult: { ok: true, value: { name: "Fake", source: "zip", scripts: 1, loadMs: 2 } },
        tree: [node("Camera"), node("Cube")],
        answers: {},
        async load(src) { calls.push(["load", src]); return session.loadResult; },
        async frames(n) { calls.push(["frames", n]); if (session.framesError) throw session.framesError; },
        async bridge(method, ...args) {
            calls.push([method, ...args]);
            if (session.answers[method]) return session.answers[method];
            switch (method) {
                case "tree": return { ok: true, value: session.tree, ...(session.treeTruncated ? { truncated: true } : {}) };
                case "get": return fakeGet(session.tree, args[0]);
                case "query": return fakeQuery(session.tree, args[0]);
                case "features": return { ok: true, value: ["query", "ref", "pose", "scenario", "time", "random", "input", "click", "visible", "capture2", "test", "profile", "write"] };
                case "pause": case "resume": return { ok: true, value: { frame: 7 } };
                case "step": return { ok: true, value: { frame: 7 + args[0], ran: args[0] } };
                case "seed": return { ok: true, value: { seed: args[0] } };
                case "timeScale": return { ok: true, value: { timeScale: args[0] ?? 1 } };
                case "input": return { ok: true, value: { queued: args[0].length } };
                case "click": return { ok: true, value: { clicked: true, at: { x: 1, y: 2 } } };
                case "visible": return { ok: true, value: [{ ref: "n1", path: "Cube", rect: { x: 1, y: 2, w: 3, h: 4 }, depth: 5 }] };
                case "capture": return { ok: true, value: { dataUrl: `data:image/png;base64,${PNG.toString("base64")}`, width: 8, height: 6 } };
                case "scenario": return { ok: true, value: { class: "Main", fields: { speed: 2 } } };
                case "logs": return { ok: true, value: { entries: [{ seq: 1, frame: 0, time: 0, level: "log", message: "hi" }], nextSeq: 2, dropped: 0 } };
                case "memory": return { ok: true, value: { objects: 3 } };
                case "build": return { ok: true, value: { version: "test", builtAt: 1 } };
                default: return { ok: false, code: "error", message: `no ${method}` };
            }
        },
        async screenshot(type) { calls.push(["screenshot", type]); if (session.screenshotError) throw session.screenshotError; return PNG; },
        /** Pixels are not decoded: two buffers are "the same" when their bytes are. */
        async diffImages(expected, actual) {
            calls.push(["diffImages", expected === null ? null : expected.length, actual.length]);
            const same = expected === null || expected.equals(actual);
            return { ok: true, value: { width: 8, height: 6, black: false, ...(expected === null ? {} : { diffPixels: same ? 0 : 3 }), ...(same || expected === null ? {} : { diffPng: PNG.toString("base64") }) } };
        },
        async close() { session.closed++; },
        ...over,
    };
    return session;
}

/** A temp workspace holding an `ok` ZIP, a scenario folder, and a sibling `outside` folder that is not allowed. */
export function workspace() {
    const base = realpathSync.native(mkdtempSync(join(tmpdir(), "webengine-mcp-test-")));
    const root = join(base, "root");
    const outside = join(base, "outside");
    for (const dir of [root, outside, join(root, "folder")]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, "ok.zip"), FIXTURES.ok());
    writeFileSync(join(root, "notes.txt"), "not a scenario");
    writeFileSync(join(outside, "secret.zip"), FIXTURES.ok());
    return { base, root, outside };
}

/** A toolbox over a fake session; `sessions` collects every session it created. */
export function fakeToolbox(extra = {}, sessionOver = {}) {
    const ws = workspace();
    const sessions = [];
    const toolbox = createToolbox({
        roots: [ws.root],
        timeoutMs: 5000,
        createSession: async opts => { const s = fakeSession(sessionOver); s.opts = opts; sessions.push(s); return s; },
        ...extra,
    });
    return { ...ws, toolbox, sessions };
}

export const parse = result => JSON.parse(result.content[0].text);
