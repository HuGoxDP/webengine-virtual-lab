// scenario_lint (static + live over a scripted session), visible {why} and the scenario_test filters, no browser.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { createToolbox } from "../src/toolbox.mjs";
import { fakeSession, node, parse, workspace } from "./fakes.mjs";
import { tempDir, writeFolder, zip } from "./helpers.mjs";

const ENTRY = 'import { ScenarioBehaviour } from "WebEngineTS";\nimport "./Helper";\nexport default class Main extends ScenarioBehaviour {}\n';
const clean = (meta = {}, extra = {}) => ({ "scenario.meta.json": JSON.stringify({ id: "x", name: "X", version: "1.0.0", ...meta }), "scripts/Main.ts": ENTRY, "scripts/Helper.ts": "export const a = 1;\n", ...extra });
const MANIFEST = (over = {}) => JSON.stringify({ manifestVersion: "1.0", id: "x", name: "X", version: "1.0.0", entryPoint: "Main.js", assets: [], metadata: { scripts: ["scripts/Main.js"] }, ...over });
const cleanZip = (manifest = {}, extra = {}) => zip({ "manifest.json": MANIFEST(manifest), "scripts/Main.js": 'import "./Helper.js";\nexport default class Main extends ScenarioBehaviour {}', "scripts/Helper.js": "export const a = 1;", ...extra });

/** A toolbox whose first root holds `files`; `also` are more allowed roots. */
function lintBox(files, { caps = ["test"], also = [], session, box } = {}) {
    const root = tempDir();
    for (const [name, data] of Object.entries(files)) writeFileSync(join(root, name), data);
    const sessions = [];
    const toolbox = createToolbox({ roots: [root, ...also], caps, createSession: async () => { const s = fakeSession(session); sessions.push(s); return s; }, ...box });
    return { root, toolbox, sessions, lint: async args => parse(await toolbox.call("scenario_lint", args)) };
}
const rules = r => r.findings.map(f => f.rule).sort();

describe("DW-3.1 meta rules and baseline", () => {
    const folder = writeFolder(clean({ graded: "yes", entryScene: "main.scene" }));
    test("DW-3.1 graded:\"yes\" and a missing entryScene give meta-type and entry-missing", async () => {
        const r = await lintBox({}, { also: [folder] }).lint({ src: folder });
        assert.deepEqual(rules(r), ["entry-missing", "meta-type"]);
        assert.equal(r.suppressed, 0);
        const f = r.findings.find(x => x.rule === "meta-type");
        assert.deepEqual([f.severity, f.file], ["error", "scenario.meta.json"]);
        assert.ok(f.message && f.fix);
    });
    test("DW-3.1 a baseline listing them leaves none and counts them suppressed", async () => {
        const t = lintBox({ "base.json": JSON.stringify([{ rule: "meta-type" }, { rule: "entry-missing", file: "scenario.meta.json" }]) }, { also: [folder] });
        const r = await t.lint({ src: folder, baseline: "base.json" });
        assert.deepEqual([r.findings, r.suppressed], [[], 2]);
    });
    test("a baseline entry with another file does not hide the finding; a malformed baseline is bad-input", async () => {
        const t = lintBox({ "base.json": JSON.stringify([{ rule: "meta-type", file: "other.json" }]), "bad.json": "{", "shape.json": "[1]" }, { also: [folder] });
        assert.equal((await t.lint({ src: folder, baseline: "base.json" })).suppressed, 0);
        for (const b of ["bad.json", "shape.json"]) assert.equal(parse(await t.toolbox.call("scenario_lint", { src: folder, baseline: b })).code, "bad-input");
    });
    test("a baseline outside the roots is bad-input, a missing one not-found", async () => {
        const { root, outside } = workspace();
        writeFileSync(join(outside, "b.json"), "[]");
        const toolbox = createToolbox({ roots: [root, folder], caps: ["test"] });
        assert.equal(parse(await toolbox.call("scenario_lint", { src: folder, baseline: join(outside, "b.json") })).code, "bad-input");
        assert.equal(parse(await toolbox.call("scenario_lint", { src: folder, baseline: join(root, "none.json") })).code, "not-found");
    });
});

describe("DW-3.2 static rules", () => {
    const lintFolder = async files => { const dir = writeFolder(files); return lintBox({}, { also: [dir] }).lint({ src: dir }); };
    test("DW-3.2 a clean folder and a clean ZIP have no findings", async () => {
        assert.deepEqual((await lintFolder(clean())).findings, []);
        assert.deepEqual((await lintBox({ "ok.zip": cleanZip() }).lint({ src: "ok.zip" })).findings, []);
    });
    test("DW-3.2 meta-unknown-key (underscore keys are comments)", async () => {
        const r = await lintFolder(clean({ colour: "red", _comment: "fine" }));
        assert.deepEqual(rules(r), ["meta-unknown-key"]);
        assert.match(r.findings[0].message, /colour/);
    });
    test("DW-3.2 tests-missing when a script uses ScenarioTest and there is no tests/", async () => {
        const r = await lintFolder(clean({}, { "scripts/Helper.ts": 'import { ScenarioTest } from "WebEngineTS";\n' }));
        assert.deepEqual(rules(r), ["tests-missing"]);
        assert.deepEqual(rules(await lintFolder(clean({}, { "scripts/Helper.ts": "ScenarioTest.define", "tests/T.ts": "x" }))), []);
    });
    test("DW-3.2 script-unused names the script", async () => {
        const r = await lintFolder(clean({}, { "scripts/Orphan.ts": "export {}" }));
        assert.deepEqual(rules(r), ["script-unused"]);
        assert.equal(r.findings[0].file, "scripts/Orphan.ts");
    });
    test("DW-3.2 asset-missing, and a ZIP linted like a folder", async () => {
        const t = lintBox({
            "a.zip": cleanZip({ assets: [{ guid: "g", path: "assets/t.png" }] }),
            "b.zip": cleanZip({ graded: "yes", entryScene: "s.scene" }, { "scripts/Orphan.js": "export {}" }),
        });
        const a = await t.lint({ src: "a.zip" });
        assert.deepEqual([rules(a), a.findings[0].file], [["asset-missing"], "assets/t.png"]);
        assert.deepEqual(rules(await t.lint({ src: "b.zip" })), ["entry-missing", "meta-type", "script-unused"]);
    });
    test("a ZIP without a manifest is a not-found finding, not a crash", async () => {
        const r = await lintBox({ "n.zip": zip({ "scripts/Main.js": "export {}" }) }).lint({ src: "n.zip" });
        assert.deepEqual(r.findings.map(f => [f.rule, f.severity]), [["not-found", "error"]]);
    });
    test("an invalid meta JSON is a meta-type finding", async () => {
        assert.deepEqual(rules(await lintFolder({ "scenario.meta.json": "{nope", "scripts/Main.ts": ENTRY, "scripts/Helper.ts": "" })), ["meta-type"]);
    });
});

const LIVE_TREE = () => [
    node("Cam", [], { components: ["Transform", "Camera"] }),
    node("Holder", [node("Dup"), node("Dup", [], { id: "Holder/Dup[1]", path: "Holder/Dup[1]" })]),
    node("Broken", [], { components: ["Transform", "MissingComponent"] }),
    node("Sun", [], { components: ["Transform", "DirectionalLight"] }),
];
const liveSession = (tree, mem = {}) => ({
    async bridge(method, ...args) {
        this.calls.push([method, ...args]);
        if (method === "tree") return { ok: true, value: tree };
        if (method === "get") return { ok: true, value: { name: args[0], transform: { scale: args[0] === "Broken" ? { x: NaN, y: 1, z: 1 } : { x: 1, y: 1, z: 1 } } } };
        if (method === "memory") return { ok: true, value: mem };
        return { ok: true, value: {} };
    },
});

describe("DW-3.3 live rules over a scripted scene", () => {
    const run = async (tree, mem, env) => lintBox({ "ok.zip": cleanZip() }, { session: liveSession(tree, mem), box: env ? { env: { ...process.env, ...env } } : {} }).lint({ src: "ok.zip", live: true });
    test("DW-3.3 duplicate siblings, a NaN scale and a MissingComponent are reported with the object path", async () => {
        const r = await run(LIVE_TREE());
        const by = Object.fromEntries(r.findings.map(f => [f.rule, f]));
        assert.equal(by["dup-sibling"].path, "Holder/Dup[1]");
        assert.equal(by["bad-scale"].path, "Broken");
        assert.equal(by["missing-component"].path, "Broken");
        assert.equal(by["no-camera"], undefined);
        assert.equal(by["no-light"], undefined);
        assert.equal(r.live.status, "checked");
    });
    test("DW-3.3 no camera and no light", async () => {
        assert.deepEqual(rules(await run([node("Cube")])), ["no-camera", "no-light"]);
    });
    test("DW-3.3 texture and draw-call budgets, from env overrides; under budget is silent", async () => {
        const mem = { renderer: { estimatedTextureVramBytes: 3 * 1048576 }, renderStats: { drawCalls: 9 } };
        const lit = [LIVE_TREE()[0], LIVE_TREE()[3]];
        assert.deepEqual(rules(await run(lit, mem, { WETOOLS_LINT_TEXTURE_MB: "1", WETOOLS_LINT_DRAWCALLS: "5" })), ["drawcall-budget", "texture-budget"]);
        assert.deepEqual(rules(await run(lit, mem)), []);
    });
    test("live lint on a scenario that fails to load returns the static findings and load-failed", async () => {
        const t = lintBox({ "bad.zip": cleanZip({ graded: "yes" }) }, { session: { loadResult: { ok: false, code: "load-error", message: "boom" } } });
        const r = await t.lint({ src: "bad.zip", live: true });
        assert.deepEqual(rules(r), ["meta-type"]);
        assert.deepEqual([r.live.status, r.live.message], ["load-failed", "boom"]);
    });
    test("frames reaches the session; static lint opens no session", async () => {
        const t = lintBox({ "ok.zip": cleanZip() }, { session: liveSession(LIVE_TREE()) });
        await t.lint({ src: "ok.zip" });
        assert.equal(t.sessions.length, 0);
        await t.lint({ src: "ok.zip", live: true, frames: 9 });
        assert.deepEqual(t.sessions[0].calls.find(c => c[0] === "frames"), ["frames", 9]);
    });
    test("the tool is in the test group only", () => {
        assert.ok(!lintBox({}, { caps: [] }).toolbox.tools.some(x => x.name === "scenario_lint"));
        assert.ok(lintBox({}).toolbox.tools.some(x => x.name === "scenario_lint"));
    });
});

describe("DW-3.4 visible why", () => {
    const base = { transform: {}, components: [] };
    const gets = {
        Lamp: { ...base, name: "Lamp", ref: "n10", active: true, activeInHierarchy: false, parent: "n9", world: { scale: [1, 1, 1] } },
        n9: { ...base, name: "Room", ref: "n9", active: false, activeInHierarchy: false, parent: null, world: { scale: [1, 1, 1] } },
        Flat: { ...base, name: "Flat", ref: "n11", active: true, activeInHierarchy: true, parent: null, world: { scale: [1, 0, 1] } },
        Off: { ...base, name: "Off", ref: "n12", active: false, activeInHierarchy: false, parent: null, world: { scale: [1, 1, 1] } },
        Fine: { ...base, name: "Fine", ref: "n13", active: true, activeInHierarchy: true, parent: null, world: { scale: [1, 1, 1] } },
    };
    async function why(id, visible = []) {
        const tree = [node("Room", [node("Lamp")], { ref: "n9", active: false })];
        tree[0].children[0].ref = "n10";
        const defaults = fakeSession({ tree });
        const w = workspace();
        const toolbox = createToolbox({ roots: [w.root], createSession: async () => fakeSession({
            tree,
            async bridge(m, ...a) {
                if (m === "get") return gets[a[0]] ? { ok: true, value: gets[a[0]] } : { ok: false, code: "not-found", message: "no" };
                if (m === "visible") return { ok: true, value: visible };
                return defaults.bridge(m, ...a);
            },
        }) });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        return toolbox.call("visible", { why: id });
    }
    test("DW-3.4 an object under an inactive parent: inactive-parent with the parent's path", async () => {
        const r = parse(await why("Lamp"));
        assert.equal(r.firstFailing, "inactive-parent");
        assert.match(r.checks.find(c => c.id === "inactive-parent").detail, /Room/);
        assert.deepEqual(r.checks.map(c => c.id), ["inactive-self", "inactive-parent", "zero-scale"]);
    });
    test("DW-3.4 zero scale, inactive self", async () => {
        assert.equal(parse(await why("Flat")).firstFailing, "zero-scale");
        assert.equal(parse(await why("Off")).firstFailing, "inactive-self");
    });
    test("DW-3.4 unchecked is exactly renderer-disabled, layer-culled, transparent", async () => {
        for (const id of ["Lamp", "Flat", "Off", "Fine"]) assert.deepEqual(parse(await why(id)).unchecked, ["renderer-disabled", "layer-culled", "transparent"]);
    });
    test("DW-3.4 passing the checks but absent from visible is outside-frustum; listed means no failure", async () => {
        assert.equal(parse(await why("Fine")).firstFailing, "outside-frustum");
        const seen = parse(await why("Fine", [{ ref: "n13", path: "Fine" }]));
        assert.equal(seen.firstFailing, undefined);
        assert.equal(seen.checks.at(-1).ok, true);
    });
    test("why on an unknown object is not-found; why with another list argument is bad-input", async () => {
        assert.equal(parse(await why("nope")).code, "not-found");
        const w = workspace();
        const toolbox = createToolbox({ roots: [w.root], createSession: async () => fakeSession() });
        for (const extra of [{ limit: 3 }, { camera: "C" }, { cursor: "n1" }, { format: "text" }, { file: "a.json" }]) assert.equal(parse(await toolbox.call("visible", { why: "x", ...extra })).code, "bad-input");
    });
});

describe("DW-3.5 scenario_test filters", () => {
    const RUNS = { a: { name: "a", status: "pass", frames: 1, ms: 1 }, b: { name: "b", status: "fail", frames: 1, ms: 1, failure: { message: "m" } }, c: { name: "c", status: "pass", frames: 1, ms: 1 } };
    const setup = () => {
        const w = workspace();
        const toolbox = createToolbox({ roots: [w.root], caps: ["test"], createSession: async () => fakeSession({
            async bridge(m, ...a) {
                if (m === "tests") return { ok: true, value: Object.keys(RUNS).map(name => ({ name })) };
                return m === "runTest" ? { ok: true, value: RUNS[a[0]] } : { ok: true, value: m === "features" ? ["test"] : {} };
            },
        }) });
        return args => toolbox.call("scenario_test", { src: "ok.zip", ...args });
    };
    test("DW-3.5 include failing returns only the failing test; the counts cover the run", async () => {
        const r = parse(await setup()({ include: "failing" }));
        assert.deepEqual(r.tests.map(t => t.name), ["b"]);
        assert.deepEqual([r.passed, r.failed], [2, 1]);
        assert.equal(parse(await setup()({ include: "all" })).tests.length, 3);
    });
    test("DW-3.5 names selects; an unknown name is not-found; name with names is bad-input", async () => {
        assert.deepEqual(parse(await setup()({ names: ["c", "a"] })).tests.map(t => t.name), ["a", "c"]);
        assert.equal(parse(await setup()({ names: ["a", "zzz"] })).code, "not-found");
        assert.equal(parse(await setup()({ name: "a", names: ["b"] })).code, "bad-input");
        assert.deepEqual(parse(await setup()({ names: ["a", "b"], include: "failing" })).tests.map(t => t.name), ["b"]);
    });
});

describe("P2 note: the Usage line", () => {
    test("no stray period after a did-you-mean question mark", async () => {
        const w = workspace();
        const toolbox = createToolbox({ roots: [w.root], createSession: async () => fakeSession() });
        const m = parse(await toolbox.call("query", { nmae: "x" })).message;
        assert.match(m, /did you mean "name"\? Usage: query/);
        assert.doesNotMatch(m, /\?\./);
    });
});
