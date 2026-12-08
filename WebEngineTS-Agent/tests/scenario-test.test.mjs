// Phase 5 without a browser: the test, profile and mutate groups over a scripted session, the packer flag, and tests/ frames in source maps.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { hostHtml } from "../src/host.mjs";
import { createStackMapper } from "../src/sourcemap.mjs";
import { readSource } from "../src/source.mjs";
import { fakeToolbox, parse } from "./fakes.mjs";
import { FIXTURES, tempDir, zip } from "./helpers.mjs";

const FAILURE = { message: "expected 1 to be 2", expected: 2, actual: 1, source: { file: "tests/Wrong.ts", line: 4, col: 5 } };
const RUNS = {
    "adds up": { name: "adds up", status: "pass", frames: 3, ms: 1.5 },
    "off by one": { name: "off by one", status: "fail", frames: 1, ms: 0.5, failure: { ...FAILURE, stack: "Error\n  at tests/Wrong.js:4:5" } },
    "hangs": { name: "hangs", status: "timeout", frames: 5, ms: 9, failure: { message: "the test needs more than 5 frames." } },
};

/** A session that answers tests/runTest/profile/set/call/addComponent/removeComponent and records every call. */
function bridgeOver(extra = {}) {
    return {
        tests: Object.keys(RUNS).map(name => ({ name })),
        async bridge(method, ...args) {
            this.calls.push([method, ...args]);
            if (this.answers[method]) return this.answers[method];
            switch (method) {
                case "features": return { ok: true, value: ["time", "test", "profile", "write", "ref"] };
                case "tests": return { ok: true, value: this.tests };
                case "runTest": return RUNS[args[0]] ? { ok: true, value: RUNS[args[0]] } : { ok: false, code: "not-found", message: "no such test" };
                case "profile": return { ok: true, value: { frames: args[0], frameMs: { mean: 1, p95: 2 }, phases: {}, top: [], drawCalls: 3, triangles: 4, heapMb: 5 } };
                case "set": return { ok: true, value: { diff: { path: args[0], before: 1, after: args[1] } } };
                case "call": return { ok: true, value: { returned: args[3] } };
                case "addComponent": case "removeComponent": return { ok: true, value: { diff: { path: `${args[0]}/${args[1]}`, before: null, after: {} } } };
                default: return { ok: true, value: {} };
            }
        },
        ...extra,
    };
}

const setup = (caps, over) => {
    const t = fakeToolbox({ caps }, bridgeOver(over));
    return { ...t, run: async (name, args) => t.toolbox.call(name, args), session: () => t.sessions[0], bridged: () => t.sessions[0].calls.filter(c => !["load", "features"].includes(c[0])) };
};

describe("groups", () => {
    test("each group adds its one tool, with a strict schema, and nothing else", () => {
        for (const [cap, tool] of [["test", "scenario_test"], ["profile", "profile"], ["mutate", "mutate"]]) {
            const { toolbox } = fakeToolbox({ caps: [cap] });
            const added = toolbox.tools.filter(t => !["scenario_build", "scenario_open", "scenario_run", "scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "api_lookup", "get_guide", "report_gap", "batch", "session_close"].includes(t.name));
            assert.deepEqual(added.map(t => t.name), cap === "test" ? ["scenario_test", "scenario_lint", "screenshot_compare", "explore"] : cap === "profile" ? ["profile", "perf_check"] : [tool]);
            assert.equal(added[0].inputSchema.type, "object");
            assert.equal(added[0].inputSchema.additionalProperties, false);
        }
    });

    test("DW-5.3 without --caps mutate the tool is absent and a call is not-found naming the flag", async () => {
        const { toolbox } = fakeToolbox({ caps: ["test", "profile"] });
        assert.ok(!toolbox.tools.some(t => t.name === "mutate"));
        const answer = await toolbox.call("mutate", { op: "set", path: "A/B.c", value: 1 });
        assert.equal(answer.isError, true);
        assert.equal(parse(answer).code, "not-found");
        assert.match(parse(answer).message, /--caps mutate/);
    });

    test("DW-5.3 the host opens writes only when the mutate group is on", async () => {
        for (const [caps, write] of [[["mutate"], true], [["test", "profile", "control"], false], [[], false]]) {
            const t = setup(caps);
            await t.run("scenario_open", { src: "ok.zip" });
            assert.equal(t.session().opts.write, write, caps.join());
        }
    });

    test("hostHtml enables the bridge for writes only on request", () => {
        assert.match(hostHtml(), /RuntimeBridge\.enable\(\);/);
        assert.match(hostHtml({ write: true }), /RuntimeBridge\.enable\(\{ write: true \}\);/);
    });
});

describe("scenario_test", () => {
    test("packs with tests, runs every test in order and reports pass/fail counts, failure location and no stack", async () => {
        const t = setup(["test"]);
        const result = parse(await t.run("scenario_test", { src: "ok.zip" }));
        assert.equal(result.status, "fail");
        assert.deepEqual([result.passed, result.failed], [1, 2]);
        assert.deepEqual(result.tests.map(r => [r.name, r.status]), [["adds up", "pass"], ["off by one", "fail"], ["hangs", "timeout"]]);
        assert.deepEqual(result.tests[1].failure, { message: "expected 1 to be 2", expected: 2, actual: 1, source: FAILURE.source });
        assert.equal(result.tests[0].failure, undefined);
        assert.deepEqual(t.bridged().map(c => c[0]), ["tests", "runTest", "runTest", "runTest"]);
        assert.deepEqual(t.session().calls.find(c => c[0] === "load"), ["load", join(t.root, "ok.zip")]);
    });

    test("an all-passing run is status pass; name runs one test; maxFrames reaches the bridge", async () => {
        const t = setup(["test"]);
        const result = parse(await t.run("scenario_test", { src: "ok.zip", name: "adds up", maxFrames: 9 }));
        assert.deepEqual([result.status, result.passed, result.failed, result.tests.length], ["pass", 1, 0, 1]);
        assert.deepEqual(t.bridged().filter(c => c[0] === "runTest"), [["runTest", "adds up", { maxFrames: 9 }]]);
        const plain = setup(["test"]);
        await plain.run("scenario_test", { src: "ok.zip", name: "adds up" });
        assert.deepEqual(plain.bridged().find(c => c[0] === "runTest"), ["runTest", "adds up", {}]);
    });

    test("an unknown name is not-found and lists the tests", async () => {
        const answer = await setup(["test"]).run("scenario_test", { src: "ok.zip", name: "nope" });
        assert.equal(parse(answer).code, "not-found");
        assert.match(parse(answer).message, /adds up, off by one, hangs/);
    });

    test("a scenario without tests answers an empty list and a hint, and a name is not-found", async () => {
        const t = setup(["test"], { tests: [] });
        const result = parse(await t.run("scenario_test", { src: "ok.zip" }));
        assert.deepEqual([result.status, result.passed, result.failed, result.tests], ["pass", 0, 0, []]);
        assert.match(result.hint, /no tests/);
        assert.match(parse(await t.run("scenario_test", { src: "ok.zip", name: "x" })).message, /no tests/);
    });

    test("format text is one line per test with the location of a failure", async () => {
        const answer = await setup(["test"]).run("scenario_test", { src: "ok.zip", format: "text" });
        const lines = answer.content[0].text.split("\n");
        assert.equal(lines[0], "fail 1 passed, 2 failed");
        assert.match(lines[1], /^pass\s+adds up \(3 frames, 1\.5 ms\)$/);
        assert.match(lines[2], /^fail\s+off by one .* tests\/Wrong\.ts:4:5 - expected 1 to be 2; expected 2, got 1$/);
        assert.match(lines[3], /^timeout\s+hangs/);
    });

    test("a long expected/actual is clipped and the stack never reaches the answer", async () => {
        const big = { name: "big", status: "fail", frames: 0, ms: 0, failure: { message: "m", expected: "x".repeat(5000), actual: { a: "y".repeat(5000) }, stack: "secret stack" } };
        const t = setup(["test"], { tests: [{ name: "big" }], async bridge(m, ...a) { return m === "runTest" ? { ok: true, value: big } : bridgeOver().bridge.call(this, m, ...a); } });
        const text = (await t.run("scenario_test", { src: "ok.zip" })).content[0].text;
        assert.ok(text.length < 2500, `${text.length} chars`);
        assert.doesNotMatch(text, /secret stack/);
        assert.match(parse({ content: [{ text }] }).tests[0].failure.expected, /[0-9]{4} chars/);
    });

    test("a test file that does not compile is status build-failed with diagnostics, and no test runs", async () => {
        const diagnostics = [{ file: "tests/Broken.ts", line: 1, col: 7, code: "TS2322", message: "bad" }];
        const t = setup(["test"], { loadResult: { ok: false, code: "build-failed", message: "packing failed", diagnostics } });
        const result = parse(await t.run("scenario_test", { src: "ok.zip" }));
        assert.deepEqual([result.status, result.diagnostics], ["build-failed", diagnostics]);
        assert.deepEqual(t.bridged(), []);
    });

    test("a scenario that throws while loading is status load-failed", async () => {
        const t = setup(["test"], { loadResult: { ok: false, code: "load-error", message: "boom", stack: "s" } });
        const result = parse(await t.run("scenario_test", { src: "ok.zip" }));
        assert.deepEqual([result.status, result.code, result.message], ["load-failed", "load-error", "boom"]);
    });

    test("an engine without the test feature is not-supported", async () => {
        const t = setup(["test"], { answers: { features: { ok: true, value: ["time"] } } });
        assert.equal(parse(await t.run("scenario_test", { src: "ok.zip" })).code, "not-supported");
    });

    test("a bridge failure while running ends the call with its mapped code; bad input is refused", async () => {
        const t = setup(["test"], { tests: [{ name: "ghost" }] });
        assert.equal(parse(await t.run("scenario_test", { src: "ok.zip" })).code, "not-found");
        for (const args of [{}, { src: "ok.zip", maxFrames: 0 }, { src: "ok.zip", maxFrames: 10001 }, { src: "ok.zip", extra: 1 }, { src: "ok.zip", format: "xml" }]) {
            assert.equal(parse(await t.run("scenario_test", args)).code, "bad-input", JSON.stringify(args));
        }
    });
});

describe("profile", () => {
    test("DW-5.3 profile returns the bridge summary; frames 1..600 only", async () => {
        const t = setup(["profile"]);
        await t.run("scenario_open", { src: "ok.zip" });
        const answer = parse(await t.run("profile", { frames: "60" }));
        assert.deepEqual([answer.frames, answer.drawCalls], [60, 3]);
        assert.deepEqual(t.bridged(), [["profile", 60]]);
        for (const frames of [0, 601, 1.5, "x"]) assert.equal(parse(await t.run("profile", { frames })).code, "bad-input", String(frames));
        assert.equal(parse(await t.run("profile", {})).code, "bad-input");
    });

    test("without an open scenario it is no-session; a refused run keeps its code", async () => {
        assert.equal(parse(await setup(["profile"]).run("profile", { frames: 5 })).code, "no-session");
        const t = setup(["profile"], { answers: { profile: { ok: false, code: "not-supported", message: "the loop is not running." } } });
        await t.run("scenario_open", { src: "ok.zip" });
        assert.equal(parse(await t.run("profile", { frames: 5 })).code, "not-supported");
    });
});

describe("mutate", () => {
    const opened = async () => {
        const t = setup(["mutate"]);
        await t.run("scenario_open", { src: "ok.zip" });
        return t;
    };

    test("DW-5.3 each op reaches its bridge method and answers {diff} (call: {returned})", async () => {
        const t = await opened();
        assert.deepEqual(parse(await t.run("mutate", { op: "set", path: "Lamp/PointLight.intensity", value: 4 })), { diff: { path: "Lamp/PointLight.intensity", before: 1, after: 4 } });
        assert.deepEqual(parse(await t.run("mutate", { op: "set", path: "Lamp/PointLight.color", value: null })).diff.after, null);
        assert.deepEqual(parse(await t.run("mutate", { op: "call", id: "Hero", component: "Game.Hero", method: "bump", args: [1] })), { returned: [1] });
        assert.equal(parse(await t.run("mutate", { op: "add", id: "Hero", type: "Rigidbody" })).diff.path, "Hero/Rigidbody");
        assert.equal(parse(await t.run("mutate", { op: "remove", id: "Hero", type: "Rigidbody" })).diff.before, null);
        assert.deepEqual(t.bridged().map(c => c[0]), ["set", "set", "call", "addComponent", "removeComponent"]);
        assert.deepEqual(t.bridged()[2], ["call", "Hero", "Game.Hero", "bump", [1]]);
    });

    test("the fields an op needs are required, the others refused, before any bridge call", async () => {
        const t = await opened();
        const bad = [
            { op: "set", path: "A/B.c" }, { op: "set", value: 1 }, { op: "set", path: "A/B.c", value: 1, id: "A" },
            { op: "call", id: "A", component: "C" }, { op: "call", id: "A", method: "m" },
            { op: "add", id: "A" }, { op: "add", type: "T" }, { op: "remove", id: "A", type: "T", value: 1 },
            { op: "launch" }, {}, { op: "set", path: "A/B.c", value: 1, extra: 1 },
        ];
        for (const args of bad) assert.equal(parse(await t.run("mutate", args)).code, "bad-input", JSON.stringify(args));
        assert.deepEqual(t.bridged(), []);
    });

    test("a ref the session never listed is not-found; a locked or refused write keeps its code", async () => {
        const t = await opened();
        assert.equal(parse(await t.run("mutate", { op: "add", id: "n99", type: "T" })).code, "not-found");
        assert.equal(parse(await t.run("mutate", { op: "set", path: "n99/T.x", value: 1 })).code, "not-found");
        const refused = setup(["mutate"], { answers: { call: { ok: false, code: "not-found", message: 'no method "x" on a script' }, set: { ok: false, code: "bad-args", message: "no such field" } } });
        await refused.run("scenario_open", { src: "ok.zip" });
        assert.equal(parse(await refused.run("mutate", { op: "call", id: "A", component: "C", method: "x" })).code, "not-found");
        assert.equal(parse(await refused.run("mutate", { op: "set", path: "A/B.c", value: 1 })).code, "bad-input");
    });

    test("a huge returned value is clipped", async () => {
        const t = setup(["mutate"], { answers: { call: { ok: true, value: { returned: "z".repeat(3000) } } } });
        await t.run("scenario_open", { src: "ok.zip" });
        const answer = parse(await t.run("mutate", { op: "call", id: "A", component: "C", method: "m" }));
        assert.ok(answer.returned.length < 600, `${answer.returned.length}`);
    });
});

describe("packing tests", () => {
    /** A stand-in ScenarioCreator that records its argv; `withTests` decides whether its source mentions the flag. */
    function creator(withTests) {
        const dir = tempDir();
        const hex = FIXTURES.ok().toString("hex");
        writeFileSync(join(dir, "build-package.mjs"), `
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), "argv.json"), JSON.stringify(process.argv.slice(2)));
writeFileSync(process.argv[process.argv.indexOf("--out") + 1], Buffer.from("${hex}", "hex"));
// ${withTests ? '"--with-tests" "--source-maps"' : '"--source-maps"'}
`);
        return { dir, env: { ...process.env, WETOOLS_SCENARIO_CREATOR: dir }, argv: () => JSON.parse(readFileSync(join(dir, "argv.json"), "utf8")) };
    }

    test("DW-5.1 withTests passes --with-tests to the packer; the default never does", async () => {
        const c = creator(true);
        const folder = tempDir();
        await readSource(folder, { env: c.env, withTests: true });
        assert.ok(c.argv().includes("--with-tests"), c.argv().join(" "));
        const plain = tempDir();
        await readSource(plain, { env: c.env });
        assert.ok(!c.argv().includes("--with-tests"), c.argv().join(" "));
    });

    test("a packed folder with tests and one without are cached apart", async () => {
        const c = creator(true);
        const folder = tempDir();
        await readSource(folder, { env: c.env, withTests: true });
        assert.ok(existsSync(join(c.dir, "argv.json")));
        await readSource(folder, { env: c.env });
        assert.ok(!c.argv().includes("--with-tests"), "the plain pack must run again, not reuse the test pack");
    });

    test("a ScenarioCreator without --with-tests is launch-failed with an update hint", async () => {
        const c = creator(false);
        await assert.rejects(readSource(tempDir(), { env: c.env, withTests: true }), e => e.code === "launch-failed" && /--with-tests/.test(e.message));
        await readSource(tempDir(), { env: c.env });
    });

    test("a ZIP source is read as it is, tests or not", async () => {
        const file = join(tempDir(), "a.zip");
        writeFileSync(file, FIXTURES.ok());
        assert.equal((await readSource(file, { withTests: true })).kind, "zip");
    });
});

describe("tests/ frames in source maps", () => {
    const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const vlq = n => {
        let v = n < 0 ? (-n << 1) | 1 : n << 1;
        let out = "";
        do {
            let digit = v & 31;
            v >>>= 5;
            out += B64[v ? digit | 32 : digit];
        } while (v);
        return out;
    };
    // generated line 2 col 4 -> Wrong.ts line 4 col 5 (0-based 3, 4)
    const map = JSON.stringify({ version: 3, sources: ["../../tests/Wrong.ts"], names: [], mappings: `;${vlq(4)}${vlq(0)}${vlq(3)}${vlq(4)}` });
    const mapper = createStackMapper(zip({ "tests/Wrong.js": "x", "tests/Wrong.js.map": map }));

    test("DW-5.2 a tests/<File>.js frame maps to tests/<File>.ts with line and column", () => {
        const { stack, source } = mapper.map("Error: expected 1 to be 2\n    at tests/Wrong.js:2:5\n    at async runTest (http://127.0.0.1:1/engine.js:9:9)");
        assert.deepEqual(source, { file: "tests/Wrong.ts", line: 4, col: 5 });
        assert.match(stack, /at tests\/Wrong\.ts:4:5/);
        assert.match(stack, /engine\.js:9:9/);
    });

    test("a tests/ frame without a map stays as it is, with no source", () => {
        const { stack, source } = mapper.map("Error: x\n    at tests/Other.js:2:5");
        assert.equal(source, undefined);
        assert.match(stack, /tests\/Other\.js:2:5/);
    });
});
