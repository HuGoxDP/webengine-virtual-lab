// Browser-free tests: report mapping, argument parsing, Playwright lookup, source reading, the static server.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { parseCli, main } from "../src/cli.mjs";
import { candidateDirs, loadPlaywright } from "../src/playwright.mjs";
import { buildReport, compactLogs, compactTree, errorEntry, exitCodeFor, failureBody } from "../src/report.mjs";
import { startServer } from "../src/server.mjs";
import { AgentError, asAgentError, readSource } from "../src/source.mjs";
import { FIXTURES, captureIo, tempDir, writeFixture } from "./helpers.mjs";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const entry = (level, message, extra = {}) => ({ seq: 1, frame: 0, time: 0, level, message, ...extra });
const get = (port, path, headers = {}) => new Promise((ok, bad) => {
    http.get({ host: "127.0.0.1", port, path, headers }, res => {
        const chunks = [];
        res.on("data", c => chunks.push(c));
        res.on("end", () => ok({ status: res.statusCode, type: res.headers["content-type"], body: Buffer.concat(chunks) }));
    }).on("error", bad);
});

describe("report", () => {
    test("DW-4.3 a throwing awake becomes status error with its stack in errors, exit 1", () => {
        const load = { ok: false, code: "load-error", message: "boom from awake", stack: "Error: boom from awake\n    at awake" };
        const report = buildReport({ load });
        assert.equal(report.status, "error");
        assert.equal(report.errors[0].stack, load.stack);
        assert.equal(exitCodeFor(report), 1);
    });

    test("DW-4.4 a load timeout is status timeout, exit 1, and keeps the logs so far", () => {
        const logs = [entry("log", "started")];
        const report = buildReport({ load: { ok: false, code: "timeout", message: "late" }, logs });
        assert.equal(report.status, "timeout");
        assert.deepEqual(report.logs, logs);
        assert.deepEqual(report.errors, []);
        assert.equal(exitCodeFor(report), 1);
    });

    test("a later frames timeout is status timeout even when the load was fine", () => {
        assert.equal(buildReport({ load: { ok: true, value: {} }, timedOut: true }).status, "timeout");
    });

    test("clean run is ok / exit 0; warnings are not errors; error and exception logs are", () => {
        const ok = buildReport({ load: { ok: true, value: {} }, logs: [entry("warn", "careful"), entry("log", "hi")] });
        assert.equal(ok.status, "ok");
        assert.equal(exitCodeFor(ok), 0);
        const bad = buildReport({ logs: [entry("error", "a"), entry("exception", "b"), entry("info", "c")] });
        assert.deepEqual(bad.errors.map(e => e.message), ["a", "b"]);
        assert.equal(bad.status, "error");
    });

    test("a load error the engine also logged is reported once, with the throw's own stack; the log keeps its copy", () => {
        const logged = entry("error", "[Scenario] Failed to run: Error: boom from awake", { stack: "at logger" });
        const report = buildReport({ load: { ok: false, code: "load-error", message: "boom from awake", stack: "Error: boom from awake\n at awake" }, logs: [logged] });
        assert.equal(report.errors.length, 1);
        assert.match(report.errors[0].stack, /^Error: boom/);
        assert.equal(report.logs.length, 1);
    });

    test("unreadable bridge data comes out empty and the shape is stable", () => {
        const report = buildReport({});
        assert.deepEqual([report.tool, report.version, report.tree, report.memory, report.build, report.shots], ["scenario-run", 1, [], {}, {}, []]);
        assert.deepEqual(Object.keys(report.timings), ["launchMs", "loadMs", "firstFrameMs"]);
    });

    test("failureBody carries only tool, version, status and errors", () => {
        const body = failureBody("no such file");
        assert.deepEqual(Object.keys(body), ["tool", "version", "status", "errors"]);
        assert.equal(body.errors[0].message, "no such file");
        assert.equal(errorEntry("m", "s").stack, "s");
        assert.equal("stack" in errorEntry("m"), false);
    });
});

describe("cli arguments", () => {
    test("defaults and a full flag set", () => {
        assert.deepEqual(parseCli(["k"]), { src: "k", frames: 60, shots: [], json: undefined, timeoutMs: 60000, gpu: false, detail: "compact" });
        const full = parseCli(["k", "--frames", "120", "--shots", "119,0,0", "--json", "r.json", "--timeout", "5000", "--gpu"]);
        assert.deepEqual([full.frames, full.shots, full.json, full.timeoutMs, full.gpu], [120, [0, 119], "r.json", 5000, true]);
    });

    test("a path with shell metacharacters stays one literal argument", () => {
        const weird = "a b;&$(touch x) `y`|z";
        assert.equal(parseCli([weird]).src, weird);
    });

    test("bad input is refused: no/many sources, non-numbers, shots outside the frames, unknown flags", () => {
        for (const argv of [[], ["a", "b"], ["a", "--frames", "x"], ["a", "--frames", "0"], ["a", "--frames", "10", "--shots", "10"],
            ["a", "--shots", "-1"], ["a", "--timeout", "5"], ["a", "--nope"], ["a", "--frames"]]) {
            assert.throws(() => parseCli(argv), undefined, argv.join(" "));
        }
    });

    test("main exits 2 on bad arguments with usage on stderr, 0 on --help, without any browser", async () => {
        const bad = captureIo();
        assert.equal(await main(["--frames", "x"], bad), 2);
        assert.match(bad.err.join(""), /usage: scenario-run/);
        const help = captureIo();
        assert.equal(await main(["--help"], help), 0);
        assert.match(help.out.join(""), /exit: 0 clean/);
    });
});

describe("playwright lookup", () => {
    test("PLAYWRIGHT_E2E_DIR comes first, then every ancestor, both layouts", () => {
        const dirs = candidateDirs(join("a", "b"), { PLAYWRIGHT_E2E_DIR: "x" });
        assert.equal(dirs[0], resolve("x"));
        assert.ok(dirs.includes(join(resolve("a", "b"), "virtual-lab/e2e")));
        assert.ok(dirs.includes(join(resolve("a"), "testv/virtual-lab/e2e")));
    });

    test("missing Playwright throws a message naming what was tried and how to fix it", () => {
        assert.throws(() => loadPlaywright(tempDir(), {}), /Playwright not found[\s\S]*virtual-lab\/e2e[\s\S]*PLAYWRIGHT_E2E_DIR/);
    });
});

describe("source", () => {
    test("DW-4.4 a missing path is not-found; empty and NUL paths are refused", async () => {
        for (const src of [join(tempDir(), "nope"), "", "a\0b", undefined]) {
            await assert.rejects(readSource(src), e => e instanceof AgentError && e.code === "not-found");
        }
    });

    test("a ZIP path is read as it is, and the kind says so", async () => {
        const path = writeFixture("ok");
        const read = await readSource(path);
        assert.equal(read.kind, "zip");
        assert.deepEqual(read.zip, readFileSync(path));
    });

    test("a ZIP file name with shell metacharacters is read literally, nothing is executed", async () => {
        const path = writeFixture("ok", "we ird;&$(touch pwned) `x`.zip");
        assert.equal((await readSource(path)).kind, "zip");
        assert.equal(existsSync(join(resolve(path, ".."), "pwned")), false);
    });

    test("a folder is packed by ScenarioCreator with an argv array, metacharacters intact", async () => {
        const creator = tempDir();
        writeFileSync(join(creator, "build-package.mjs"),
            `import { writeFileSync } from "node:fs"; const a = process.argv.slice(2);
             writeFileSync(a[a.indexOf("--out") + 1], "ZIPBYTES"); writeFileSync("argv.json", JSON.stringify(a));`);
        const folder = join(tempDir(), "my scenario;&$(x)");
        mkdirSync(folder);
        const read = await readSource(folder, { env: { WETOOLS_SCENARIO_CREATOR: creator }, engineTypes: join(creator, "missing.d.ts") });
        assert.equal(read.kind, "folder");
        assert.equal(read.zip.toString(), "ZIPBYTES");
        const argv = JSON.parse(readFileSync(join(creator, "argv.json"), "utf8"));
        assert.equal(argv[argv.indexOf("--dir") + 1], folder);
        assert.equal(argv.includes("--engine-types"), false);
    });

    test("engine typings are handed to the packer when they exist", async () => {
        const creator = tempDir();
        writeFileSync(join(creator, "build-package.mjs"),
            `import { writeFileSync } from "node:fs"; const a = process.argv.slice(2);
             writeFileSync(a[a.indexOf("--out") + 1], "Z"); writeFileSync("argv.json", JSON.stringify(a));`);
        const types = join(creator, "T.d.ts");
        writeFileSync(types, "");
        const folder = tempDir();
        await readSource(folder, { env: { WETOOLS_SCENARIO_CREATOR: creator }, engineTypes: types });
        const argv = JSON.parse(readFileSync(join(creator, "argv.json"), "utf8"));
        assert.equal(argv[argv.indexOf("--engine-types") + 1], types);
    });

    test("a packer failure is a build-failed carrying its output; a missing packer is launch-failed", async () => {
        const creator = tempDir();
        writeFileSync(join(creator, "build-package.mjs"), `console.error("TS2305 no such member"); process.exit(1);`);
        await assert.rejects(readSource(tempDir(), { env: { WETOOLS_SCENARIO_CREATOR: creator } }),
            e => e.code === "build-failed" && /TS2305/.test(e.message));
        await assert.rejects(readSource(tempDir(), { env: { WETOOLS_SCENARIO_CREATOR: join(tempDir(), "none") } }),
            e => e.code === "launch-failed" && /WETOOLS_SCENARIO_CREATOR/.test(e.message));
    });

    test("an http URL is fetched; an error status or an unreachable host is not-found; other schemes are paths", async () => {
        const zip = FIXTURES.ok();
        const server = http.createServer((req, res) => (req.url === "/a.zip" ? res.end(zip) : res.writeHead(404).end()));
        await new Promise(ok => server.listen(0, "127.0.0.1", ok));
        const base = `http://127.0.0.1:${server.address().port}`;
        try {
            const read = await readSource(`${base}/a.zip`);
            assert.equal(read.kind, "url");
            assert.deepEqual(read.zip, zip);
            await assert.rejects(readSource(`${base}/missing.zip`), e => e.code === "not-found" && /404/.test(e.message));
        } finally {
            server.closeAllConnections();
            server.close();
        }
        await assert.rejects(readSource("http://127.0.0.1:1/x.zip", { timeoutMs: 3000 }), e => e.code === "not-found");
        await assert.rejects(readSource("file:///etc/passwd"), e => e.code === "not-found");
    });
});

describe("static server", () => {
    const engineFile = join(ROOT, "tests", "helpers.mjs");

    test("DW-4.6 it listens on 127.0.0.1 only, and serves the host page, engine and scenario", async () => {
        const server = await startServer({ engineFile });
        try {
            assert.match(server.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
            const port = Number(new URL(server.origin).port);
            const page = await get(port, "/", { host: `127.0.0.1:${port}` });
            assert.equal(page.status, 200);
            assert.match(page.body.toString(), /RuntimeBridge\.enable\(\);\s*Debug\.capture\.start\(\)/);
            assert.match(page.body.toString(), /"WebEngineTS":"\/engine\.js"/);
            assert.equal((await get(port, "/engine.js", { host: `127.0.0.1:${port}` })).type, "text/javascript");
            server.setZip(Buffer.from("PK-bytes"));
            const zip = await get(port, "/scenario.zip?x=1", { host: `127.0.0.1:${port}` });
            assert.equal(zip.body.toString(), "PK-bytes");
        } finally {
            await server.close();
        }
    });

    test("unknown paths are 404, a foreign Host header is 403, and other verbs are refused", async () => {
        const server = await startServer({ engineFile });
        try {
            const port = Number(new URL(server.origin).port);
            assert.equal((await get(port, "/etc/passwd", { host: `127.0.0.1:${port}` })).status, 404);
            assert.equal((await get(port, "/", { host: "evil.example" })).status, 403);
            const status = await new Promise(ok => http.request({ host: "127.0.0.1", port, method: "POST", path: "/", headers: { host: `127.0.0.1:${port}` } }, r => { r.resume(); ok(r.statusCode); }).end());
            assert.equal(status, 404);
        } finally {
            await server.close();
        }
    });

    test("DW-4.6 nothing in src listens except the static server, and that binds 127.0.0.1", () => {
        const listens = readdirSync(join(ROOT, "src")).filter(f => f.endsWith(".mjs"))
            .flatMap(f => [...readFileSync(join(ROOT, "src", f), "utf8").matchAll(/\.listen\(([^)]*)\)/g)].map(m => [f, m[1]]));
        assert.deepEqual(listens.map(([f]) => f), ["server.mjs"]);
        assert.match(listens[0][1], /"127\.0\.0\.1"/);
    });
});

describe("timeouts that Playwright raises", () => {
    const timeoutError = Object.assign(new Error("page.screenshot: Timeout 1500ms exceeded."), { name: "TimeoutError" });

    /** A browser-less Session: the bridge answers like a page that kept its logs. */
    const fakeSession = overrides => ({
        timings: { launchMs: 5, loadMs: 6, firstFrameMs: 7 },
        load: async () => ({ ok: true, value: { name: "F", source: "zip", scripts: 1, loadMs: 6 } }),
        frames: async () => {},
        screenshot: async () => Buffer.from("png"),
        bridge: async method => ({ ok: true, value: method === "logs" ? { entries: [entry("log", "so far")] } : method === "tree" ? [{ id: "Cube" }] : {} }),
        close: async () => {},
        ...overrides,
    });
    const runWith = async (argv, createSession) => {
        const json = join(tempDir(), "r.json");
        const io = { ...captureIo(), createSession };
        const code = await main([...argv, "--json", json], io);
        return { code, report: JSON.parse(readFileSync(json, "utf8")), err: io.err.join("") };
    };

    test("asAgentError turns a TimeoutError into code timeout and leaves everything else alone", () => {
        const mapped = asAgentError(timeoutError);
        assert.ok(mapped instanceof AgentError);
        assert.equal(mapped.code, "timeout");
        assert.equal(mapped.cause, timeoutError);
        const own = new AgentError("not-found", "x");
        assert.equal(asAgentError(own), own);
        const other = new Error("nope");
        assert.equal(asAgentError(other), other);
        assert.equal(asAgentError(undefined), undefined);
    });

    test("a timeout during screenshot is status timeout, exit 1, with the logs so far", async () => {
        const r = await runWith(["k", "--frames", "5", "--shots", "0"], async () => fakeSession({ screenshot: async () => { throw asAgentError(timeoutError); } }));
        assert.equal(r.code, 1, r.err);
        assert.equal(r.report.status, "timeout");
        assert.equal(r.report.logs[0].message, "so far");
        assert.equal(r.report.tree[0].id, "Cube");
        assert.deepEqual(r.report.shots, []);
    });

    test("a raw Playwright TimeoutError out of a session call is mapped by the CLI too", async () => {
        const r = await runWith(["k", "--frames", "5", "--shots", "0"], async () => fakeSession({ screenshot: async () => { throw timeoutError; } }));
        assert.equal(r.code, 1);
        assert.equal(r.report.status, "timeout");
    });

    test("a timeout while launching is status timeout, exit 1, not a tool failure", async () => {
        const r = await runWith(["k"], async () => { throw new AgentError("timeout", "page did not become ready"); });
        assert.equal(r.code, 1);
        assert.equal(r.report.status, "timeout");
    });

    test("other session errors are still tool failures (exit 2) and the session is closed", async () => {
        let closed = false;
        const r = await runWith(["k", "--shots", "0"], async () => fakeSession({ screenshot: async () => { throw new Error("disk full"); }, close: async () => { closed = true; } }));
        assert.equal(r.code, 2);
        assert.equal(closed, true);
        assert.match(r.err, /disk full/);
    });

    test("a clean fake session is exit 0 with its shots written", async () => {
        const r = await runWith(["k", "--frames", "3", "--shots", "0,2"], async () => fakeSession());
        assert.equal(r.code, 0, r.err);
        assert.equal(r.report.shots.length, 2);
    });
});

describe("compact report", () => {
    const node = (name, children = []) => ({ id: name, name, children });
    test("compactLogs drops stacks except errors, folds duplicates, caps entries", () => {
        const logs = [entry("log", "a", { stack: "s" }), entry("log", "a", { stack: "s" }), entry("error", "e", { stack: "es" }), entry("warn", "w", { stack: "s" })];
        const { entries, truncated } = compactLogs(logs, 2);
        assert.equal(truncated, 1);
        assert.deepEqual(entries.map(e => e.message), ["e", "w"]);
        assert.equal(entries[0].stack, "es");
        assert.equal("stack" in entries[1], false);
        assert.equal(compactLogs(logs).entries[0].count, 2);
    });
    test("compactTree cuts depth and width and counts what it dropped", () => {
        const tree = [node("r", [node("a", [node("deep")]), node("b"), node("c")])];
        const out = compactTree(tree, 2, 2);
        assert.equal(out[0].children.length, 2);
        assert.equal(out[0].truncatedChildren, 1);
        assert.equal(out[0].children[0].truncatedChildren, 1);
        assert.equal("children" in out[0].children[0], false);
    });
    test("buildReport is compact by default and exact with detail full", () => {
        const logs = [entry("log", "a", { stack: "s" }), entry("log", "a", { stack: "s" })];
        assert.equal(buildReport({ logs }).logs.length, 1);
        assert.deepEqual(buildReport({ logs, detail: "full" }).logs, logs);
    });
    test("--full parses to detail full", () => {
        assert.equal(parseCli(["x"]).detail, "compact");
        assert.equal(parseCli(["x", "--full"]).detail, "full");
    });
});
