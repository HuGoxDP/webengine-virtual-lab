// Real-browser tests of the MCP server and the toolbox. Skipped when WETOOLS_BROWSER=0.
// Kepler and the scenario-guide example need the sibling checkouts (see CLAUDE.md) and skip without them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { createSession } from "../src/session.mjs";
import { scenarioCreatorDir } from "../src/source.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { NO_BROWSER, tempDir } from "./helpers.mjs";
import { parse, workspace } from "./fakes.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKSPACE = dirname(ROOT);
const KEPLER = join(scenarioCreatorDir(), "Scenarios", "Kepler");
const packer = join(scenarioCreatorDir(), "build-package.mjs");
const NO_KEPLER = !existsSync(join(KEPLER, "scripts")) ? "no ScenarioCreator/Scenarios/Kepler"
    : !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--engine-types"') ? "ScenarioCreator lacks build-package --dir/--out" : false;
const AI_DOCS = [process.env.WETOOLS_API_JSON && dirname(process.env.WETOOLS_API_JSON),
    join(WORKSPACE, "WebEngineTS", ".claude", "worktrees", "ai-tooling-foundation", "docs", "ai"),
    join(WORKSPACE, "WebEngineTS", "docs", "ai")].find(dir => dir && existsSync(join(dir, "example-scenario", "scripts")));
const NO_GUIDE = NO_KEPLER || (AI_DOCS ? false : "no WebEngineTS/docs/ai/example-scenario");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Buffer.from([0xff, 0xd8, 0xff]);
const TIMEOUT_MS = 60000;

const textOf = result => JSON.parse(result.content[0].text);
const imageOf = result => Buffer.from(result.content.find(c => c.type === "image").data, "base64");

describe("DW-5.1 MCP client over stdio", { skip: NO_BROWSER || NO_KEPLER, timeout: 300000 }, () => {
    test("lists every tool and runs open, tree, inspect, logs, screenshot, close on Kepler", async () => {
        const transport = new StdioClientTransport({
            command: process.execPath,
            args: [join(ROOT, "bin", "webengine-mcp.mjs"), "--root", scenarioCreatorDir(), "--timeout", String(TIMEOUT_MS)],
            env: { ...process.env },
            stderr: "pipe",
        });
        const client = new Client({ name: "test-client", version: "0" });
        await client.connect(transport);
        try {
            const { tools } = await client.listTools();
            assert.deepEqual(tools.map(t => t.name), ["scenario_build", "scenario_open", "scenario_run", "scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "api_lookup", "get_guide", "report_gap", "batch", "session_close"]);

            const opened = textOf(await client.callTool({ name: "scenario_open", arguments: { src: KEPLER } }));
            assert.equal(opened.status, "open", JSON.stringify(opened));
            assert.equal(opened.source, "folder");
            assert.deepEqual(textOf(await client.callTool({ name: "wait_frames", arguments: { n: 5 } })), { waited: 5 });

            const tree = textOf(await client.callTool({ name: "scene_tree", arguments: { limit: 50 } }));
            assert.ok(tree.total > 0 && tree.rows.length > 0, JSON.stringify(tree).slice(0, 300));
            const inspected = await client.callTool({ name: "inspect", arguments: { id: tree.rows[0].id } });
            assert.equal(inspected.isError, undefined, inspected.content[0].text);
            assert.equal(textOf(inspected).name, tree.rows[0].name);

            const logs = textOf(await client.callTool({ name: "logs", arguments: {} }));
            assert.ok(Array.isArray(logs.entries) && logs.nextSeq >= 0);
            assert.deepEqual(textOf(await client.callTool({ name: "logs", arguments: { sinceSeq: logs.nextSeq } })).entries.filter(e => e.seq < logs.nextSeq), []);

            const shot = await client.callTool({ name: "screenshot", arguments: {} });
            assert.deepEqual(imageOf(shot).subarray(0, 8), PNG);
            assert.ok(imageOf(shot).length > 5000, "not a blank frame");
            assert.equal(shot.content.find(c => c.type === "image").mimeType, "image/png");
            assert.deepEqual(imageOf(await client.callTool({ name: "screenshot", arguments: { type: "jpeg" } })).subarray(0, 3), JPG);

            assert.ok(Object.keys(textOf(await client.callTool({ name: "memory", arguments: {} }))).length > 0);
            assert.deepEqual(textOf(await client.callTool({ name: "session_close", arguments: {} })), { closed: true });
            const after = await client.callTool({ name: "scene_tree", arguments: {} });
            assert.deepEqual([after.isError, textOf(after).code], [true, "no-session"]);
        } finally {
            await client.close();
        }
    });
});

describe("toolbox in a real browser", { skip: NO_BROWSER, timeout: 300000 }, () => {
    const make = (roots, over = {}) => createToolbox({ roots, timeoutMs: 30000, ...over });

    test("DW-5.6 scene_tree pages a large scene by cursor", async () => {
        const dir = tempDir();
        writeFileSync(join(dir, "many.zip"), (await import("./helpers.mjs")).FIXTURES.manyObjects());
        const toolbox = make([dir]);
        try {
            assert.equal(parse(await toolbox.call("scenario_open", { src: "many.zip" })).status, "open");
            await toolbox.call("wait_frames", { n: 2 });
            const ids = [];
            let cursor;
            let pages = 0;
            do {
                const page = parse(await toolbox.call("scene_tree", { limit: 100, ...(cursor ? { cursor } : {}) }));
                assert.ok(page.total >= 453, `total ${page.total}`);
                assert.ok(page.count <= 100);
                ids.push(...page.rows.map(r => r.id));
                cursor = page.nextCursor;
                pages++;
            } while (cursor);
            assert.ok(pages >= 5, `${pages} pages`);
            assert.equal(new Set(ids).size, ids.length, "no row repeats across pages");
            assert.ok(ids.includes("Holder") && ids.some(id => id.startsWith("Holder/Item449")));
        } finally {
            await toolbox.close();
        }
    });

    test("a load error is reported by scenario_open and its logs stay readable; a good open recovers", async () => {
        const dir = tempDir();
        const { FIXTURES } = await import("./helpers.mjs");
        writeFileSync(join(dir, "boom.zip"), FIXTURES.throwsInAwake());
        writeFileSync(join(dir, "ok.zip"), FIXTURES.ok());
        const toolbox = make([dir]);
        try {
            const bad = parse(await toolbox.call("scenario_open", { src: "boom.zip" }));
            assert.deepEqual([bad.status, bad.code], ["load-failed", "load-error"]);
            assert.match(bad.stack, /boom from awake/);
            assert.ok(parse(await toolbox.call("logs", {})).entries.some(e => e.message.includes("boom from awake")));
            const good = parse(await toolbox.call("scenario_open", { src: "ok.zip" }));
            assert.equal(good.status, "open");
            assert.ok(parse(await toolbox.call("scene_tree", {})).rows.some(r => r.name === "Cube"));
        } finally {
            await toolbox.close();
        }
    });

    test("DW-5.1 edge: the browser dies mid-session, the next call is session-lost and scenario_open recovers", async () => {
        const ws = workspace();
        let real;
        const toolbox = make([ws.root], { createSession: async opts => (real = await createSession(opts)) });
        try {
            assert.equal(parse(await toolbox.call("scenario_open", { src: "ok.zip" })).status, "open");
            const first = real;
            await first.close(); // the browser goes away behind the toolbox's back
            const lost = await toolbox.call("memory", {});
            assert.deepEqual([lost.isError, parse(lost).code], [true, "session-lost"]);
            assert.equal(parse(await toolbox.call("scene_tree", {})).code, "session-lost");

            const again = parse(await toolbox.call("scenario_open", { src: "ok.zip" }));
            assert.equal(again.status, "open");
            assert.notEqual(real, first, "a fresh browser was started");
            assert.ok(parse(await toolbox.call("scene_tree", {})).total > 0);
        } finally {
            await toolbox.close();
        }
    });

    test("screenshot and scenario_run return real images", async () => {
        const ws = workspace();
        const toolbox = make([ws.root]);
        try {
            const run = await toolbox.call("scenario_run", { src: "ok.zip", frames: 5, shots: [0, 4] });
            const report = parse(run);
            assert.equal(report.status, "ok", JSON.stringify(report.errors));
            assert.equal(run.content.filter(c => c.type === "image").length, 2);
            assert.deepEqual(imageOf(run).subarray(0, 8), PNG);
            assert.ok(report.tree.some(n => n.name === "Cube"));
            assert.deepEqual(imageOf(await toolbox.call("screenshot", {})).subarray(0, 8), PNG);
        } finally {
            await toolbox.close();
        }
    });
});

describe("DW-5.7 the scenario-guide example", { skip: NO_BROWSER || NO_GUIDE, timeout: 300000 }, () => {
    test("runs clean under scenario_run", async () => {
        const toolbox = createToolbox({ roots: [WORKSPACE], timeoutMs: TIMEOUT_MS });
        try {
            const run = await toolbox.call("scenario_run", { src: join(AI_DOCS, "example-scenario"), frames: 30, shots: [29] });
            const report = parse(run);
            assert.equal(run.isError, undefined, run.content[0].text);
            assert.equal(report.status, "ok", JSON.stringify(report.errors));
            assert.deepEqual(report.errors, []);
            assert.ok(report.logs.some(e => e.message.includes("SpinningCube ready")));
            assert.ok(report.tree.some(n => n.name === "Cube"));
            assert.deepEqual(imageOf(run).subarray(0, 8), PNG);
        } finally {
            await toolbox.close();
        }
    });
});

describe("wetools binary", { skip: NO_BROWSER || NO_KEPLER, timeout: 300000 }, () => {
    test("batch keeps one session across lines, on Kepler", () => {
        const out = tempDir();
        const lines = [
            { tool: "scenario_open", args: { src: KEPLER } },
            { tool: "scene_tree", args: { limit: 5 } },
            { tool: "screenshot", args: {} },
            { tool: "session_close", args: {} },
        ].map(l => JSON.stringify(l)).join("\n");
        const stdout = execFileSync(process.execPath, [join(ROOT, "bin", "wetools.mjs"), "batch", "--root", scenarioCreatorDir(), "--out", out, "--timeout", String(TIMEOUT_MS)],
            { input: lines, encoding: "utf8", env: process.env, timeout: 240000 });
        const rows = stdout.trim().split("\n").map(JSON.parse);
        assert.deepEqual(rows.map(r => [r.tool, r.isError]), [["scenario_open", false], ["scene_tree", false], ["screenshot", false], ["session_close", false]]);
        assert.ok(rows[1].result.total > 0);
        assert.deepEqual(readFileSync(rows[2].images[0]).subarray(0, 8), PNG);
    });
});
