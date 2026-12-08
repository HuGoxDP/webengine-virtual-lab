// Phase 2 (model-facing ergonomics) tests that need no browser: exit codes, build diagnostics, logs, numeric strings, build cache.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseDiagnostics } from "../src/diagnostics.mjs";
import { scenarioName } from "../src/run.mjs";
import { readSource } from "../src/source.mjs";
import { main as wetools } from "../src/wetools.mjs";
import { fakeToolbox, parse } from "./fakes.mjs";
import { FIXTURES, captureIo, tempDir } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lines = (...requests) => new PassThrough().end(requests.map(r => JSON.stringify(r)).join("\n"));

/** A stand-in ScenarioCreator: every pack appends to count.txt; a `fail` file in the folder makes it fail with tsc-like output. */
function fakeCreator() {
    const creator = tempDir();
    const zipHex = FIXTURES.ok().toString("hex");
    writeFileSync(join(creator, "build-package.mjs"), `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const arg = name => process.argv[process.argv.indexOf(name) + 1];
appendFileSync(join(dirname(fileURLToPath(import.meta.url)), "count.txt"), "x");
const dir = arg("--dir");
if (existsSync(join(dir, "fail"))) {
    console.error("Error: Command failed: tsc\\n    at execFileSync (node:child_process:1)\\n    at main (build-package.mjs:9:1)");
    console.error(readFileSync(join(dir, "fail"), "utf8"));
    process.exit(1);
}
writeFileSync(arg("--out"), Buffer.from("${zipHex}", "hex"));`);
    return { creator, packs: () => (existsSync(join(creator, "count.txt")) ? readFileSync(join(creator, "count.txt"), "utf8").length : 0), env: { ...process.env, WETOOLS_SCENARIO_CREATOR: creator } };
}

/** A fake session whose `load` really reads the source (so packing and diagnostics happen). */
const readingSession = env => ({
    async load(src) {
        try {
            await readSource(src, { env });
            return { ok: true, value: { name: "Fake", source: "folder", scripts: 1, loadMs: 1 } };
        } catch (e) {
            return { ok: false, code: e.code, message: e.message, ...(e.details?.diagnostics ? { diagnostics: e.details.diagnostics } : {}) };
        }
    },
});

describe("DW-2.2 build diagnostics", () => {
    const dir = "E:\\work\\Kepler";
    test("TS2307 and TS2322 lines become diagnostics with file, line, col, code and message", () => {
        const out = [
            "Error: Command failed: node tsc",
            "    at genericNodeError (node:internal/errors:1)",
            "scripts/Scenario.ts(21,52): error TS2307: Cannot find module './Gone' or its corresponding type declarations.",
            "scripts/Main.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.",
        ].join("\n");
        const { diagnostics, message } = parseDiagnostics(out, dir);
        assert.deepEqual(diagnostics, [
            { file: "scripts/Scenario.ts", line: 21, col: 52, code: "TS2307", message: "Cannot find module './Gone' or its corresponding type declarations." },
            { file: "scripts/Main.ts", line: 3, col: 5, code: "TS2322", message: "Type 'string' is not assignable to type 'number'." },
        ]);
        assert.doesNotMatch(message, /node:internal|genericNodeError|Command failed/);
        assert.match(message, /TS2307/);
        assert.match(message, /TS2322/);
    });
    test("Windows paths inside the folder become relative with forward slashes; other paths stay as they are", () => {
        const out = "E:\\work\\Kepler\\scripts\\Main.ts(7,1): error TS2304: Cannot find name 'x'.\nC:\\other\\Lib.ts(1,1): error TS1005: ';' expected.";
        const { diagnostics } = parseDiagnostics(out, dir);
        assert.equal(diagnostics[0].file, "scripts/Main.ts");
        assert.equal(diagnostics[1].file, "C:/other/Lib.ts");
        assert.equal(parseDiagnostics("e:/WORK/kepler/a.ts(1,2): error TS1: x", dir).diagnostics[0].file, "a.ts");
    });
    test("[build] lines are kept, stack frames dropped", () => {
        const { diagnostics, message } = parseDiagnostics("[build] compiling 3 scripts\n    at x (y.js:1:1)\nMain.ts(1,1): error TS2307: nope", dir);
        assert.equal(diagnostics.length, 1);
        assert.equal(message, "[build] compiling 3 scripts\nMain.ts(1,1): error TS2307: nope");
    });
    test("output with no `error TS` line gives no diagnostics and a message without stack frames", () => {
        const { diagnostics, message } = parseDiagnostics("out of memory\n    at a (b.js:1:1)\n    at c (d.js:2:2)\n", dir);
        assert.deepEqual(diagnostics, []);
        assert.equal(message, "out of memory");
        assert.deepEqual(parseDiagnostics("", dir), { diagnostics: [], message: "" });
    });

    test("scenario_build, scenario_open and scenario_run all report the diagnostics of a folder that does not compile", async () => {
        const { creator, env } = fakeCreator();
        const t = fakeToolbox({ env }, readingSession(env));
        writeFileSync(join(t.root, "folder", "fail"), "scripts/Scenario.ts(21,52): error TS2307: Cannot find module './x'.");
        const expected = [{ file: "scripts/Scenario.ts", line: 21, col: 52, code: "TS2307", message: "Cannot find module './x'." }];

        const built = parse(await t.toolbox.call("scenario_build", { src: "folder" }));
        assert.equal(built.status, "build-failed");
        assert.deepEqual(built.diagnostics, expected);
        assert.doesNotMatch(built.message, /Command failed|at execFileSync/);

        const opened = parse(await t.toolbox.call("scenario_open", { src: "folder" }));
        assert.equal(opened.status, "build-failed");
        assert.deepEqual(opened.diagnostics, expected);

        const run = parse(await t.toolbox.call("scenario_run", { src: "folder" }));
        assert.equal(run.status, "error");
        assert.deepEqual(run.diagnostics, expected);
        assert.match(run.errors[0].message, /TS2307/);
        assert.ok(existsSync(creator));
    });
});

describe("DW-2.5 build cache", () => {
    test("scenario_build then scenario_open of an unchanged folder packs once; an edit repacks", async () => {
        const { packs, env } = fakeCreator();
        const t = fakeToolbox({ env }, readingSession(env));
        const file = join(t.root, "folder", "a.ts");
        writeFileSync(file, "export const a = 1;");
        assert.equal(parse(await t.toolbox.call("scenario_build", { src: "folder" })).status, "ok");
        assert.equal(parse(await t.toolbox.call("scenario_open", { src: "folder" })).status, "open");
        assert.equal(packs(), 1);
        writeFileSync(file, "export const a = 2;");
        await t.toolbox.call("scenario_open", { src: "folder" });
        assert.equal(packs(), 2);
    });
    test("an edit that keeps size and mtime still repacks (the key is the content)", async () => {
        const { packs, env } = fakeCreator();
        const t = fakeToolbox({ env });
        const file = join(t.root, "folder", "a.ts");
        const when = new Date("2026-01-01T00:00:00Z");
        writeFileSync(file, "const a = 1;");
        utimesSync(file, when, when);
        await t.toolbox.call("scenario_build", { src: "folder" });
        writeFileSync(file, "const a = 2;");
        utimesSync(file, when, when);
        await t.toolbox.call("scenario_build", { src: "folder" });
        assert.equal(packs(), 2);
    });
    test("a new file, and a change of the engine .d.ts, repack; node_modules edits do not", async () => {
        const { packs, env } = fakeCreator();
        const dir = tempDir();
        const dts = join(tempDir(), "engine.d.ts");
        writeFileSync(join(dir, "a.ts"), "a");
        writeFileSync(dts, "declare const v: 1;");
        const read = () => readSource(dir, { env, engineTypes: dts });
        await read();
        await read();
        assert.equal(packs(), 1);
        writeFileSync(dts, "declare const v: 2;");
        await read();
        assert.equal(packs(), 2);
        writeFileSync(join(dir, "b.ts"), "b");
        await read();
        assert.equal(packs(), 3);
        appendFileSync(join(dir, "a.ts"), "!");
        await read();
        assert.equal(packs(), 4);
        mkdirSync(join(dir, "node_modules"));
        writeFileSync(join(dir, "node_modules", "x.js"), "x");
        await read();
        assert.equal(packs(), 4, "node_modules is not part of the key");
    });
    test("a failed pack is not cached", async () => {
        const { packs, env } = fakeCreator();
        const dir = tempDir();
        writeFileSync(join(dir, "fail"), "a.ts(1,1): error TS1: x");
        for (let i = 0; i < 2; i++) await assert.rejects(readSource(dir, { env }), { code: "build-failed" });
        assert.equal(packs(), 2);
        assert.deepEqual(readdirSync(dir), ["fail"]);
    });
});

describe("DW-2.4 numbers and booleans as strings", () => {
    test('{"frames":"30","gpu":"false"} is accepted and behaves like the typed values', async () => {
        const t = fakeToolbox();
        const r = await t.toolbox.call("scenario_run", { src: "ok.zip", frames: "30", gpu: "false", shots: ["0", "5"] });
        assert.equal(r.isError, undefined);
        assert.equal(parse(r).shots.length, 2);
        assert.equal(t.sessions[0].opts.gpu, false);
        assert.equal(t.sessions[0].calls.filter(c => c[0] === "frames").reduce((n, c) => n + c[1], 0), 29);
        const open = await t.toolbox.call("scenario_open", { src: "ok.zip", gpu: "TRUE" });
        assert.equal(open.isError, undefined);
        assert.equal(t.sessions.at(-1).opts.gpu, true);
        assert.equal(parse(await t.toolbox.call("wait_frames", { n: "2" })).waited, 2);
        assert.equal(parse(await t.toolbox.call("logs", { sinceSeq: "0", limit: "5", includeStack: "true" })).nextSeq, 2);
    });
    test("anything that is not wholly a number or boolean is bad-input naming the field and expected type", async () => {
        const t = fakeToolbox();
        const bad = [
            [{ src: "ok.zip", frames: "30x" }, /frames: expected an integer 1\.\.1000, got "30x"/],
            [{ src: "ok.zip", frames: "60abc" }, /frames/],
            [{ src: "ok.zip", frames: "" }, /frames/],
            [{ src: "ok.zip", frames: " 30" }, /frames/],
            [{ src: "ok.zip", frames: "0x10" }, /frames/],
            [{ src: "ok.zip", frames: "1e2" }, /frames/],
            [{ src: "ok.zip", frames: "30.5" }, /frames: expected an integer|frames/],
            [{ src: "ok.zip", frames: "0" }, /frames/],
            [{ src: "ok.zip", gpu: "maybe" }, /gpu: expected true or false, got "maybe"/],
            [{ src: "ok.zip", gpu: "1" }, /gpu/],
            [{ src: "ok.zip", shots: ["0", "x"] }, /shots/],
            [{ src: "ok.zip", frames: null }, /frames/],
        ];
        for (const [args, pattern] of bad) {
            const r = await t.toolbox.call("scenario_run", args);
            assert.equal(r.isError, true, JSON.stringify(args));
            assert.equal(parse(r).code, "bad-input", JSON.stringify(args));
            assert.match(parse(r).message, pattern, JSON.stringify(args));
        }
        assert.equal(t.sessions.length, 0, "no browser was started");
    });
    test("unknown keys and a __proto__ key are still refused", async () => {
        const t = fakeToolbox();
        assert.equal(parse(await t.toolbox.call("scenario_build", { src: "ok.zip", extra: "1" })).code, "bad-input");
        const polluted = JSON.parse('{"src":"ok.zip","__proto__":{"frames":5}}');
        assert.equal(parse(await t.toolbox.call("scenario_build", polluted)).code, "bad-input");
        assert.equal({}.frames, undefined);
    });
    test("the published JSON schema still says integer and boolean", () => {
        const { toolbox } = fakeToolbox();
        const props = toolbox.tools.find(x => x.name === "scenario_run").inputSchema.properties;
        assert.equal(props.frames.type, "integer");
        assert.equal(props.gpu.type, "boolean");
    });
});

describe("DW-2.3 logs", () => {
    const entry = (seq, level, message, stack = "at x (blob:http://127.0.0.1/abc:1:1)") => ({ seq, frame: 0, time: 0, level, message, stack });
    const sample = [entry(1, "log", "tick"), entry(2, "log", "tick"), entry(3, "log", "tick"), entry(4, "warn", "Careful"), entry(5, "error", "boom"), entry(6, "exception", "Thrown"), entry(7, "info", "tick")];
    const open = async () => {
        const t = fakeToolbox({}, { answers: { logs: { ok: true, value: { entries: sample, nextSeq: 8, dropped: 0 } } } });
        await t.toolbox.call("scenario_open", { src: "ok.zip" });
        return t.toolbox;
    };

    test("default: no stack on non-errors, consecutive repeats folded with count, errors keep their stack", async () => {
        const out = parse(await (await open()).call("logs", {}));
        assert.deepEqual(out.entries.map(e => [e.level, e.message, e.count]), [["log", "tick", 3], ["warn", "Careful", undefined], ["error", "boom", undefined], ["exception", "Thrown", undefined], ["info", "tick", undefined]]);
        assert.deepEqual(out.entries.map(e => "stack" in e), [false, false, true, true, false]);
        assert.equal(out.nextSeq, 8);
    });
    test("types and filter narrow the entries (filter is a case-insensitive substring)", async () => {
        const toolbox = await open();
        assert.deepEqual(parse(await toolbox.call("logs", { types: ["error", "exception"] })).entries.map(e => e.message), ["boom", "Thrown"]);
        assert.deepEqual(parse(await toolbox.call("logs", { filter: "CAREFUL" })).entries.map(e => e.message), ["Careful"]);
        assert.deepEqual(parse(await toolbox.call("logs", { types: ["log"], filter: "boom" })).entries, []);
    });
    test("includeStack keeps the stack on every entry", async () => {
        const out = parse(await (await open()).call("logs", { includeStack: true }));
        assert.ok(out.entries.every(e => typeof e.stack === "string"));
    });
    test('detail "full" is every entry as logged, stacks included, nothing folded', async () => {
        const out = parse(await (await open()).call("logs", { detail: "full" }));
        assert.deepEqual(out.entries, sample);
    });
    test("limit keeps the last entries after folding and reports how many were cut", async () => {
        const toolbox = await open();
        const out = parse(await toolbox.call("logs", { limit: 2 }));
        assert.deepEqual(out.entries.map(e => e.message), ["Thrown", "tick"]);
        assert.equal(out.truncated, 3);
        const full = parse(await toolbox.call("logs", { detail: "full", limit: 2 }));
        assert.equal(full.entries.length, 2);
        assert.equal(full.truncated, 5);
    });
    test("bad logs arguments are bad-input", async () => {
        const toolbox = await open();
        for (const args of [{ types: ["debug"] }, { types: [] }, { filter: "" }, { detail: "x" }, { includeStack: "maybe" }]) {
            assert.equal(parse(await toolbox.call("logs", args)).code, "bad-input", JSON.stringify(args));
        }
    });
});

describe("DW-2.1 wetools exit codes and batch", () => {
    const run = async (argv, toolbox, stdin) => {
        const io = captureIo();
        const code = await wetools(argv, { ...io, stdin: stdin ?? new PassThrough().end(), createToolboxFn: () => toolbox });
        return { code, rows: io.out.join("").trim().split("\n") };
    };

    test("scenario_run exits 1 on status error and timeout, 0 on ok", async () => {
        const broken = fakeToolbox({}, { loadResult: { ok: false, code: "load-error", message: "boom", stack: "s" } }).toolbox;
        const errored = await run(["scenario_run", '{"src":"ok.zip"}'], broken);
        assert.equal(JSON.parse(errored.rows.join("\n")).status, "error");
        assert.equal(errored.code, 1);
        const stuck = fakeToolbox({}, { loadResult: { ok: false, code: "timeout", message: "slow" } }).toolbox;
        assert.equal((await run(["scenario_run", '{"src":"ok.zip"}'], stuck)).code, 1);
        assert.equal((await run(["scenario_run", '{"src":"ok.zip","frames":2}'], fakeToolbox().toolbox)).code, 0);
    });
    test("scenario_open load-failed and scenario_build build-failed also exit 1; ok exits 0", async () => {
        const failing = fakeToolbox({}, { loadResult: { ok: false, code: "load-error", message: "boom" } }).toolbox;
        assert.equal((await run(["scenario_open", '{"src":"ok.zip"}'], failing)).code, 1);
        assert.equal((await run(["scenario_open", '{"src":"ok.zip"}'], fakeToolbox().toolbox)).code, 0);
        const { env } = fakeCreator();
        const t = fakeToolbox({ env });
        writeFileSync(join(t.root, "folder", "fail"), "a.ts(1,1): error TS2307: x");
        assert.equal((await run(["scenario_build", '{"src":"folder"}'], t.toolbox)).code, 1);
    });
    test("batch rows carry format:text results as plain strings and keep later rows; the single call prints the text", async () => {
        const open = { tool: "scenario_open", args: { src: "ok.zip" } };
        const requests = [open, { tool: "query", args: { format: "text" } }, { tool: "scene_tree", args: { format: "text" } }, { tool: "memory" }];
        const out = await run(["batch"], fakeToolbox().toolbox, lines(...requests));
        const rows = out.rows.map(r => JSON.parse(r));
        assert.equal(out.code, 0);
        assert.deepEqual(rows.map(r => r.tool), ["scenario_open", "query", "scene_tree", "memory"]);
        assert.equal(typeof rows[1].result, "string");
        assert.equal(typeof rows[2].result, "string");
        assert.equal(typeof rows[3].result, "object");
        const t = fakeToolbox().toolbox;
        const direct = await t.call("query", { format: "text" });
        const single = await run(["query", '{"format":"text"}'], t);
        assert.equal(single.rows.join("\n"), direct.content[0].text);
    });
    test("batch keeps JSON-looking format:text results as strings, then parses a normal row", async () => {
        const texts = { 1: "[1]", 2: "{}", 3: "123", 4: "" };
        const toolbox = { close() {}, call: async (_name, args) => ({ content: [{ type: "text", text: args.format === "text" ? texts[args.n] : '{"a":1}' }] }) };
        const requests = [1, 2, 3, 4].map(n => ({ tool: "query", args: { format: "text", n } })).concat({ tool: "memory", args: {} });
        const out = await run(["batch"], toolbox, lines(...requests));
        const results = out.rows.map(r => JSON.parse(r).result);
        assert.deepEqual(results, ["[1]", "{}", "123", "", { a: 1 }]);
    });
    test("batch stops after the first failing call unless --keep-going", async () => {
        const requests = [{ tool: "scenario_open", args: { src: "ok.zip" } }, { tool: "inspect", args: { id: "" } }, { tool: "memory" }];
        const stopped = await run(["batch"], fakeToolbox().toolbox, lines(...requests));
        assert.deepEqual(stopped.rows.map(r => JSON.parse(r).tool), ["scenario_open", "inspect"]);
        assert.equal(stopped.code, 1);
        const kept = await run(["batch", "--keep-going"], fakeToolbox().toolbox, lines(...requests));
        assert.deepEqual(kept.rows.map(r => JSON.parse(r).tool), ["scenario_open", "inspect", "memory"]);
        assert.equal(kept.code, 1);
    });
    test("batch stops on a scenario_run whose status is not ok; a clean batch exits 0", async () => {
        const broken = fakeToolbox({}, { loadResult: { ok: false, code: "load-error", message: "boom" } }).toolbox;
        const out = await run(["batch"], broken, lines({ tool: "scenario_run", args: { src: "ok.zip" } }, { tool: "memory" }));
        assert.equal(out.rows.length, 1);
        assert.equal(out.code, 1);
        const clean = await run(["batch"], fakeToolbox().toolbox, lines({ tool: "scenario_open", args: { src: "ok.zip" } }, { tool: "memory" }));
        assert.equal(clean.rows.length, 2);
        assert.equal(clean.code, 0);
    });
});

describe("DW-2.6 gpu, shot names and path wording", () => {
    test("scenario_run takes gpu: a change restarts the browser, omitting it keeps the open session's setting", async () => {
        const t = fakeToolbox();
        await t.toolbox.call("scenario_run", { src: "ok.zip", gpu: true });
        await t.toolbox.call("scenario_run", { src: "ok.zip" });
        assert.equal(t.sessions.length, 1, "kept the gpu session");
        await t.toolbox.call("scenario_run", { src: "ok.zip", gpu: false });
        assert.equal(t.sessions.length, 2);
        assert.deepEqual(t.sessions.map(s => s.opts.gpu), [true, false]);
        assert.equal(t.sessions[0].closed, 1);
    });
    test("shot files are named <scenario>-shot-<i>.png", async () => {
        const t = fakeToolbox();
        const report = parse(await t.toolbox.call("scenario_run", { src: "ok.zip", frames: 3, shots: [0, 2] }));
        assert.deepEqual(report.shots.map(f => f.split(/[\\/]/).at(-1)), ["ok-shot-0.png", "ok-shot-2.png"]);
        await t.toolbox.close();
    });
    test("scenarioName: folder, zip, URL, trailing slash and hostile names", () => {
        assert.equal(scenarioName("E:\\x\\solar-system"), "solar-system");
        assert.equal(scenarioName("a/b/Kepler.ZIP"), "Kepler");
        assert.equal(scenarioName("https://h.example/p/demo.zip?token=1"), "demo");
        assert.equal(scenarioName("scenarios/kepler/"), "kepler");
        assert.equal(scenarioName(".."), "scenario");
        assert.equal(scenarioName("a b$c"), "a_b_c");
        assert.equal(scenarioName("https://h.example/"), "scenario");
    });
    test("the CLI names its shots after the scenario (checked in the source, the browser tests run it for real)", () => {
        assert.match(readFileSync(join(ROOT, "src", "cli.mjs"), "utf8"), /name: scenarioName\(opts\.src\)/);
    });
    test("a relative src outside the roots says relative paths start at the first root; an absolute one does not", async () => {
        const t = fakeToolbox();
        const relative = parse(await t.toolbox.call("scenario_build", { src: "../outside/secret.zip" }));
        assert.equal(relative.code, "bad-input");
        assert.match(relative.message, /Relative paths start at the first root/);
        assert.ok(relative.message.includes(t.root));
        const absolute = parse(await t.toolbox.call("scenario_build", { src: join(t.outside, "secret.zip") }));
        assert.equal(absolute.code, "bad-input");
        assert.doesNotMatch(absolute.message, /Relative paths/);
        assert.match(t.toolbox.tools.find(x => x.name === "scenario_open").inputSchema.properties.src.description, /first allowed root/);
    });
});

describe("DW-2.7 dependencies", () => {
    test("package.json dependencies are the two runtime ones, nothing else", () => {
        const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
        assert.deepEqual(pkg.dependencies, { "@modelcontextprotocol/sdk": "1.32.2", zod: "4.6.7" });
        assert.equal(pkg.devDependencies, undefined);
        assert.equal(pkg.optionalDependencies, undefined);
        assert.equal(pkg.peerDependencies, undefined);
    });
});

describe("wetools exit codes of failing gate verdicts", () => {
    const stub = data => ({ tools: [], call: async () => ({ content: [{ type: "text", text: JSON.stringify(data) }] }), close: async () => {} });
    const exit = async (tool, data) => wetools([tool, "{}"], { ...captureIo(), stdin: new PassThrough().end(), createToolboxFn: () => stub(data) });
    const cases = [
        ["replay", { status: "pass" }, { status: "diverged" }],
        ["perf_check", { status: "pass" }, { status: "fail" }],
        ["screenshot_compare", { status: "pass" }, { status: "fail" }],
        ["scenario_test", { status: "pass" }, { status: "fail" }],
        ["scenario_test", { status: "pass" }, { status: "build-failed" }],
        ["scenario_lint", { findings: [{ severity: "warn" }] }, { findings: [{ severity: "warn" }, { severity: "error" }] }],
    ];
    for (const [tool, good, bad] of cases) {
        test(`${tool} exits 0 on ${JSON.stringify(good).slice(0, 30)} and 1 on ${JSON.stringify(bad).slice(0, 30)}`, async () => {
            assert.equal(await exit(tool, good), 0);
            assert.equal(await exit(tool, bad), 1);
        });
    }
    test("a failing gate in wetools batch makes the exit 1 and stops the batch", async () => {
        const io = captureIo();
        const code = await wetools(["batch"], { ...io, stdin: lines({ tool: "perf_check", args: {} }, { tool: "replay", args: {} }), createToolboxFn: () => stub({ status: "fail" }) });
        assert.equal(code, 1);
        assert.equal(io.out.join("").trim().split(String.fromCharCode(10)).length, 1);
    });
});
