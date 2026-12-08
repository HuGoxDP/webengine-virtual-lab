// Phase 4: tool groups (caps), time/input/click/visible tools, camera and object screenshots. No browser: a scripted fake session.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PassThrough } from "node:stream";

import { main as mcpMain } from "../src/mcp-main.mjs";
import { commonOptions } from "../src/options.mjs";
import { ERROR_CODES, createToolbox } from "../src/toolbox.mjs";
import { main as wetools } from "../src/wetools.mjs";
import { PNG, fakeToolbox, parse } from "./fakes.mjs";
import { captureIo } from "./helpers.mjs";

const CORE = ["scenario_build", "scenario_open", "scenario_run", "scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "api_lookup", "get_guide", "report_gap", "batch", "session_close"];
const CONTROL = ["step", "pause", "resume", "seed", "input", "click", "record", "replay", "replay_to_test", "capture_frames"];
const names = toolbox => toolbox.tools.map(t => t.name);

/** A toolbox with the control group on and a scenario open on the fake session. */
async function opened(sessionOver = {}, extra = {}) {
    const t = fakeToolbox({ caps: ["control"], ...extra }, sessionOver);
    assert.equal(parse(await t.toolbox.call("scenario_open", { src: "ok.zip" })).status, "open");
    return { ...t, session: t.sessions[0], bridgeCalls: () => t.sessions[0].calls.filter(c => !["load", "features"].includes(c[0])) };
}

describe("DW-4.1 tool groups", () => {
    test("DW-4.1 the default toolbox lists the core tools plus visible, no control tools", () => {
        const { toolbox } = fakeToolbox();
        assert.deepEqual(names(toolbox), CORE);
        assert.ok(names(toolbox).includes("visible"));
        for (const n of CONTROL) assert.ok(!names(toolbox).includes(n), n);
    });

    test("DW-4.1 caps control adds step, pause, resume, input, click, record, replay and replay_to_test", () => {
        const { toolbox } = fakeToolbox({ caps: ["control"] });
        assert.deepEqual(names(toolbox).filter(n => !CORE.includes(n)).sort(), [...CONTROL].sort());
        assert.deepEqual(names(toolbox).filter(n => CORE.includes(n)), CORE);
        for (const t of toolbox.tools.filter(t => CONTROL.includes(t.name))) {
            assert.equal(t.needsSession, !["record", "replay", "replay_to_test"].includes(t.name), t.name);
            assert.equal(t.inputSchema.additionalProperties, false, t.name);
        }
    });

    test("DW-4.1 core cannot be switched off", () => {
        for (const caps of [["core"], []]) assert.deepEqual(names(fakeToolbox({ caps }).toolbox), CORE, caps.join());
        assert.deepEqual(names(createToolbox({ roots: [process.cwd()] })), CORE);
    });

    test("DW-4.1 an unknown cap throws, naming it and listing the valid ones", () => {
        assert.throws(() => createToolbox({ roots: [process.cwd()], caps: ["control", "turbo"] }), /unknown caps "turbo"; valid: core, control, test, profile, mutate/);
    });

    test("DW-4.1 a tool of a disabled group is not-found and names the flag, before any session work", async () => {
        const { toolbox, sessions } = fakeToolbox();
        for (const name of CONTROL) {
            const r = await toolbox.call(name, {});
            assert.equal(r.isError, true, name);
            assert.equal(parse(r).code, "not-found", name);
            assert.match(parse(r).message, /--caps control/, name);
            assert.match(parse(r).message, /WETOOLS_CAPS/, name);
        }
        assert.equal(sessions.length, 0);
    });

    test("an unknown tool is still bad-input and lists only the enabled tools", async () => {
        const r = parse(await fakeToolbox().toolbox.call("eval", {}));
        assert.equal(r.code, "bad-input");
        assert.ok(!r.message.includes("step"));
        assert.ok(r.message.includes("visible"));
    });

    test("DW-4.1 --caps and WETOOLS_CAPS reach the options; the flag wins; blanks are ignored", () => {
        assert.deepEqual(commonOptions({ caps: "control, test," }, {}).caps, ["control", "test"]);
        assert.deepEqual(commonOptions({}, { WETOOLS_CAPS: "control" }).caps, ["control"]);
        assert.deepEqual(commonOptions({ caps: "test" }, { WETOOLS_CAPS: "control" }).caps, ["test"]);
        assert.deepEqual(commonOptions({}, {}).caps, []);
    });

    test("DW-4.1 webengine-mcp and wetools fail startup on an unknown cap (exit 2, valid caps listed)", async () => {
        const mcp = captureIo();
        assert.equal(await mcpMain(["--caps", "bogus"], { stderr: mcp.stderr, env: mcp.env }), 2);
        assert.match(mcp.err.join(""), /unknown caps "bogus"; valid: core, control/);
        const cli = captureIo();
        assert.equal(await wetools(["--caps", "bogus", "--list"], { ...cli, stdin: new PassThrough().end() }), 2);
        assert.match(cli.err.join(""), /unknown caps "bogus"; valid: core, control/);
        const env = captureIo({ WETOOLS_CAPS: "nope" });
        assert.equal(await wetools(["--list"], { ...env, stdin: new PassThrough().end() }), 2);
    });

    test("DW-4.1 wetools --list honours --caps and WETOOLS_CAPS", async () => {
        const list = async (argv, env = {}) => {
            const io = captureIo(env);
            assert.equal(await wetools(argv, { ...io, stdin: new PassThrough().end() }), 0, io.err.join(""));
            return JSON.parse(io.out.join("")).map(t => t.name);
        };
        assert.deepEqual(await list(["--list"]), CORE);
        assert.deepEqual((await list(["--list", "--caps", "control"])).filter(n => !CORE.includes(n)).sort(), [...CONTROL].sort());
        assert.ok((await list(["--list"], { WETOOLS_CAPS: "control" })).includes("click"));
    });
});

describe("time and input tools", () => {
    test("pause, step, resume reach the bridge and answer its data", async () => {
        const { toolbox, bridgeCalls } = await opened();
        assert.deepEqual(parse(await toolbox.call("pause", {})), { paused: true, frame: 7 });
        assert.deepEqual(parse(await toolbox.call("step", { n: 3 })), { frame: 10, ran: 3 });
        assert.deepEqual(parse(await toolbox.call("step", { frames: "2", dt: 0.5 })), { frame: 9, ran: 2 });
        assert.deepEqual(parse(await toolbox.call("resume", {})), { paused: false, frame: 7 });
        assert.deepEqual(bridgeCalls(), [["pause"], ["step", 3], ["step", 2, 0.5], ["resume"]]);
    });

    test("step needs exactly one of n and frames, within 0..10000, and dt >= 0", async () => {
        const { toolbox, bridgeCalls } = await opened();
        for (const args of [{}, { n: 1, frames: 1 }, { n: -1 }, { n: 10001 }, { n: 1.5 }, { n: 1, dt: -1 }, { n: 1, dt: "fast" }, { n: 1, x: 1 }]) {
            assert.equal(parse(await toolbox.call("step", args)).code, "bad-input", JSON.stringify(args));
        }
        assert.deepEqual(parse(await toolbox.call("step", { n: 0 })), { frame: 7, ran: 0 });
        assert.equal(bridgeCalls().length, 1);
        assert.equal(toolbox.tools.find(t => t.name === "step").inputSchema.oneOf.length, 2);
    });

    test("a frame that threw is data in the step answer, not a tool error", async () => {
        const error = { frame: 4, message: "boom" };
        const { toolbox } = await opened({ answers: { step: { ok: true, value: { frame: 4, ran: 2, error } } } });
        const r = await toolbox.call("step", { n: 5 });
        assert.equal(r.isError, undefined);
        assert.deepEqual(parse(r).error, error);
    });

    test("bridge codes map onto the seven tool codes", async () => {
        const answer = (code, message = "m") => ({ ok: false, code, message });
        const cases = [["bad-args", "bad-input"], ["capped", "bad-input"], ["not-supported", "not-supported"], ["not-found", "not-found"], ["no-app", "no-session"], ["no-frame", "no-session"], ["locked", "launch-failed"]];
        for (const [bridge, tool] of cases) {
            const { toolbox } = await opened({ answers: { step: answer(bridge) } });
            const r = parse(await toolbox.call("step", { n: 1 }));
            assert.equal(r.code, tool, bridge);
            assert.ok(ERROR_CODES.includes(r.code));
        }
    });

    test("step on a loop that is not paused is not-supported, with the engine's advice", async () => {
        const { toolbox } = await opened({ answers: { step: { ok: false, code: "not-supported", message: "step needs the loop paused: call pause first." } } });
        const r = await toolbox.call("step", { n: 1 });
        assert.equal(r.isError, true);
        assert.deepEqual([parse(r).code, parse(r).message], ["not-supported", "step needs the loop paused: call pause first."]);
    });

    test("an engine without the time, input or click feature answers not-supported", async () => {
        const { toolbox, bridgeCalls } = await opened({ answers: { features: { ok: true, value: ["query"] } } });
        for (const [name, args] of [["pause", {}], ["resume", {}], ["step", { n: 1 }], ["input", { events: [{ type: "keydown", key: "Space" }] }], ["click", { id: "A" }], ["visible", {}], ["screenshot", { object: "A" }], ["wait_frames", { n: 1, pause: true }], ["wait_frames", { n: 1, timeScale: 2 }]]) {
            const r = parse(await toolbox.call(name, args));
            assert.equal(r.code, "not-supported", name);
            assert.match(r.message, /release:local/, name);
        }
        assert.deepEqual(bridgeCalls(), []);
    });

    test("control tools without a session are no-session", async () => {
        const { toolbox } = fakeToolbox({ caps: ["control"] });
        for (const [name, args] of [["pause", {}], ["resume", {}], ["step", { n: 1 }], ["input", { events: [{ type: "wheel", dy: 1 }] }], ["click", { id: "A" }]]) {
            assert.equal(parse(await toolbox.call(name, args)).code, "no-session", name);
        }
    });

    test("input validates every event shape before the browser and passes valid ones through", async () => {
        const { toolbox, bridgeCalls } = await opened();
        const events = [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }, { type: "pointermove", x: 10, y: 20 }, { type: "pointerdown", x: 1, y: 2, button: 2 }, { type: "pointerup", x: 1, y: 2 }, { type: "wheel", dy: -2 }];
        assert.deepEqual(parse(await toolbox.call("input", { events })), { queued: 6 });
        assert.deepEqual(bridgeCalls(), [["input", events]]);
        const bad = [{}, { events: [] }, { events: Array(1001).fill(events[0]) }, { events: [{ type: "keydown" }] }, { events: [{ type: "keydown", key: "" }] }, { events: [{ type: "pointerdown", x: "a", y: 1 }] },
            { events: [{ type: "pointerdown", x: 1, y: 1, button: 3 }] }, { events: [{ type: "tap", x: 1, y: 1 }] }, { events: [{ type: "wheel" }] }, { events: [{ type: "keydown", key: "A", x: 1 }] }, { events: "keydown" }];
        for (const args of bad) assert.equal(parse(await toolbox.call("input", args)).code, "bad-input", JSON.stringify(args));
        assert.equal(bridgeCalls().length, 1, "no bad batch reached the bridge");
    });

    test("an engine-side bad event or an over-cap batch maps to bad-input", async () => {
        for (const code of ["bad-args", "capped"]) {
            const { toolbox } = await opened({ answers: { input: { ok: false, code, message: "nope" } } });
            assert.equal(parse(await toolbox.call("input", { events: [{ type: "keydown", key: "Nope" }] })).code, "bad-input");
        }
    });

    test("click passes the path through and returns a refusal as data", async () => {
        const refusal = { clicked: false, reason: "covered", at: { x: 5, y: 6 } };
        const { toolbox, bridgeCalls } = await opened({ answers: {} });
        assert.deepEqual(parse(await toolbox.call("click", { id: "HUD/Panel/Grow Button" })), { clicked: true, at: { x: 1, y: 2 } });
        const second = await opened({ answers: { click: { ok: true, value: refusal } } });
        const r = await second.toolbox.call("click", { id: "A" });
        assert.equal(r.isError, undefined);
        assert.deepEqual(parse(r), refusal);
        assert.deepEqual(bridgeCalls().at(-1), ["click", "HUD/Panel/Grow Button"]);
        for (const args of [{}, { id: "" }, { id: 4 }, { id: "A", extra: 1 }]) assert.equal(parse(await toolbox.call("click", args)).code, "bad-input");
    });

    test("click on an unpaused loop is the engine's not-supported; a ref from no query is not-found", async () => {
        const t = await opened({ answers: { click: { ok: false, code: "not-supported", message: "click needs the loop paused: call pause first." } } });
        assert.equal(parse(await t.toolbox.call("click", { id: "A" })).code, "not-supported");
        const stale = parse(await t.toolbox.call("click", { id: "n999" }));
        assert.equal(stale.code, "not-found");
        assert.match(stale.message, /query or scene_tree/);
    });

    test("click accepts a ref that an earlier query returned", async () => {
        const { toolbox, bridgeCalls } = await opened();
        const hit = parse(await toolbox.call("query", { name: "Cube" })).hits[0];
        assert.equal(parse(await toolbox.call("click", { id: hit.ref })).clicked, true);
        assert.deepEqual(bridgeCalls().at(-1), ["click", hit.ref]);
    });
});

describe("wait_frames with pause and timeScale", () => {
    test("plain wait_frames is unchanged", async () => {
        const { toolbox, session } = await opened();
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: 4 })), { waited: 4 });
        assert.deepEqual(session.calls.filter(c => c[0] === "frames"), [["frames", 4]]);
    });

    test("timeScale is set before the wait; pause: true pauses after it", async () => {
        const { toolbox, session } = await opened();
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: 2, timeScale: 0.5, pause: true })), { waited: 2, timeScale: 0.5, paused: true });
        assert.deepEqual(session.calls.filter(c => ["timeScale", "frames", "pause"].includes(c[0])), [["timeScale", 0.5], ["frames", 2], ["pause"]]);
    });

    test("a paused loop cannot be waited on: refused with not-supported, no frames call; pause: false resumes first", async () => {
        const { toolbox, session } = await opened();
        await toolbox.call("pause", {});
        const refused = await toolbox.call("wait_frames", { n: 2 });
        assert.equal(parse(refused).code, "not-supported");
        assert.match(parse(refused).message, /resume/);
        assert.equal(parse(await toolbox.call("wait_frames", { n: 2, timeScale: 1 })).code, "not-supported");
        assert.equal(session.calls.filter(c => c[0] === "frames").length, 0);
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: 2, pause: false })), { waited: 2 });
        assert.deepEqual(session.calls.filter(c => ["resume", "frames"].includes(c[0])), [["resume"], ["frames", 2]]);
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: 1 })), { waited: 1 });
    });

    test("a pause from wait_frames is remembered; scenario_open forgets it", async () => {
        const { toolbox } = await opened();
        await toolbox.call("wait_frames", { n: 1, pause: true });
        assert.equal(parse(await toolbox.call("wait_frames", { n: 1 })).code, "not-supported");
        await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: 1 })), { waited: 1 });
    });

    test("bad pause and timeScale values are bad-input", async () => {
        const { toolbox } = await opened();
        for (const args of [{ n: 1, pause: "maybe" }, { n: 1, timeScale: -1 }, { n: 1, timeScale: "fast" }]) assert.equal(parse(await toolbox.call("wait_frames", args)).code, "bad-input", JSON.stringify(args));
    });
});

describe("visible", () => {
    test("json and text views of the bridge's hits; refs become usable", async () => {
        const { toolbox, bridgeCalls } = await opened();
        const json = parse(await toolbox.call("visible", { camera: "Cam", limit: 5 }));
        assert.deepEqual(json, { count: 1, hits: [{ ref: "n1", path: "Cube", rect: { x: 1, y: 2, w: 3, h: 4 }, depth: 5 }] });
        assert.deepEqual(bridgeCalls().at(-1), ["visible", { camera: "Cam", limit: 6 }]);
        const text = (await toolbox.call("visible", { format: "text" })).content[0].text;
        assert.equal(text, "- Cube [ref=n1] 1,2 3x4 depth=5\n# 1 visible");
        assert.deepEqual(bridgeCalls().at(-1), ["visible", { limit: 101 }]);
        assert.equal(parse(await toolbox.call("click", { id: "n1" })).clicked, true);
    });

    test("truncated is reported", async () => {
        const { toolbox } = await opened({ answers: { visible: { ok: true, value: [], truncated: true } } });
        assert.deepEqual(parse(await toolbox.call("visible", { limit: 1000 })), { count: 0, truncated: true, hits: [] });
        assert.match((await toolbox.call("visible", { format: "text", limit: 1000 })).content[0].text, /more exist/);
    });

    test("visible is core: it works without the control group and needs a session", async () => {
        const { toolbox } = fakeToolbox();
        assert.equal(parse(await toolbox.call("visible", {})).code, "no-session");
    });
});

describe("screenshot with camera, object and size", () => {
    test("DW-4.3 width 5000 is bad-input before any browser work; so are other bad sizes", async () => {
        const { toolbox, sessions } = fakeToolbox();
        for (const args of [{ width: 5000 }, { height: 2049 }, { width: 0 }, { width: 1.5 }, { object: "A", width: 5000 }]) {
            const r = await toolbox.call("screenshot", args);
            assert.equal(r.isError, true);
            assert.equal(parse(r).code, "bad-input", JSON.stringify(args));
            assert.match(parse(r).message, /width|height/);
        }
        assert.equal(sessions.length, 0);
    });

    test("DW-4.3 an object screenshot goes through bridge.capture and returns the small image", async () => {
        const { toolbox, bridgeCalls } = await opened();
        const r = await toolbox.call("screenshot", { object: "Cube", width: 64, type: "jpeg" });
        assert.deepEqual(parse(r), { type: "jpeg", mimeType: "image/jpeg", bytes: PNG.length, width: 8, height: 6 });
        assert.deepEqual(Buffer.from(r.content[1].data, "base64"), PNG);
        assert.equal(r.content[1].mimeType, "image/jpeg");
        assert.deepEqual(bridgeCalls().at(-1), ["capture", { type: "jpeg", object: "Cube", width: 64 }]);
        assert.ok(!bridgeCalls().some(c => c[0] === "screenshot"), "the page screenshot is not used");
        await toolbox.call("screenshot", { camera: "Cam", height: 32 });
        assert.deepEqual(bridgeCalls().at(-1), ["capture", { type: "png", camera: "Cam", height: 32 }]);
    });

    test("a plain screenshot keeps using the page screenshot", async () => {
        const { toolbox, bridgeCalls, session } = await opened();
        await toolbox.call("screenshot", {});
        assert.deepEqual(session.calls.filter(c => c[0] === "screenshot"), [["screenshot", "png"]]);
        assert.ok(!bridgeCalls().some(c => c[0] === "capture"));
    });

    test("an engine capture error maps through the codes; a stale object ref is not-found", async () => {
        const capped = await opened({ answers: { capture: { ok: false, code: "capped", message: "too big" } } });
        assert.equal(parse(await capped.toolbox.call("screenshot", { object: "A" })).code, "bad-input");
        const missing = await opened({ answers: { capture: { ok: false, code: "not-found", message: "no such object" } } });
        assert.equal(parse(await missing.toolbox.call("screenshot", { object: "A" })).code, "not-found");
        assert.equal(parse(await missing.toolbox.call("screenshot", { object: "n77" })).code, "not-found");
    });
});
