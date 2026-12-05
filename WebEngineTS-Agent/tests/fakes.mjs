// A scripted Session and toolbox plumbing for tests that need no browser.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createToolbox } from "../src/toolbox.mjs";
import { FIXTURES } from "./helpers.mjs";

export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const node = (name, children = []) => ({ id: name, name, path: name, active: true, components: ["Transform"], ...(children.length ? { children } : {}) });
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
                case "get": return { ok: true, value: { name: args[0], components: [] } };
                case "logs": return { ok: true, value: { entries: [{ seq: 1, frame: 0, time: 0, level: "log", message: "hi" }], nextSeq: 2, dropped: 0 } };
                case "memory": return { ok: true, value: { objects: 3 } };
                case "build": return { ok: true, value: { version: "test", builtAt: 1 } };
                default: return { ok: false, code: "error", message: `no ${method}` };
            }
        },
        async screenshot(type) { calls.push(["screenshot", type]); if (session.screenshotError) throw session.screenshotError; return PNG; },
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
