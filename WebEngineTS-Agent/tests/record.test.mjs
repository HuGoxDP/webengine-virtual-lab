// Phase 4 (record, replay, replay_to_test) without a browser: a scripted session whose world moves with the frame and the input it got.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { advance, firstDifference, parseRecording, rowOf, serializeRecording, testSource } from "../src/recording.mjs";
import { fakeSession, fakeToolbox, node, parse } from "./fakes.mjs";

const INPUT = { parse: v => ({ success: true, data: v }), safeParse: v => ({ success: true, data: v }) };
const CUBE = node("Cube", [], { components: ["Transform", "MeshRenderer"] });
const WALL = node("Wall", [], { components: ["Transform", "MeshRenderer"] });
const BUTTON = node("Button", [], { components: ["Transform", "Button"] });

/** A session whose "Cube" sits at x = 0.25 * frame + 100 * key presses, "Wall" never moves, and "Button" accepts clicks. */
function scripted(extra = {}) {
    const world = { frame: 0, presses: 0, loads: [] };
    const base = fakeSession({ tree: [node("Camera"), CUBE, WALL, BUTTON] });
    const session = fakeSession({
        tree: base.tree,
        world,
        async load(src, opts) {
            session.calls.push(["load", src, opts]);
            Object.assign(world, { frame: 0, presses: 0 });
            world.loads.push(opts);
            return { ...session.loadResult, fixedDt: 0.02 };
        },
        async bridge(method, ...args) {
            session.calls.push([method, ...args]);
            switch (method) {
                case "step": world.frame += args[0]; return { ok: true, value: { frame: world.frame, ran: args[0] } };
                case "input": world.presses += args[0].filter(e => e.type === "keydown").length; return { ok: true, value: { queued: args[0].length } };
                case "click": world.frame += 2; world.presses += 1; return { ok: true, value: { clicked: true, at: { x: 1, y: 2 } } };
                case "get": {
                    if (args[0] === "Ghost") return { ok: false, code: "not-found", message: "no object at Ghost" };
                    const x = args[0] === "Cube" ? 0.25 * world.frame + 100 * world.presses : 5;
                    return { ok: true, value: { name: args[0], world: { position: [x, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } } };
                }
                case "build": return { ok: true, value: { version: world.build ?? "1.0", builtAt: 99 } };
                default: return base.bridge(method, ...args);
            }
        },
        ...extra,
    });
    return session;
}

/** A toolbox whose sessions come from `scripted()`; `root` is its allowed folder. */
async function rig() {
    const t = fakeToolbox({ caps: ["control"] });
    const made = [];
    const { createToolbox } = await import("../src/toolbox.mjs");
    const toolbox = createToolbox({ roots: [t.root], timeoutMs: 5000, caps: ["control"], createSession: async opts => { const s = scripted(); s.opts = opts; made.push(s); return s; } });
    mkdirSync(join(t.root, "folder", "tests"), { recursive: true });
    writeFileSync(join(t.root, "folder", "scenario.meta.json"), JSON.stringify({ id: "fake", name: "Fake" }));
    return { root: t.root, toolbox, made, call: (name, args) => toolbox.call(name, args), file: name => join(t.root, name) };
}

const ok = async promise => {
    const result = await promise;
    assert.equal(result.isError, undefined, result.content[0].text);
    return parse(result);
};
const err = async promise => {
    const result = await promise;
    assert.equal(result.isError, true, result.content[0].text);
    return parse(result);
};

/** Records a short session and returns the file path and its parsed text. */
async function recordSession(r, { name = "run.json", steps = [40, 40], key = true, every } = {}) {
    await ok(r.call("record", { action: "start", src: "ok.zip", file: name, ...(every ? { checkpointEvery: every } : {}) }));
    if (key) await ok(r.call("input", { events: [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }] }));
    for (const n of steps) await ok(r.call("step", { n }));
    const stopped = await ok(r.call("record", { action: "stop" }));
    return { stopped, path: stopped.file, doc: JSON.parse(readFileSync(stopped.file, "utf8")) };
}

describe("DW-4.1 record start and stop", () => {
    test("DW-4.1 start reopens seeded and paused: Random is seeded before load, no wall-clock frame, state answered", async () => {
        const r = await rig();
        const started = await ok(r.call("record", { action: "start", src: "ok.zip", seed: 7, checkpointEvery: 25 }));
        assert.deepEqual(r.made[0].world.loads, [{ withTests: false, seed: 7, paused: true }]);
        assert.deepEqual([started.recording, started.scenario, started.seed, started.dt, started.checkpointEvery, started.frame, started.tracking, started.file], [true, "Fake", 7, 0.02, 25, 0, "moved", "recording.json"]);
        assert.equal(started.objects, 2, "Cube and Wall are renderer objects");
        assert.equal((await ok(r.call("step", { n: 3 }))).ran, 3, "the loop is held paused");
    });

    test("DW-4.1 stop writes seed, dt, events with frame indexes and periodic checkpoints", async () => {
        const r = await rig();
        const { stopped, doc } = await recordSession(r, { steps: [40, 40], every: 30 });
        assert.equal(doc.version, 1);
        assert.deepEqual([doc.scenario, doc.seed, doc.dt, doc.checkpointEvery], ["Fake", 1, 0.02, 30]);
        assert.deepEqual(doc.build, { version: "1.0", builtAt: 99 });
        assert.deepEqual(doc.events.map(e => [e.f, e.call]), [[0, "input"], [0, "step"], [40, "step"]]);
        assert.deepEqual(doc.events.map(e => e.args.n ?? null), [null, 40, 40]);
        assert.deepEqual([...new Set(doc.checkpoints.map(c => c.f))], [30, 60, 80]);
        assert.deepEqual([...new Set(doc.checkpoints.map(c => c.path))], ["Cube"], "only the object that moved is tracked; Wall stays out");
        assert.deepEqual(doc.checkpoints[0], { f: 30, path: "Cube", position: [107.5, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
        assert.deepEqual([stopped.frames, stopped.events, stopped.checkpoints], [80, 3, 3]);
    });

    test("a step is split at checkpoints, so one long step still gets them; a click is logged by path with its two frames", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "c.json", checkpointEvery: 10, paths: ["Cube", "Ghost"] }));
        await ok(r.call("step", { n: 25 }));
        const first = r.made[0].calls.filter(c => c[0] === "step" && c[1] > 0).map(c => c[1]);
        assert.deepEqual(first, [10, 10, 5]);
        await ok(r.call("click", { id: "Button" }));
        const stopped = await ok(r.call("record", { action: "stop" }));
        const doc = JSON.parse(readFileSync(stopped.file, "utf8"));
        assert.deepEqual(doc.events.map(e => [e.f, e.call, e.args.id ?? e.args.n]), [[0, "step", 25], [25, "click", "Button"]]);
        assert.deepEqual([...new Set(doc.checkpoints.map(c => c.f))], [10, 20, 27]);
        const ghost = doc.checkpoints.find(c => c.path === "Ghost");
        assert.deepEqual([ghost.position, ghost.rotation, ghost.scale], [null, null, null], "a path with no object is stored empty");
    });

    test("DW-4.1 a click given as a ref is stored as its hierarchy path", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "ref.json" }));
        const ref = r.made[0].tree.find(n => n.name === "Button").ref;
        await ok(r.call("scene_tree", {})); // makes the refs known to the session
        await ok(r.call("click", { id: ref }));
        const doc = JSON.parse(readFileSync((await ok(r.call("record", { action: "stop" }))).file, "utf8"));
        assert.equal(doc.events[0].args.id, "Button");
    });

    test("a refused click is not logged", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "refused.json" }));
        const original = r.made[0].bridge;
        r.made[0].bridge = async (m, ...a) => (m === "click" ? { ok: true, value: { clicked: false, reason: "covered", at: { x: 0, y: 0 } } } : original(m, ...a));
        assert.equal((await ok(r.call("click", { id: "Button" }))).clicked, false);
        const doc = JSON.parse(readFileSync((await ok(r.call("record", { action: "stop" }))).file, "utf8"));
        assert.deepEqual(doc.events, []);
    });

    test("stop without start is bad-input; a second stop too; the file is not written twice", async () => {
        const r = await rig();
        const none = await err(r.call("record", { action: "stop" }));
        assert.equal(none.code, "bad-input");
        assert.match(none.message, /no recording is in progress/);
        await recordSession(r, { name: "once.json" });
        assert.equal((await err(r.call("record", { action: "stop" }))).code, "bad-input");
    });

    test("start without src and without a session is no-session; with an open session it reuses that source", async () => {
        const r = await rig();
        assert.equal((await err(r.call("record", { action: "start" }))).code, "no-session");
        await ok(r.call("scenario_open", { src: "ok.zip" }));
        await ok(r.call("record", { action: "start" }));
        assert.equal(r.made.length, 1, "the same session is reused");
        assert.deepEqual(r.made[0].world.loads.at(-1), { withTests: false, seed: 1, paused: true });
    });

    test("bad arguments are refused before any browser work: file outside the roots, a ref in paths, stop with start-only arguments", async () => {
        const r = await rig();
        assert.equal((await err(r.call("record", { action: "start", src: "ok.zip", file: "../x.json" }))).code, "bad-input");
        assert.equal((await err(r.call("record", { action: "start", src: "ok.zip", file: "x.txt" }))).code, "bad-input");
        const ref = await err(r.call("record", { action: "start", src: "ok.zip", paths: ["n12"] }));
        assert.match(ref.message, /hierarchy paths, not refs/);
        assert.equal((await err(r.call("record", { action: "stop", seed: 3 }))).code, "bad-input");
        assert.equal((await err(r.call("record", { action: "pause" }))).code, "bad-input");
        assert.equal((await err(r.call("record", { action: "start", checkpointEvery: 0 }))).code, "bad-input");
        assert.equal(r.made.length, 0);
    });

    test("a scenario that fails to load answers like scenario_open and records nothing", async () => {
        const r = await rig();
        await ok(r.call("scenario_open", { src: "ok.zip" }));
        r.made[0].loadResult = { ok: false, code: "load-error", message: "boom" };
        const answer = await ok(r.call("record", { action: "start", src: "ok.zip" }));
        assert.deepEqual([answer.status, answer.message], ["load-failed", "boom"]);
        assert.equal((await err(r.call("record", { action: "stop" }))).code, "bad-input");
    });

    test("while recording, resume, wait_frames pause false, seed and mutate are not-supported; a reopen ends the recording", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip" }));
        for (const [name, args] of [["resume", {}], ["seed", { value: 3 }], ["wait_frames", { n: 1, pause: false }]]) {
            const e = await err(r.call(name, args));
            assert.equal(e.code, "not-supported", name);
            assert.match(e.message, /while recording/);
        }
        await ok(r.call("scenario_open", { src: "ok.zip" }));
        assert.equal((await err(r.call("record", { action: "stop" }))).code, "bad-input");
        await ok(r.call("record", { action: "start", src: "ok.zip" }));
        await ok(r.call("session_close", {}));
        assert.equal((await err(r.call("record", { action: "stop" }))).code, "bad-input");
    });

    test("an existing file that these tools did not write is not replaced", async () => {
        const r = await rig();
        writeFileSync(r.file("mine.json"), "{}");
        const refused = await r.call("record", { action: "start", src: "ok.zip", file: "mine.json" });
        assert.equal(refused.isError, true);
        assert.match(parse(refused).message, /already exists/);
    });

    test("record, replay and replay_to_test are not read-only; record and replay are destructive; batch refuses record and replay", async () => {
        const r = await rig();
        const by = Object.fromEntries(r.toolbox.tools.map(t => [t.name, t.annotations]));
        for (const name of ["record", "replay", "replay_to_test"]) assert.equal(by[name].readOnlyHint, false, name);
        assert.deepEqual([by.record.destructiveHint, by.replay.destructiveHint, by.replay_to_test.destructiveHint], [true, true, false]);
        const refused = await err(r.call("batch", { calls: [{ tool: "record", args: { action: "stop" } }] }));
        assert.equal(refused.code, "bad-input");
        assert.match(refused.message, /record, replay/);
    });
});

describe("DW-4.2 replay", () => {
    test("DW-4.2 a recording replays to pass, twice in a row", async () => {
        const r = await rig();
        const { path } = await recordSession(r);
        const file = path.slice(r.root.length + 1);
        const a = await ok(r.call("replay", { src: "ok.zip", file }));
        const b = await ok(r.call("replay", { src: "ok.zip", file }));
        assert.deepEqual(a, b);
        assert.deepEqual([a.status, a.frames, a.checkpoints], ["pass", 80, 3]);
        assert.deepEqual(r.made[0].world.loads.at(-1), { withTests: false, seed: 1, paused: true });
    });

    test("DW-4.2 dropping an early event diverges at a checkpoint before the last, naming frame, path and field", async () => {
        const r = await rig();
        const { path, doc } = await recordSession(r);
        const edited = { ...doc, events: doc.events.filter(e => e.call !== "input") };
        writeFileSync(path, serializeRecording(edited));
        const answer = await ok(r.call("replay", { src: "ok.zip", file: "run.json" }));
        assert.equal(answer.status, "diverged");
        assert.deepEqual(answer.firstDivergence, { f: 30, path: "Cube", field: "position.x", expected: 107.5, actual: 7.5 });
        assert.ok(answer.firstDivergence.f < doc.checkpoints.at(-1).f);
        assert.equal(answer.frames, 30, "the replay stops at the first difference");
    });

    test("an event moved to another frame, and a changed step length, are found too", async () => {
        const r = await rig();
        const { path, doc } = await recordSession(r);
        const late = { ...doc, events: doc.events.map(e => (e.call === "input" ? { ...e, f: 45 } : e)) };
        writeFileSync(path, serializeRecording(late));
        const a = await ok(r.call("replay", { src: "ok.zip", file: "run.json" }));
        assert.deepEqual([a.status, a.firstDivergence.f], ["diverged", 30]);
    });

    test("a click that the replay cannot make is a divergence, not an error", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "k.json" }));
        await ok(r.call("click", { id: "Button" }));
        await ok(r.call("step", { n: 40 }));
        await ok(r.call("record", { action: "stop" }));
        const doc = JSON.parse(readFileSync(r.file("k.json"), "utf8"));
        doc.events[0].args.id = "Missing";
        writeFileSync(r.file("k.json"), serializeRecording(doc));
        const bridgeOf = r.made.at(-1);
        const real = bridgeOf.bridge;
        bridgeOf.bridge = async (m, ...a) => (m === "click" && a[0] === "Missing" ? { ok: false, code: "not-found", message: "no object" } : real(m, ...a));
        const answer = await ok(r.call("replay", { src: "ok.zip", file: "k.json" }));
        assert.deepEqual(answer.firstDivergence, { f: 0, path: "Missing", field: "click", expected: "clicked", actual: "not-found" });
    });

    test("a recording of another scenario is bad-input naming both; a changed engine build only warns", async () => {
        const r = await rig();
        const { path, doc } = await recordSession(r);
        writeFileSync(path, serializeRecording({ ...doc, scenario: "Other" }));
        const e = await err(r.call("replay", { src: "ok.zip", file: "run.json" }));
        assert.equal(e.code, "bad-input");
        assert.match(e.message, /"Other".*"Fake"/);

        writeFileSync(path, serializeRecording({ ...doc, build: { version: "0.9", builtAt: 1 } }));
        const warned = await ok(r.call("replay", { src: "ok.zip", file: "run.json" }));
        assert.equal(warned.status, "pass");
        assert.match(warned.warnings[0], /engine build differs/);
    });

    test("a different fixed timestep warns, and the recorded dt is the one replayed", async () => {
        const r = await rig();
        const { path, doc } = await recordSession(r);
        writeFileSync(path, serializeRecording({ ...doc, dt: 0.05 }));
        const before = r.made[0].calls.length;
        const answer = await ok(r.call("replay", { src: "ok.zip", file: "run.json" }));
        assert.match(answer.warnings.join(), /fixed timestep is 0.02/);
        const steps = r.made[0].calls.slice(before).filter(c => c[0] === "step" && c[1] > 0);
        assert.ok(steps.length > 0 && steps.every(c => c[2] === 0.05), JSON.stringify(steps));
    });

    test("schema version mismatch, junk, a missing file and a path outside the roots are refused before a session starts", async () => {
        const r = await rig();
        const { path, doc } = await recordSession(r);
        const sessions = r.made.length;
        writeFileSync(r.file("v2.json"), JSON.stringify({ ...doc, version: 2 }));
        const v = await err(r.call("replay", { src: "ok.zip", file: "v2.json" }));
        assert.equal(v.code, "bad-input");
        assert.match(v.message, /schema version mismatch.*version 2.*reads version 1/);
        writeFileSync(r.file("junk.json"), "not json");
        assert.match((await err(r.call("replay", { src: "ok.zip", file: "junk.json" }))).message, /not valid JSON/);
        writeFileSync(r.file("shape.json"), JSON.stringify({ ...doc, events: [{ f: 0, call: "fly", args: {} }] }));
        assert.match((await err(r.call("replay", { src: "ok.zip", file: "shape.json" }))).message, /not a valid recording: events\.0/);
        writeFileSync(r.file("badkey.json"), JSON.stringify({ ...doc, events: [{ f: 0, call: "input", args: { events: [{ type: "keydown", key: "Space" }] } }, { f: 0, call: "click", args: { id: "" } }] }));
        assert.equal((await err(r.call("replay", { src: "ok.zip", file: "badkey.json" }))).code, "bad-input");
        assert.equal((await err(r.call("replay", { src: "ok.zip", file: "nope.json" }))).code, "not-found");
        assert.equal((await err(r.call("replay", { src: "ok.zip", file: "../outside.json" }))).code, "bad-input");
        assert.ok(existsSync(path));
        assert.equal(r.made.length, sessions);
    });

    test("a recording larger than the limit is refused", async () => {
        const r = await rig();
        writeFileSync(r.file("big.json"), " ".repeat(16 * 1024 * 1024 + 1));
        assert.match((await err(r.call("replay", { src: "ok.zip", file: "big.json" }))).message, /larger than/);
    });

    test("a step that threw during the recording is logged as the frames that ran, with the error in the answer", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "t.json", checkpointEvery: 10 }));
        const session = r.made[0];
        const real = session.bridge;
        session.bridge = async (m, ...a) => {
            if (m !== "step" || a[0] === 0) return real(m, ...a);
            session.world.frame = 5;
            return { ok: true, value: { frame: 5, ran: 5, error: { frame: 5, message: "boom" } } };
        };
        const stepped = await ok(r.call("step", { n: 20 }));
        assert.deepEqual([stepped.ran, stepped.error.message, stepped.frame], [5, "boom", 5]);
        const doc = JSON.parse(readFileSync((await ok(r.call("record", { action: "stop" }))).file, "utf8"));
        assert.deepEqual(doc.events, [{ f: 0, call: "step", args: { n: 5 } }]);
    });
});

describe("DW-4.3 replay_to_test", () => {
    const keys = [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }];
    const base = { version: 1, scenario: "Fake", src: "x", build: null, seed: 5, dt: 0.02, checkpointEvery: 30, events: [], checkpoints: [] };

    test("DW-4.3 writes tests/<name>.ts with press, frames, click and an expectation per checkpoint", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "t.json", checkpointEvery: 30 }));
        await ok(r.call("input", { events: keys }));
        await ok(r.call("step", { n: 40 }));
        await ok(r.call("click", { id: "Button" }));
        await ok(r.call("step", { n: 40 }));
        await ok(r.call("record", { action: "stop" }));
        const done = await ok(r.call("replay_to_test", { src: "folder", file: "t.json", name: "my-run" }));
        assert.equal(done.file, join(r.root, "folder", "tests", "my-run.ts"));
        assert.equal(done.hint, undefined);
        const text = readFileSync(done.file, "utf8");
        assert.match(text, /import \{ Random, ScenarioTest \} from "WebEngineTS";/);
        assert.match(text, /ScenarioTest\.define\("my-run", async t => \{\n    Random\.seed\(1\);/);
        const lines = text.split("\n").map(l => l.trim());
        const at = needle => lines.findIndex(l => l.startsWith(needle));
        assert.ok(at('await t.press("Space");') < at("// frame 30") && at("// frame 30") < at('await t.click("Button");'), text);
        assert.ok(lines.some(l => l.startsWith('check(t, "Cube", [')), text);
        assert.ok(done.frames >= 82);
    });

    test("a custom-dt recording is not-supported, with the reason, and writes nothing", async () => {
        const r = await rig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "dt.json" }));
        await ok(r.call("step", { n: 10, dt: 0.05 }));
        await ok(r.call("record", { action: "stop" }));
        const e = await err(r.call("replay_to_test", { src: "folder", file: "dt.json", name: "slow" }));
        assert.equal(e.code, "not-supported");
        assert.match(e.message, /dt 0\.05.*fixed timestep/);
        assert.equal(existsSync(join(r.root, "folder", "tests", "slow.ts")), false);
    });

    test("name with path separators or odd characters is bad-input; so is a ZIP or URL src", async () => {
        const r = await rig();
        const { path } = await recordSession(r, { name: "n.json" });
        assert.ok(path);
        for (const name of ["a/b", "..\\x", "", "x.ts", "a b", "x".repeat(65), ".hidden"]) {
            const e = await err(r.call("replay_to_test", { src: "folder", file: "n.json", name }));
            assert.equal(e.code, "bad-input", JSON.stringify(name));
            assert.match(e.message, /name must be/);
        }
        const zip = await err(r.call("replay_to_test", { src: "ok.zip", file: "n.json", name: "ok" }));
        assert.equal(zip.code, "bad-input");
        assert.match(zip.message, /needs a scenario folder/);
        assert.equal((await err(r.call("replay_to_test", { src: "https://example.com/a.zip", file: "n.json", name: "ok" }))).code, "bad-input");
    });

    test("another scenario's recording, an existing test file and a src outside the roots are bad-input; rewriting its own file is allowed", async () => {
        const r = await rig();
        await recordSession(r, { name: "n.json" });
        writeFileSync(r.file("other.json"), serializeRecording({ ...base, scenario: "Other" }));
        const other = await err(r.call("replay_to_test", { src: "folder", file: "other.json", name: "x" }));
        assert.match(other.message, /"Other".*"Fake"/);

        writeFileSync(join(r.root, "folder", "tests", "taken.ts"), "// mine\n");
        const taken = await err(r.call("replay_to_test", { src: "folder", file: "n.json", name: "taken" }));
        assert.match(taken.message, /already exists/);
        assert.equal(readFileSync(join(r.root, "folder", "tests", "taken.ts"), "utf8"), "// mine\n");

        await ok(r.call("replay_to_test", { src: "folder", file: "n.json", name: "mine" }));
        await ok(r.call("replay_to_test", { src: "folder", file: "n.json", name: "mine" }));
        assert.equal((await err(r.call("replay_to_test", { src: "../elsewhere", file: "n.json", name: "x" }))).code, "bad-input");
    });

    test("a long recording carries the maxFrames hint", async () => {
        const r = await rig();
        writeFileSync(r.file("long.json"), serializeRecording({ ...base, events: [{ f: 0, call: "step", args: { n: 5000 } }] }));
        const done = await ok(r.call("replay_to_test", { src: "folder", file: "long.json", name: "long" }));
        assert.equal(done.frames, 5000);
        assert.match(done.hint, /maxFrames 5000/);
    });

    test("testSource: a one-frame key press, a held key, frames between, checkpoints in frame order", () => {
        const rec = {
            ...base,
            events: [
                { f: 0, call: "input", args: { events: keys } },
                { f: 0, call: "step", args: { n: 10 } },
                { f: 10, call: "input", args: { events: [{ type: "keydown", key: "KeyW" }] } },
                { f: 10, call: "step", args: { n: 6 } },
                { f: 16, call: "input", args: { events: [{ type: "keyup", key: "KeyW" }] } },
                { f: 16, call: "step", args: { n: 4 } },
            ],
            checkpoints: [rowOf(10, "A", { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }), rowOf(20, "A", null)],
        };
        const { text, frames } = testSource(rec, "demo", "demo.json");
        const body = text.slice(text.indexOf("ScenarioTest.define")).split("\n").filter(l => /^    \S/.test(l)).map(l => l.trim());
        assert.deepEqual(body, [
            "Random.seed(5);",
            'await t.press("Space");',
            "await t.frames(8);",
            "// frame 10",
            'check(t, "A", [1,2,3], [0,0,0,1], [1,1,1]);',
            'await t.press("KeyW", 6);',
            "await t.frames(3);",
        ]);
        assert.equal(frames, 20);
    });

    test("testSource refuses what t.press and t.click cannot say", () => {
        const input = events => ({ ...base, events: [{ f: 0, call: "input", args: { events } }] });
        const refused = rec => assert.throws(() => testSource(rec, "x", "x.json"), e => e.code === "not-supported");
        refused(input([{ type: "pointerdown", x: 1, y: 2 }]));
        refused(input([{ type: "wheel", dy: 1 }]));
        refused(input([{ type: "keydown", key: "Space" }]));
        refused(input([{ type: "keyup", key: "Space" }]));
        refused(input([{ type: "keydown", key: "A" }, { type: "keydown", key: "B" }, { type: "keyup", key: "A" }, { type: "keyup", key: "B" }]));
        refused({ ...base, events: [{ f: 0, call: "input", args: { events: [{ type: "keydown", key: "A" }] } }, { f: 1, call: "click", args: { id: "B" } }, { f: 3, call: "input", args: { events: [{ type: "keyup", key: "A" }] } }] });
        refused({ ...base, events: [{ f: 0, call: "step", args: { n: 2, dt: 0.5 } }] });
        assert.doesNotThrow(() => testSource({ ...base, events: [{ f: 0, call: "step", args: { n: 2, dt: 0.02 } }] }, "x", "x.json"));
    });
});

describe("recording helpers", () => {
    test("advance chunks at the stops, calls onFrame after each chunk, and stops when asked", async () => {
        const seen = [];
        let frame = 0;
        const run = (stopAt) => advance({
            cur: 0, target: 25, dt: 0.1,
            step: async (n, dt) => { seen.push([n, dt]); frame += n; return { frame }; },
            nextStop: cur => (Math.floor(cur / 10) + 1) * 10,
            onFrame: f => (f >= stopAt ? false : undefined),
        });
        assert.deepEqual(await run(99), { cur: 25, stopped: false });
        assert.deepEqual(seen, [[10, 0.1], [10, 0.1], [5, 0.1]]);
        frame = 0;
        seen.length = 0;
        assert.deepEqual(await run(10), { cur: 10, stopped: true });
        assert.equal(seen.length, 1);
    });

    test("advance ends on a frame that threw, and refuses a step that does not advance", async () => {
        const threw = await advance({ cur: 0, target: 9, step: async () => ({ frame: 3, error: { message: "x" } }), nextStop: () => Infinity, onFrame: () => {} });
        assert.deepEqual([threw.cur, threw.error.message, threw.stopped], [3, "x", false]);
        await assert.rejects(advance({ cur: 0, target: 9, step: async () => ({ frame: 0 }), nextStop: () => Infinity, onFrame: () => {} }), /did not advance/);
    });

    test("firstDifference compares exactly, in field order, and sees a missing object", () => {
        const world = { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
        const row = rowOf(30, "A", world);
        assert.equal(firstDifference(row, world), null);
        assert.deepEqual(firstDifference(row, { ...world, position: [1, 2, 3.0000001] }), { f: 30, path: "A", field: "position.z", expected: 3, actual: 3.0000001 });
        assert.equal(firstDifference(row, { ...world, scale: [1, 2, 1], rotation: [0, 0, 0, 0.5] }).field, "rotation.w");
        assert.deepEqual(firstDifference(row, null), { f: 30, path: "A", field: "exists", expected: true, actual: false });
        assert.deepEqual(firstDifference(rowOf(1, "A", null), world), { f: 1, path: "A", field: "exists", expected: false, actual: true });
        assert.equal(firstDifference(rowOf(1, "A", null), null), null);
    });

    test("parseRecording round-trips serializeRecording and names the bad field", () => {
        const doc = { version: 1, scenario: "S", src: "x", build: null, seed: 1, dt: 0.02, checkpointEvery: 30, events: [{ f: 0, call: "step", args: { n: 3 } }], checkpoints: [rowOf(3, "A", { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] })] };
        const text = serializeRecording(doc);
        assert.deepEqual(parseRecording(text, INPUT), doc);
        assert.equal(text.split("\n").length, 16, "one line per event and checkpoint row");
        assert.throws(() => parseRecording(JSON.stringify({ ...doc, seed: 1.5 }), INPUT), /seed/);
        assert.throws(() => parseRecording(JSON.stringify({ ...doc, dt: 0 }), INPUT), /dt/);
        assert.throws(() => parseRecording(JSON.stringify({ ...doc, checkpoints: [{ ...doc.checkpoints[0], position: [1] }] }), INPUT), /checkpoints\.0\.position/);
        assert.throws(() => parseRecording("null", INPUT), /schema version mismatch/);
        assert.equal(serializeRecording({ ...doc, events: [], checkpoints: [] }).includes('"events": []'), true);
    });
});

describe("state that changes without movement (traffic light)", () => {
    const LIGHT = node("Light", [], { components: ["Transform", "MeshRenderer"] });
    const PANEL = node("Panel", [], { components: ["Transform", "Canvas"] });

    /** "Light" never moves; a key press flips its activeSelf. "Panel" has no renderer and flips too. */
    async function toggleRig() {
        const t = fakeToolbox({ caps: ["control"] });
        const { createToolbox } = await import("../src/toolbox.mjs");
        const make = () => {
            const world = { frame: 0, presses: 0 };
            const base = fakeSession({ tree: [node("Camera"), LIGHT, PANEL] });
            return fakeSession({
                tree: base.tree,
                async load(src, opts) { Object.assign(world, { frame: 0, presses: 0 }); return { ...base.loadResult, fixedDt: 0.02 }; },
                async bridge(method, ...args) {
                    switch (method) {
                        case "step": world.frame += args[0]; return { ok: true, value: { frame: world.frame, ran: args[0] } };
                        case "input": world.presses += args[0].filter(e => e.type === "keydown").length; return { ok: true, value: { queued: 1 } };
                        case "get": return { ok: true, value: { name: args[0], active: world.presses % 2 === 0, world: { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } } };
                        default: return base.bridge(method, ...args);
                    }
                },
            });
        };
        mkdirSync(join(t.root, "folder", "tests"), { recursive: true });
        const toolbox = createToolbox({ roots: [t.root], timeoutMs: 5000, caps: ["control"], createSession: async () => make() });
        return { root: t.root, call: (n, a) => toolbox.call(n, a) };
    }
    const press = [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }];
    const session = async (r, { start = {}, at = 5 } = {}) => {
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "t.json", checkpointEvery: 10, ...start }));
        await ok(r.call("step", { n: at }));
        await ok(r.call("input", { events: press }));
        await ok(r.call("step", { n: 20 }));
        return ok(r.call("record", { action: "stop" }));
    };

    test("a renderer object switched on or off is tracked without paths, and a changed toggle diverges on active", async () => {
        const r = await toggleRig();
        const stopped = await session(r);
        assert.equal(stopped.warnings, undefined);
        const doc = JSON.parse(readFileSync(join(r.root, "t.json"), "utf8"));
        assert.deepEqual([...new Set(doc.checkpoints.map(c => c.path))], ["Light"]);
        assert.deepEqual(doc.checkpoints.map(c => [c.f, c.active]), [[10, false], [20, false], [25, false]]);
        assert.deepEqual((await ok(r.call("replay", { src: "ok.zip", file: "t.json" }))).status, "pass");
        doc.events = doc.events.map(e => (e.call === "input" ? { ...e, f: 18 } : e));
        writeFileSync(join(r.root, "t.json"), serializeRecording(doc));
        const bad = await ok(r.call("replay", { src: "ok.zip", file: "t.json" }));
        assert.deepEqual([bad.status, bad.firstDivergence], ["diverged", { f: 10, path: "Light", field: "active", expected: false, actual: true }]);
    });

    test("paths checkpoint the active state of an object with no renderer", async () => {
        const r = await toggleRig();
        await session(r, { start: { paths: ["Panel"] } });
        const doc = JSON.parse(readFileSync(join(r.root, "t.json"), "utf8"));
        assert.deepEqual(doc.checkpoints.map(c => c.active), [false, false, false]);
        doc.events = doc.events.filter(e => e.call !== "input");
        writeFileSync(join(r.root, "t.json"), serializeRecording(doc));
        assert.equal((await ok(r.call("replay", { src: "ok.zip", file: "t.json" }))).firstDivergence.field, "active");
    });

    test("stop with 0 checkpoints warns, naming the cause and paths", async () => {
        const r = await toggleRig();
        await ok(r.call("record", { action: "start", src: "ok.zip", file: "z.json" }));
        await ok(r.call("step", { n: 5 }));
        const stopped = await ok(r.call("record", { action: "stop" }));
        assert.equal(stopped.checkpoints, 0);
        assert.match(stopped.warnings[0], /no checkpoints.*always pass.*paths/s);
    });

    test("a version 1 file without active still replays; firstDifference ignores active when the row has none", () => {
        const row = rowOf(5, "A", { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
        assert.equal("active" in row, false);
        assert.equal(firstDifference(row, { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, false), null);
        assert.equal(firstDifference({ ...row, active: true }, { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, false).field, "active");
    });
});
