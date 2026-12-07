// Real-browser tests. Skipped when WETOOLS_BROWSER=0.
// Kepler tests need a ScenarioCreator checkout (WETOOLS_SCENARIO_CREATOR or the sibling folder) and skip without one.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { main } from "../src/cli.mjs";
import { createSession } from "../src/session.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { scenarioCreatorDir } from "../src/source.mjs";
import { NO_BROWSER, captureIo, tempDir, writeFixture } from "./helpers.mjs";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const KEPLER = join(scenarioCreatorDir(), "Scenarios", "Kepler");
const packer = join(scenarioCreatorDir(), "build-package.mjs");
const NO_KEPLER = !existsSync(join(KEPLER, "scripts")) ? "no ScenarioCreator/Scenarios/Kepler"
    : !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--engine-types"') ? "ScenarioCreator lacks build-package --dir/--out" : false;
// Wall-clock bounds are the timeout plus stated allowances, never a tight number: a loaded machine launches slower.
const LAUNCH_ALLOWANCE_MS = 30_000;
const CLEANUP_ALLOWANCE_MS = 15_000;
const within = timeoutMs => LAUNCH_ALLOWANCE_MS + timeoutMs + CLEANUP_ALLOWANCE_MS;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Runs the CLI in-process and returns its exit code, printed report and stderr. */
async function run(argv, env = {}) {
    const dir = tempDir();
    const json = join(dir, "r.json");
    const io = captureIo(env);
    const started = Date.now();
    const code = await main([...argv, "--json", json], io);
    return { code, ms: Date.now() - started, dir, json, report: existsSync(json) ? JSON.parse(readFileSync(json, "utf8")) : null, err: io.err.join("") };
}

describe("session", { skip: NO_BROWSER }, () => {
    test("load, frames, bridge and screenshot work end to end; only 127.0.0.1 is ever listened on", async () => {
        const listens = [];
        const original = net.Server.prototype.listen;
        net.Server.prototype.listen = function (...args) { listens.push(args); return original.apply(this, args); };
        const session = await createSession({ timeoutMs: 30000 });
        try {
            const loaded = await session.load(writeFixture("ok"));
            assert.equal(loaded.ok, true, JSON.stringify(loaded));
            assert.deepEqual([loaded.value.name, loaded.value.source, loaded.value.scripts], ["Fixture", "zip", 1]);
            assert.ok(session.timings.firstFrameMs >= 0 && session.timings.launchMs > 0);

            await session.frames(5);
            const tree = await session.bridge("tree");
            assert.equal(tree.ok, true);
            assert.ok(tree.value.some(n => n.name === "Cube"), "the scene tree lists the cube");
            assert.equal((await session.bridge("build")).ok, true);
            assert.ok((await session.bridge("logs")).value.entries.some(e => e.message.includes("fixture ready")));
            assert.deepEqual((await session.screenshot()).subarray(0, 8), PNG);
            await assert.rejects(session.frames(-1), RangeError);
            await assert.rejects(session.bridge("eval"), TypeError);
        } finally {
            await session.close();
            await session.close();
            net.Server.prototype.listen = original;
        }
        assert.equal(listens.length, 1, "exactly one listening socket");
        assert.equal(listens[0][1], "127.0.0.1");
    });

    test("a second load replaces the first scenario", async () => {
        const session = await createSession({ timeoutMs: 30000 });
        try {
            assert.equal((await session.load(writeFixture("ok"))).ok, true);
            assert.equal((await session.load(writeFixture("logsError"))).ok, true);
            const logs = (await session.bridge("logs")).value.entries;
            assert.ok(logs.some(e => e.message.includes("fixture reported a problem")));
        } finally {
            await session.close();
        }
    });

    test("frames past the timeout reject with code timeout", async () => {
        const session = await createSession({ timeoutMs: 1500 });
        try {
            assert.equal((await session.load(writeFixture("ok"))).ok, true);
            await assert.rejects(session.frames(1_000_000), e => e.code === "timeout");
        } finally {
            await session.close();
        }
    });

    test("DW-4.4 load errors carry the codes not-found, no-manifest, load-error, timeout", async () => {
        // The limit also covers building a zip in a ScenarioCreator subprocess, which 4 s sometimes misses.
        const session = await createSession({ timeoutMs: 10_000 });
        try {
            assert.equal((await session.load(join(tempDir(), "gone.zip"))).code, "not-found");
            assert.equal((await session.load(writeFixture("noManifest"))).code, "no-manifest");
            const bad = await session.load(writeFixture("throwsInAwake"));
            assert.deepEqual([bad.ok, bad.code], [false, "load-error"]);
            assert.match(bad.stack, /boom from awake/);
            assert.equal((await session.load(writeFixture("neverLoads"))).code, "timeout");
        } finally {
            await session.close();
        }
    });

    test("missing engine bundle and missing browser are launch-failed with a hint", async () => {
        await assert.rejects(createSession({ enginePath: join(tempDir(), "nope.js") }), e => e.code === "launch-failed" && /release:local/.test(e.message));
        await assert.rejects(createSession({ timeoutMs: 5000, env: { ...process.env, WETOOLS_BROWSER_PATH: join(tempDir(), "no-browser.exe") } }),
            e => e.code === "launch-failed" && /WETOOLS_BROWSER_PATH/.test(e.message));
    });
});

describe("scenario-run", { skip: NO_BROWSER }, () => {
    test("DW-4.3 a scenario that throws in awake: exit 1, status error, the error and its stack in errors", async () => {
        const r = await run([writeFixture("throwsInAwake"), "--frames", "5", "--timeout", "20000"]);
        assert.equal(r.code, 1, r.err);
        assert.equal(r.report.status, "error");
        const found = r.report.errors.find(e => e.message.includes("boom from awake"));
        assert.ok(found, JSON.stringify(r.report.errors));
        assert.match(found.stack, /boom from awake/);
        assert.ok(r.report.build.version, "the build stamp is still read");
    });

    test("DW-4.4 a never-loading scenario times out within --timeout, with logs so far; exit 1", async () => {
        const r = await run([writeFixture("neverLoads"), "--timeout", "4000"]);
        assert.equal(r.code, 1, r.err);
        assert.equal(r.report.status, "timeout");
        assert.ok(Array.isArray(r.report.logs));
        assert.ok(r.ms < within(4000), `took ${r.ms} ms, allowed ${within(4000)}`);
    });

    test("DW-4.4 a missing path exits 2 with status and errors only", async () => {
        const r = await run([join(tempDir(), "missing.zip")]);
        assert.equal(r.code, 2);
        assert.deepEqual(Object.keys(r.report), ["tool", "version", "status", "errors"]);
        assert.match(r.report.errors[0].message, /no such file/);
        assert.match(r.err, /no such file/);
    });

    test("DW-4.6 a ZIP without a manifest: exit 1 with the engine's manifest error in errors", async () => {
        const r = await run([writeFixture("noManifest"), "--frames", "5", "--timeout", "20000"]);
        assert.equal(r.code, 1, r.err);
        assert.equal(r.report.status, "error");
        assert.ok(r.report.errors.some(e => /manifest\.json not found in ZIP archive/.test(e.message)), JSON.stringify(r.report.errors));
    });

    test("DW-4.6 a path with shell metacharacters is passed literally", async () => {
        const path = writeFixture("ok", "we ird;&$(touch pwned) `x`.zip");
        const r = await run([path, "--frames", "5", "--timeout", "30000"]);
        assert.equal(r.code, 0, r.err);
        assert.equal(existsSync(join(resolve(path, ".."), "pwned")), false);
        assert.equal(existsSync(join(process.cwd(), "pwned")), false);
    });

    test("a logged console.error makes the run status error (exit 1); warnings alone would not", async () => {
        const r = await run([writeFixture("logsError"), "--frames", "5", "--timeout", "30000"]);
        assert.equal(r.code, 1);
        assert.ok(r.report.errors.some(e => e.message.includes("fixture reported a problem")));
        assert.ok(r.report.tree.length > 0);
    });

    test("a run that outlasts --timeout while stepping frames reports timeout, exit 1, shots so far kept", async () => {
        const r = await run([writeFixture("ok"), "--frames", "100000", "--shots", "0", "--timeout", "2000"]);
        assert.equal(r.code, 1, r.err);
        assert.equal(r.report.status, "timeout");
        assert.equal(r.report.shots.length, 1);
    });

    test("a missing browser is exit 2 with an install hint", async () => {
        const r = await run([writeFixture("ok"), "--timeout", "5000"], { WETOOLS_BROWSER_PATH: join(tempDir(), "no-browser.exe") });
        assert.equal(r.code, 2);
        assert.match(r.err, /Install Microsoft Edge/);
    });

    test("DW-4.2 Kepler through the real bin: exit 0, build stamp, tree, memory and 2 PNGs", { skip: NO_KEPLER, timeout: 180000 }, () => {
        const dir = tempDir();
        const json = join(dir, "r.json");
        const done = spawnSync(process.execPath, [join(ROOT, "bin", "scenario-run.mjs"), KEPLER, "--frames", "120", "--shots", "0,119", "--json", json],
            { encoding: "utf8", env: process.env });
        assert.equal(done.status, 0, done.stderr);
        const report = JSON.parse(readFileSync(json, "utf8"));
        assert.equal(report.status, "ok");
        assert.ok(report.build.version && report.build.builtAt !== undefined, "build stamp");
        assert.ok(report.tree.length > 0);
        assert.ok(Object.keys(report.memory).length > 0);
        assert.equal(report.shots.length, 2);
        for (const shot of report.shots) {
            assert.deepEqual(readFileSync(shot).subarray(0, 8), PNG);
            assert.ok(readFileSync(shot).length > 5000, `${shot} is not a blank frame`);
        }
    });

    test("Kepler compact report is under 15 KB and --full keeps stacks", { skip: NO_KEPLER, timeout: 240000 }, async () => {
        const compact = await run([KEPLER, "--frames", "30"]);
        const full = await run([KEPLER, "--frames", "30", "--full"]);
        const size = readFileSync(compact.json).length;
        console.log(`kepler report bytes: compact ${size}, full ${readFileSync(full.json).length}`);
        assert.ok(size < 15_000, `compact report is ${size} bytes`);
        assert.ok(!compact.report.logs.some(l => l.level === "log" && l.stack), "no stacks on plain logs");
        if (full.report.logs.length) assert.ok(full.report.logs.some(l => l.stack), "full keeps stacks");
    });

    test("a folder input is packed and runs (Kepler, few frames)", { skip: NO_KEPLER, timeout: 120000 }, async () => {
        const r = await run([KEPLER, "--frames", "3", "--timeout", "60000"]);
        assert.equal(r.code, 0, r.err);
        assert.ok(r.report.timings.firstFrameMs >= 0);
    });
});

describe("query, refs and compact views on Kepler", { skip: NO_BROWSER || NO_KEPLER, timeout: 400000 }, () => {
    test("DW-4.1 to DW-4.4 the engine build has the bridge features; query, refs, @scenario and text views work", async () => {
        const toolbox = createToolbox({ roots: [dirname(KEPLER)], timeoutMs: 120000 });
        const call = async (name, args) => {
            const r = await toolbox.call(name, args);
            assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
            return r.content[0].text;
        };
        try {
            assert.equal(JSON.parse(await call("scenario_open", { src: KEPLER })).status, "open");
            await call("wait_frames", { n: 5 });

            const lines = JSON.parse(await call("query", { with: ["LineRenderer"] }));
            assert.equal(lines.count, 201, `LineRenderer hits ${lines.count}`);
            assert.ok(!lines.truncated);

            const sunText = await call("query", { name: "Star", match: "contains", format: "text" });
            const sun = JSON.parse(await call("query", { name: "Star", match: "contains" }));
            assert.ok(sun.count > 0, sunText);
            const got = JSON.parse(await call("inspect", { id: sun.hits[0].ref }));
            assert.equal(got.ref, sun.hits[0].ref);
            assert.equal(typeof got.activeInHierarchy, "boolean");
            assert.ok("parent" in got);
            assert.equal(got.world.position.length, 3);

            const scenario = JSON.parse(await call("inspect", { id: "@scenario" }));
            assert.equal(scenario.class, "OrbitalMechanics");
            assert.equal(typeof scenario.fields, "object", "Kepler keeps all its state in _private fields, which the bridge leaves out");

            const withFields = JSON.parse(await call("query", { name: "Star", match: "contains", fields: ["world.position"] }));
            assert.equal(withFields.hits[0].fields["world.position"].length, 3);

            const json = await call("scene_tree", { limit: 1000 });
            const text = await call("scene_tree", { limit: 1000, format: "text" });
            const paged = JSON.parse(json);
            assert.ok(text.length <= json.length * 0.4, `text ${text.length} vs json ${json.length}`);
            const seen = [];
            let cursor;
            do {
                const page = JSON.parse(await call("scene_tree", { limit: 150, ...(cursor ? { cursor } : {}) }));
                assert.equal(page.cursorReset, undefined);
                seen.push(...page.rows.map(r => r.ref));
                cursor = page.nextCursor;
            } while (cursor);
            assert.equal(new Set(seen).size, paged.total, "every row once");
            console.log(`MEASURE kepler tree json=${json.length} text=${text.length} ratio=${(text.length / json.length).toFixed(3)} rows=${paged.total} query(LineRenderer)=${(await call("query", { with: ["LineRenderer"] })).length}B text=${(await call("query", { with: ["LineRenderer"], format: "text" })).length}B`);
        } finally {
            await toolbox.close();
        }
    });

    test("DW-4.1 the Agent's engine is a new build and its bridge lists the query feature", async () => {
        const session = await createSession({ timeoutMs: 60000 });
        try {
            assert.equal((await session.load(writeFixture("ok"))).ok, true);
            const build = (await session.bridge("build")).value;
            assert.notEqual(build.version, "0.3.0-local.1796483862621");
            assert.ok((await session.bridge("features")).value.includes("query"));
            assert.equal((await session.bridge("query", { name: "Cube" })).value.length, 1);
        } finally {
            await session.close();
        }
    });
});
