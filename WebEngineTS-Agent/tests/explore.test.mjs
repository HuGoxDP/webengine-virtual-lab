// Phase 2 of P4 without a browser: why on render-state, the explore helpers and handler on a fake session, report_gap.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { badPose, classifyLog, firstLine, isSpike, mulberry32, pickAction, scriptKeys } from "../src/explore.mjs";
import { gapDraft } from "../src/gap.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { fakeSession, node, parse, workspace } from "./fakes.mjs";

const CAMERA = node("Camera", [], { components: ["Transform", "Camera"] });
const FEATURES = ["query", "ref", "pose", "scenario", "time", "random", "input", "click", "visible", "capture2", "test", "profile", "write"];
const base = { transform: {}, components: [], parent: null, active: true, activeInHierarchy: true, world: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } };

describe("DW-2.1 visible why on a render-state engine", () => {
    const CAM = { ...base, name: "Cam", ref: "n1", layer: 0, components: [{ type: "Camera", fields: { enabled: true } }], camera: { cullingMask: 0b1 } };
    const gets = {
        Cam: CAM,
        Off: { ...base, name: "Off", ref: "n2", layer: 0, renderer: { enabled: false, materials: [{ opacity: 1, transparent: false }] } },
        Hidden: { ...base, name: "Hidden", ref: "n3", layer: 3, renderer: { enabled: true, materials: [{ opacity: 1, transparent: false }] } },
        Clear: { ...base, name: "Clear", ref: "n4", layer: 0, renderer: { enabled: true, materials: [{ opacity: 0, transparent: true }] } },
        Faint: { ...base, name: "Faint", ref: "n5", layer: 0, renderer: { enabled: true, materials: [{ opacity: 0.3, transparent: true }] } },
        Empty: { ...base, name: "Empty", ref: "n6", layer: 0 },
    };
    async function why(id, { features = [...FEATURES, "render-state"], cams = ["Cam"] } = {}) {
        const tree = [node("Cam"), ...Object.keys(gets).filter(k => k !== "Cam").map(k => node(k))];
        const w = workspace();
        const toolbox = createToolbox({ roots: [w.root], createSession: async () => fakeSession({
            tree,
            async bridge(m, ...a) {
                if (m === "features") return { ok: true, value: features };
                if (m === "get") return Object.values(gets).find(g => g.name === a[0] || g.ref === a[0]) ? { ok: true, value: Object.values(gets).find(g => g.name === a[0] || g.ref === a[0]) } : { ok: false, code: "not-found", message: "no" };
                if (m === "query") return { ok: true, value: cams.map(c => ({ ref: gets[c].ref, path: c, name: c, components: ["Camera"] })) };
                if (m === "visible") return { ok: true, value: [{ ref: "n99", path: "other" }] };
                return fakeSession({ tree }).bridge(m, ...a);
            },
        }) });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        return parse(await toolbox.call("visible", { why: id }));
    }
    test("DW-2.1 a disabled renderer is renderer-disabled, unchecked is empty", async () => {
        const r = await why("Off");
        assert.equal(r.firstFailing, "renderer-disabled");
        assert.deepEqual(r.unchecked, []);
    });
    test("DW-2.1 a layer every camera masks out is layer-culled; one camera drawing it is not", async () => {
        const r = await why("Hidden");
        assert.equal(r.firstFailing, "layer-culled");
        assert.match(r.checks.find(c => c.id === "layer-culled").detail, /layer 3.*Cam mask 0x1/);
        gets.Cam2 = { ...CAM, name: "Cam2", ref: "n7", camera: { cullingMask: 0xffffffff } };
        const ok = await why("Hidden", { cams: ["Cam", "Cam2"] });
        assert.notEqual(ok.firstFailing, "layer-culled");
        delete gets.Cam2;
    });
    test("DW-2.1 only a camera that is active and enabled counts", async () => {
        gets.Off2 = { ...CAM, name: "Off2", ref: "n8", camera: { cullingMask: 0xffffffff }, components: [{ type: "Camera", fields: { enabled: false } }] };
        assert.equal((await why("Hidden", { cams: ["Cam", "Off2"] })).firstFailing, "layer-culled");
        delete gets.Off2;
    });
    test("DW-2.1 opacity 0 on every material is transparent; opacity above 0 with transparent true is visible", async () => {
        assert.equal((await why("Clear")).firstFailing, "transparent");
        const faint = await why("Faint");
        assert.equal(faint.checks.find(c => c.id === "transparent").ok, true);
    });
    test("DW-2.1 an object without a renderer passes the three render checks", async () => {
        const r = await why("Empty");
        assert.deepEqual(r.checks.filter(c => ["renderer-disabled", "layer-culled", "transparent"].includes(c.id)).map(c => c.ok), [true, true, true]);
    });
    test("DW-2.1 without the render-state feature the three stay unchecked and no camera is read", async () => {
        const r = await why("Hidden", { features: FEATURES });
        assert.deepEqual(r.unchecked, ["renderer-disabled", "layer-culled", "transparent"]);
        assert.deepEqual(r.checks.map(c => c.id), ["inactive-self", "inactive-parent", "zero-scale", "outside-frustum"]);
    });
});

describe("DW-2.3 explore helpers", () => {
    test("the PRNG repeats per seed and differs between seeds", () => {
        const take = seed => { const r = mulberry32(seed); return [r(), r(), r()]; };
        assert.deepEqual(take(5), take(5));
        assert.notDeepEqual(take(5), take(6));
        assert.ok(take(1).every(v => v >= 0 && v < 1));
    });
    test("scriptKeys finds KeyCode.X and quoted names, in list order", () => {
        assert.deepEqual(scriptKeys(["if (Input.getKeyDown(KeyCode.Space)) {} k('KeyW')", "KeyCode.KeyWX"], ["KeyW", "Space", "KeyA"]), ["KeyW", "Space"]);
        assert.deepEqual(scriptKeys([""], ["Space"]), []);
    });
    test("classifyLog: exception, a callback that threw, a plain error, the rest", () => {
        assert.equal(classifyLog({ level: "exception", message: "x" }), "exception");
        assert.equal(classifyLog({ level: "error", message: '[Engine] Boom on "Cube" threw in update(): Error: x' }), "exception");
        assert.equal(classifyLog({ level: "error", message: "bad" }), "console-error");
        assert.equal(classifyLog({ level: "warn", message: "w" }), null);
    });
    test("badPose: null (NaN), Infinity, beyond 1e6, fine, no world", () => {
        assert.equal(badPose("A", { position: [null, 0, 0] }).kind, "nan");
        assert.equal(badPose("A", { position: [0, Infinity, 0] }).kind, "nan");
        assert.equal(badPose("A", { position: [0, -2e6, 0] }).kind, "runaway");
        assert.equal(badPose("A", { position: [1e6, 0, 0] }), null);
        assert.equal(badPose("A", undefined), null);
    });
    test("DW-2.3 isSpike on a series: a tall last sample after enough samples; warm-up, short series and the floor never", () => {
        const calm = [30, 30, 10, 11, 10, 12, 10, 11];
        assert.equal(isSpike([...calm, 60], 3), true);
        assert.equal(isSpike([...calm, 20], 3), false);
        assert.equal(isSpike([200, 200, 10, 10, 60], 3), false);
        assert.equal(isSpike([...calm.map(() => 1), 4], 3), false);
    });
    test("firstLine cuts a stack and long text", () => {
        assert.equal(firstLine("a\n  at b"), "a");
        assert.equal(firstLine("x".repeat(900)).length, 500);
        assert.equal(firstLine(undefined), "");
    });
    test("pickAction: only enabled kinds with targets; none when nothing applies", () => {
        const r = mulberry32(3);
        const size = { width: 100, height: 50 };
        assert.equal(pickAction(r, { kinds: ["key"], keys: [], buttons: [], size }), null);
        assert.equal(pickAction(r, { kinds: ["click"], keys: [], buttons: ["B"], size }).id, "B");
        const p = pickAction(r, { kinds: ["pointer"], keys: [], buttons: [], size });
        assert.ok(p.x < 100 && p.y < 50);
        assert.equal(pickAction(r, { kinds: ["key"], keys: ["Space"], buttons: [], size }).key, "Space");
    });
});

describe("explore on a fake session", () => {
    function setup({ logs = () => [], steps = () => ({}), tree = [CAMERA, node("Cube")], world } = {}) {
        const w = workspace();
        const sessions = [];
        const toolbox = createToolbox({ roots: [w.root], caps: ["control", "test"], createSession: async () => {
            const defaults = fakeSession({ tree });
            let frame = 0;
            const s = fakeSession({
                tree,
                async bridge(m, ...a) {
                    if (m === "features") return { ok: true, value: FEATURES };
                    if (m === "step") { const n = a[0]; const extra = steps(frame, n); frame += n; return { ok: true, value: { frame, ran: n, ...extra } }; }
                    if (m === "logs") return { ok: true, value: { entries: logs(frame), nextSeq: frame + 1, dropped: 0 } };
                    if (m === "get" && world) return { ok: true, value: { ...(await defaults.bridge(m, ...a)).value, world: world(frame) } };
                    return defaults.bridge(m, ...a);
                },
            });
            sessions.push(s);
            return s;
        } });
        return { ...w, toolbox, sessions, explore: args => toolbox.call("explore", { src: "ok.zip", ...args }) };
    }
    test("DW-2.3 a clean run reports no findings and writes no file", async () => {
        const t = setup();
        const r = parse(await t.explore({ frames: 100 }));
        assert.deepEqual([r.runs, r.frames, r.findings], [1, 100, []]);
    });
    test("an exception from step ends the run with a replay file holding expect and the steps so far", async () => {
        const t = setup({ steps: frame => (frame >= 30 ? { error: { frame: 31, message: "kaboom\n at x" } } : {}) });
        const r = parse(await t.explore({ frames: 200, out: "found" }));
        const [f] = r.findings;
        assert.deepEqual([f.kind, f.message], ["exception", "kaboom"]);
        assert.ok(f.frame <= 40 && f.replay.startsWith(join(t.root, "found")));
        const doc = JSON.parse(readFileSync(f.replay, "utf8"));
        assert.deepEqual(doc.expect, { kind: "exception", message: "kaboom" });
        assert.equal(doc.version, 1);
        assert.deepEqual(doc.checkpoints, []);
    });
    test("an error log entry is a console-error finding", async () => {
        const t = setup({ logs: frame => (frame >= 20 ? [{ seq: 1, level: "error", message: "bad thing" }] : []) });
        assert.deepEqual(parse(await t.explore({ frames: 100 })).findings.map(f => [f.kind, f.message]), [["console-error", "bad thing"]]);
    });
    test("DW-2.3 nan and runaway positions are found with the object's path", async () => {
        const nan = setup({ world: frame => ({ position: frame >= 20 ? [null, 0, 0] : [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }) });
        const a = parse(await nan.explore({ frames: 200 })).findings[0];
        assert.deepEqual([a.kind, typeof a.path], ["nan", "string"]);
        const far = setup({ world: frame => ({ position: [frame >= 20 ? 5e6 : 0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }) });
        assert.equal(parse(await far.explore({ frames: 200 })).findings[0].kind, "runaway");
    });
    test("DW-2.3 a lint error (no camera) is found on frame 0 with a replay of zero events", async () => {
        const t = setup({ tree: [node("Cube")] });
        const [f] = parse(await t.explore({ frames: 50 })).findings;
        assert.deepEqual([f.kind, f.frame], ["lint", 0]);
        assert.match(f.message, /^no-camera/);
        assert.deepEqual(JSON.parse(readFileSync(f.replay, "utf8")).events, []);
    });
    test("DW-2.3 the same seed and options give the same findings", async () => {
        const run = async () => parse(await setup({ steps: frame => (frame >= 50 ? { error: { frame: 51, message: "same" } } : {}) }).explore({ frames: 300, seed: 9 })).findings.map(({ replay, ...rest }) => rest);
        assert.deepEqual(await run(), await run());
    });
    test("DW-2.3 spikeFactor reports a spike on a slow chunk; without it the slow chunk is ignored", async () => {
        const slow = frame => (frame >= 120 && frame < 130 ? new Promise(r => setTimeout(r, 80)) : null);
        const make = () => {
            const w = workspace();
            return createToolbox({ roots: [w.root], caps: ["test"], createSession: async () => {
                let frame = 0;
                const d = fakeSession({ tree: [CAMERA, node("Cube")] });
                return fakeSession({ tree: [CAMERA, node("Cube")], async bridge(m, ...a) {
                    if (m === "features") return { ok: true, value: FEATURES };
                    if (m === "step") { await slow(frame); frame += a[0]; return { ok: true, value: { frame, ran: a[0] } }; }
                    return d.bridge(m, ...a);
                } });
            } });
        };
        const spiked = parse(await make().call("explore", { src: "ok.zip", frames: 400, spikeFactor: 3, actions: ["pointer"] }));
        assert.equal(spiked.findings[0]?.kind, "spike", JSON.stringify(spiked));
        assert.equal(parse(await make().call("explore", { src: "ok.zip", frames: 400, actions: ["pointer"] })).findings.length, 0);
    });
    test("a scenario with no UI and no keys still runs on pointer and steps", async () => {
        let steps = 0;
        const t = setup({ steps: () => { steps++; return {}; } });
        const r = parse(await t.explore({ frames: 60 }));
        assert.deepEqual([r.frames, r.findings], [60, []]);
        assert.ok(steps >= 6);
    });
    test("frames below 1, fractional or above 20000 and an unknown action are bad-input; an out folder outside the roots too", async () => {
        const t = setup();
        for (const bad of [{ frames: 0 }, { frames: 1.5 }, { frames: 20001 }, { actions: ["jump"] }, { out: "../escape" }, { spikeFactor: 1 }]) {
            const r = await t.explore(bad);
            assert.equal(parse(r).code, "bad-input", JSON.stringify(bad));
        }
        assert.equal(t.sessions.length, 0, "refused before the browser opens");
    });
    test("a scenario that fails to load answers load-failed; explore is refused inside a batch; it needs the test group", async () => {
        const w = workspace();
        const tb = createToolbox({ roots: [w.root], caps: ["test"], createSession: async () => fakeSession({ loadResult: { ok: false, code: "load-error", message: "boom" } }) });
        assert.deepEqual([parse(await tb.call("explore", { src: "ok.zip" })).status], ["load-failed"]);
        assert.equal(parse(await tb.call("batch", { calls: [{ tool: "explore", args: { src: "ok.zip" } }] })).code, "bad-input");
        assert.equal(parse(await createToolbox({ roots: [w.root] }).call("explore", { src: "ok.zip" })).code, "not-found");
    });
    test("explore never overwrites a file it did not write", async () => {
        const t = setup({ tree: [node("Cube")] });
        const first = parse(await t.explore({ frames: 5, out: "o" })).findings[0].replay;
        assert.ok(existsSync(first));
        writeFileSync(join(t.root, "o", "explore-check.json"), "mine");
        assert.equal(parse(await t.explore({ frames: 5, out: "o" })).code, "bad-input");
    });
});

describe("DW-2.4 report_gap", () => {
    const setup = () => {
        const w = workspace();
        return { ...w, call: args => createToolbox({ roots: [w.root], createSession: async () => fakeSession() }).call("report_gap", args) };
    };
    const gap = { title: "Slider | no step", found: "ScenarioCreator", evidence: "Slider.ts:10\nhas no step field" };
    test("DW-2.4 writes a draft with the row and the detail sections, never ENGINE-GAPS", async () => {
        const t = setup();
        const { file } = parse(await t.call({ ...gap, workaround: "round in a script", file: "gaps/slider.md" }));
        assert.equal(file, join(t.root, "gaps", "slider.md"));
        const text = readFileSync(file, "utf8");
        assert.match(text, /\| # \| Gap \| Found in \| Found against \| Detail \|/);
        assert.match(text, /\| G\? \| Slider \\\| no step \| ScenarioCreator \| \(unknown: no open session\) \|/);
        assert.match(text, /## Detail entry[\s\S]*Slider.ts:10\nhas no step field[\s\S]*round in a script/);
    });
    test("DW-2.4 refuses an existing foreign file, paths outside the roots, other extensions and missing fields", async () => {
        const t = setup();
        writeFileSync(join(t.root, "mine.md"), "mine");
        assert.equal(parse(await t.call({ ...gap, file: "mine.md" })).code, "bad-input");
        assert.equal(readFileSync(join(t.root, "mine.md"), "utf8"), "mine");
        for (const file of ["../out.md", join(t.outside, "x.md"), "x.txt"]) assert.equal(parse(await t.call({ ...gap, file })).code, "bad-input", file);
        assert.equal(parse(await t.call({ title: "t", file: "a.md" })).code, "bad-input");
    });
    test("DW-2.4 a file this tool wrote is replaced; the open session's build lands in the row", () => {
        const text = gapDraft({ title: "t", found: "f", evidence: "e", build: "1.2.3 (built 9)" });
        assert.match(text, /\| 1\.2\.3 \(built 9\) \|/);
        assert.match(text, /\(nothing yet\)/);
    });
    test("DW-2.4 rewriting its own draft works", async () => {
        const t = setup();
        const tb = createToolbox({ roots: [t.root], createSession: async () => fakeSession() });
        assert.equal((await tb.call("report_gap", { ...gap, file: "a.md" })).isError, undefined);
        assert.equal((await tb.call("report_gap", { ...gap, title: "other", file: "a.md" })).isError, undefined);
        assert.match(readFileSync(join(t.root, "a.md"), "utf8"), /other/);
    });
});
