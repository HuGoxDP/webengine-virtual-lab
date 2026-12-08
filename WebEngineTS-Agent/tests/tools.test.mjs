// Toolbox, MCP adapter and wetools tests that need no browser (a scripted fake session stands in).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateRawSync, crc32 } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { createMcpServer } from "../src/mcp.mjs";
import { main as mcpMain } from "../src/mcp-main.mjs";
import { ERROR_CODES, createToolbox, resultText } from "../src/toolbox.mjs";
import { main as wetools } from "../src/wetools.mjs";
import { AgentError } from "../src/source.mjs";
import { summarizeZip } from "../src/zipinfo.mjs";
import { PNG, bigTree, fakeSession, fakeToolbox, parse, workspace } from "./fakes.mjs";
import { FIXTURES, captureIo, tempDir } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS = ["scenario_build", "scenario_open", "scenario_run", "scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "api_lookup", "get_guide", "report_gap", "batch", "session_close"];
const SESSION_TOOLS = ["scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "session_close"];
const VALID = {
    scenario_build: { src: "ok.zip" }, scenario_open: { src: "ok.zip" }, scenario_run: { src: "ok.zip", frames: 3, shots: [0, 2] },
    scene_tree: {}, query: { name: "Cube" }, inspect: { id: "Cube" }, logs: {}, screenshot: {}, memory: {}, visible: {}, wait_frames: { n: 2 }, api_lookup: { query: "Vector3" }, get_guide: { topic: "tools" }, report_gap: { title: "t", found: "f", evidence: "e", file: "x.txt" }, batch: { calls: [{ tool: "memory" }] }, session_close: {},
};
// One bad argument set per tool: wrong type, out of range, unknown key, missing required.
const INVALID = {
    scenario_build: [{}, { src: 5 }, { src: "ok.zip", extra: 1 }],
    scenario_open: [{}, { src: "ok.zip", gpu: "yes" }, { src: "" }],
    scenario_run: [{}, { src: "ok.zip", frames: 0 }, { src: "ok.zip", frames: 3, shots: [3] }, { src: "ok.zip", shots: Array(9).fill(0) }],
    scene_tree: [{ depth: -1 }, { limit: 0 }, { limit: 1001 }, { cursor: "abc" }, { cursor: "-1" }, { cursor: "5" }, { format: "xml" }, { file: "" }, { nope: 1 }],
    query: [{ limit: 0 }, { limit: 2001 }, { match: "regex" }, { with: [] }, { with: [""] }, { with: "Camera" }, { active: "maybe" }, { fields: [] }, { format: "html" }, { nope: 1 }],
    inspect: [{}, { id: "" }, { id: 3 }],
    logs: [{ sinceSeq: -1 }, { sinceSeq: 1.5 }, { sinceSeq: "x" }],
    screenshot: [{ type: "gif" }, { width: 5000 }, { height: 0 }, { camera: "" }, { object: 3 }],
    memory: [{ x: 1 }],
    visible: [{ limit: 0 }, { limit: 1001 }, { format: "xml" }, { camera: "" }, { nope: 1 }],
    wait_frames: [{}, { n: 0 }, { n: 601 }, { n: 1.5 }, { frames: 0 }, { n: 2, frames: 2 }],
    api_lookup: [{}, { query: "" }, { query: "x", limit: 0 }, { query: "x", limit: 51 }],
    get_guide: [{}, { topic: "nope" }, { topic: "tools", extra: 1 }],
    report_gap: [{}, { title: "t", found: "f", evidence: "e", file: "x.txt" }, { title: "t", found: "f", evidence: "e", file: "../x.md" }],
    batch: [{}, { calls: [] }, { calls: [{ tool: "memory" }, 5] }, { calls: [{}] }, { calls: [{ tool: "memory" }], stopOnError: "maybe" }],
    session_close: [{ force: true }],
};

const API_JSON = join(tempDir(), "api.json");
const sample = (id, name, kind, extra = {}) => ({ id, name, variant: "declaration", kind, flags: {}, ...extra });
writeFileSync(API_JSON, JSON.stringify({
    children: [
        sample(1, "Transform", 128, {
            comment: { summary: [{ kind: "text", text: "Position, rotation and scale." }] },
            children: [
                sample(2, "rotate", 2048, { signatures: [{ name: "rotate", kind: 4096, comment: { summary: [{ kind: "text", text: "Rotates by Euler angles." }] }, parameters: [{ name: "eulers", type: { type: "reference", name: "Vector3" } }, { name: "space", flags: { isOptional: true }, type: { type: "array", elementType: { type: "intrinsic", name: "number" } } }], type: { type: "intrinsic", name: "void" } }] }),
                sample(3, "position", 1024, { type: { type: "union", types: [{ type: "literal", value: 1 }, { type: "reflection", declaration: {} }] } }),
            ],
        }),
        sample(4, "Vector3", 128),
        sample(5, "ignored", 4194304),
        sample(6, "Mixed", 8, {
            children: [
                sample(7, "tuple", 16, { type: { type: "tuple", elements: [{ type: "intrinsic", name: "string" }, { type: "typeOperator", operator: "readonly", target: { type: "array", elementType: { type: "reference", name: "Map", typeArguments: [{ type: "intrinsic", name: "K" }] } } }] } }),
                sample(8, "both", 1024, { type: { type: "intersection", types: [{ type: "reference", name: "A" }, { type: "reference", name: "B" }] } }),
                sample(9, "callback", 1024, { type: { type: "reflection", declaration: { signatures: [{}] } } }),
                sample(10, "mystery", 1024, { type: { type: "somethingNew" } }),
                sample(11, "deep", 1024, { type: { type: "array", elementType: { type: "array", elementType: { type: "array", elementType: { type: "array", elementType: { type: "array", elementType: { type: "array", elementType: { type: "intrinsic", name: "number" } } } } } } } }),
            ],
        }),
    ],
}));

async function mcpPair(toolbox) {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const server = createMcpServer(toolbox);
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    return { client, server };
}

const mcpText = r => r.content[0].text;

describe("tool list", () => {
    test("every tool is listed with a strict JSON schema", () => {
        const { toolbox } = fakeToolbox();
        assert.deepEqual(toolbox.tools.map(t => t.name), TOOLS);
        for (const t of toolbox.tools) {
            assert.equal(t.inputSchema.type, "object", t.name);
            assert.equal(t.inputSchema.additionalProperties, false, t.name);
            assert.ok(t.description.length > 20, t.name);
        }
        assert.deepEqual(toolbox.tools.filter(t => t.needsSession).map(t => t.name), SESSION_TOOLS);
        assert.deepEqual(toolbox.tools.find(t => t.name === "scenario_open").inputSchema.required, ["src"]);
    });
});

describe("DW-5.2 structured errors", () => {
    for (const name of SESSION_TOOLS) {
        test(`${name} without a session is a no-session error`, async () => {
            const { toolbox } = fakeToolbox();
            const r = await toolbox.call(name, VALID[name]);
            assert.equal(r.isError, true);
            assert.deepEqual(Object.keys(parse(r)), ["code", "message"]);
            assert.equal(parse(r).code, "no-session");
            assert.match(parse(r).message, /scenario_open|no scenario is open/);
        });
    }

    for (const name of TOOLS) {
        test(`${name} rejects bad input with bad-input, before any session work`, async () => {
            const { toolbox, sessions } = fakeToolbox();
            for (const args of INVALID[name]) {
                const r = await toolbox.call(name, args);
                assert.equal(r.isError, true, JSON.stringify(args));
                assert.equal(parse(r).code, "bad-input", JSON.stringify(args));
            }
            assert.equal(sessions.length, 0, "no browser was started for invalid input");
        });
    }

    test("an unknown tool, a null or array argument object are bad-input", async () => {
        const { toolbox } = fakeToolbox();
        assert.equal(parse(await toolbox.call("eval", {})).code, "bad-input");
        assert.equal(parse(await toolbox.call("toString", {})).code, "bad-input");
        assert.equal(parse(await toolbox.call("memory", [])).code, "bad-input");
        assert.equal(parse(await toolbox.call("scenario_open", null)).code, "bad-input");
        assert.equal((await toolbox.call("session_close", undefined)).isError, true);
    });

    test("every error code a call can return is documented", async () => {
        const { toolbox } = fakeToolbox();
        const codes = new Set();
        for (const name of TOOLS) for (const args of [{}, ...INVALID[name]]) {
            const r = await toolbox.call(name, args);
            if (r.isError) codes.add(parse(r).code);
        }
        for (const code of codes) assert.ok(ERROR_CODES.includes(code), code);
    });
});

describe("DW-5.6 src allow-list", () => {
    const refused = async (src, extraName = "scenario_open") => {
        const { toolbox, sessions } = fakeToolbox();
        const r = await toolbox.call(extraName, { src });
        assert.equal(r.isError, true, `${src} was accepted`);
        assert.equal(parse(r).code, "bad-input", `${src}: ${resultText(r)}`);
        assert.equal(sessions.reduce((n, s) => n + s.calls.length, 0), 0, "nothing was loaded");
    };

    test("../../.. and other relative escapes", async () => {
        for (const src of ["../../..", "..", "../outside/secret.zip", "folder/../../outside/secret.zip", "./../root/../outside"]) await refused(src);
    });
    test("an absolute path elsewhere, existing or not", async () => {
        const ws = workspace();
        const { toolbox } = fakeToolbox();
        for (const src of [join(ws.outside, "secret.zip"), join(ws.outside, "missing.zip"), process.platform === "win32" ? "C:\\Windows" : "/etc"]) {
            assert.equal(parse(await toolbox.call("scenario_open", { src })).code, "bad-input", src);
        }
    });
    test("UNC and device paths on Windows, or a root-relative absolute path elsewhere", { skip: process.platform !== "win32" }, async () => {
        for (const src of ["\\\\nonexistent-host\\share\\x.zip", "\\\\?\\C:\\Windows", "\\\\.\\pipe\\x", "D:\\x.zip"]) await refused(src);
    });
    test("a path under the root in another letter case is accepted on Windows", { skip: process.platform !== "win32" }, async () => {
        const { toolbox, root } = fakeToolbox();
        const r = await toolbox.call("scenario_open", { src: join(root.toUpperCase(), "OK.ZIP") });
        assert.equal(parse(r).status, "open", resultText(r));
    });
    test("a symlink or junction inside the root that points outside", async () => {
        const { toolbox, root, outside } = fakeToolbox();
        symlinkSync(outside, join(root, "link"), process.platform === "win32" ? "junction" : "dir");
        assert.equal(parse(await toolbox.call("scenario_open", { src: "link" })).code, "bad-input");
        assert.equal(parse(await toolbox.call("scenario_open", { src: "link/secret.zip" })).code, "bad-input");
        assert.equal(parse(await toolbox.call("scenario_build", { src: "link/secret.zip" })).code, "bad-input");
    });
    test("a root given through a symlink still accepts its own paths", async () => {
        const ws = workspace();
        const alias = join(ws.base, "alias");
        symlinkSync(ws.root, alias, process.platform === "win32" ? "junction" : "dir");
        const toolbox = createToolbox({ roots: [alias], createSession: async () => fakeSession() });
        assert.equal(parse(await toolbox.call("scenario_open", { src: join(alias, "ok.zip") })).status, "open");
        assert.equal(parse(await toolbox.call("scenario_open", { src: "ok.zip" })).status, "open");
    });
    test("not a folder or .zip, other URL schemes, malformed URLs, NUL", async () => {
        for (const src of ["notes.txt", "file:///etc/passwd", "ftp://host/x.zip", "javascript:alert(1)", "data:text/plain,x", "http://", "https://exa mple.com/x.zip", "ok.zip\0.txt", " "]) await refused(src);
    });
    test("a path that is inside the root but missing is not-found", async () => {
        const { toolbox } = fakeToolbox();
        for (const name of ["scenario_open", "scenario_run", "scenario_build"]) assert.equal(parse(await toolbox.call(name, { src: "gone.zip" })).code, "not-found", name);
    });
    test("the root itself, a folder inside it, a ZIP and http(s) URLs are accepted", async () => {
        const { toolbox, root, sessions } = fakeToolbox();
        for (const src of [".", "folder", "ok.zip", root, "http://127.0.0.1:9/x.zip", "HTTPS://example.com/a%20b.zip"]) {
            const r = await toolbox.call("scenario_open", { src });
            assert.equal(parse(r).status, "open", `${src}: ${resultText(r)}`);
        }
        const loaded = sessions[0].calls.filter(c => c[0] === "load").map(c => c[1]);
        assert.equal(loaded[2], join(root, "ok.zip"), "the session gets the real path");
        assert.equal(loaded[5], "https://example.com/a%20b.zip");
    });
    test("roots are validated when the toolbox is created", () => {
        assert.throws(() => createToolbox({ roots: [] }), /at least one/);
        assert.throws(() => createToolbox({ roots: [join(tempDir(), "missing")] }), /ENOENT/);
    });
});

describe("scene_tree paging", () => {
    const open = async (n, over = {}) => {
        const t = fakeToolbox({}, { tree: bigTree(n), ...over });
        await t.toolbox.call("scenario_open", { src: "ok.zip" });
        return t;
    };

    test("pages through a large tree with cursor, with no gaps and no repeats", async () => {
        const { toolbox } = await open(1000);
        const ids = [];
        let cursor;
        let pages = 0;
        do {
            const page = parse(await toolbox.call("scene_tree", { limit: 300, ...(cursor ? { cursor } : {}) }));
            assert.equal(page.total, 1002);
            assert.equal(page.offset, ids.length);
            assert.equal(page.count, page.rows.length);
            ids.push(...page.rows.map(r => r.id));
            cursor = page.nextCursor;
            pages++;
        } while (cursor);
        assert.equal(pages, 4);
        assert.equal(new Set(ids).size, 1002);
        assert.deepEqual(ids.slice(0, 3), ["Camera", "Holder", "Holder/Item0"]);
    });
    test("default page is 200 rows; rows carry depth and child counts", async () => {
        const { toolbox } = await open(500);
        const page = parse(await toolbox.call("scene_tree", {}));
        assert.equal(page.count, 200);
        assert.equal(page.nextCursor, page.rows[199].ref);
        assert.deepEqual(page.rows[1], { id: "Holder", ref: page.rows[1].ref, depth: 0, name: "Holder", active: true, components: ["Transform"], children: 500 });
        assert.equal(page.rows[2].depth, 1);
    });
    test("a small tree fits one page without nextCursor; cursor at the end is an empty page", async () => {
        const { toolbox } = await open(1);
        const page = parse(await toolbox.call("scene_tree", {}));
        assert.equal(page.nextCursor, undefined);
        assert.equal(page.total, 3);
        const end = parse(await toolbox.call("scene_tree", { cursor: page.rows[2].ref }));
        assert.deepEqual([end.count, end.rows], [0, []]);
    });
    test("depth is passed to the bridge", async () => {
        const { toolbox, sessions } = await open(1);
        await toolbox.call("scene_tree", { depth: 2 });
        assert.deepEqual(sessions[0].calls.filter(c => c[0] === "tree").at(-1), ["tree", { depth: 2 }]);
    });
    test("an engine-side cut is reported as truncated, and node errors and truncation reach the rows", async () => {
        const { toolbox } = await open(2, { treeTruncated: true, tree: [{ id: "A", ref: "n1", name: "A", path: "A", active: false, components: [], truncated: true, error: "getter threw" }] });
        const page = parse(await toolbox.call("scene_tree", {}));
        assert.equal(page.truncated, true);
        assert.deepEqual(page.rows[0], { id: "A", ref: "n1", depth: 0, name: "A", active: false, components: [], children: 0, truncated: true, error: "getter threw" });
    });
});

describe("session tools over the fake session", () => {
    test("inspect, logs, memory, wait_frames and screenshot return the bridge data", async () => {
        const { toolbox, sessions } = fakeToolbox();
        const opened = parse(await toolbox.call("scenario_open", { src: "ok.zip" }));
        assert.deepEqual([opened.status, opened.name, opened.timings.launchMs], ["open", "Fake", 1]);
        assert.equal(parse(await toolbox.call("inspect", { id: "Cube" })).name, "Cube");
        assert.equal(parse(await toolbox.call("logs", {})).nextSeq, 2);
        await toolbox.call("logs", { sinceSeq: 7 });
        assert.deepEqual(sessions[0].calls.filter(c => c[0] === "logs").at(-1), ["logs", 7]);
        assert.equal(parse(await toolbox.call("memory", {})).objects, 3);
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: 4 })), { waited: 4 });

        assert.deepEqual(parse(await toolbox.call("wait_frames", { frames: 5 })), { waited: 5 });
        assert.deepEqual(parse(await toolbox.call("wait_frames", { frames: "30" })), { waited: 30 });
        assert.deepEqual(parse(await toolbox.call("wait_frames", { n: "7" })), { waited: 7 });
        const both = parse(await toolbox.call("wait_frames", { n: 1, frames: 1 }));
        assert.equal(both.code, "bad-input");
        assert.match(both.message, /n and frames/);
        const schema = toolbox.tools.find(t => t.name === "wait_frames").inputSchema;
        assert.deepEqual(Object.keys(schema.properties), ["n", "frames", "pause", "timeScale"]);
        assert.equal(schema.required, undefined);
        assert.equal(schema.oneOf.length, 2);

        const shot = await toolbox.call("screenshot", {});
        assert.deepEqual(parse(shot), { type: "png", mimeType: "image/png", bytes: PNG.length });
        assert.deepEqual([shot.content[1].type, shot.content[1].mimeType], ["image", "image/png"]);
        assert.deepEqual(Buffer.from(shot.content[1].data, "base64"), PNG);
        const jpg = await toolbox.call("screenshot", { type: "jpeg" });
        assert.equal(jpg.content[1].mimeType, "image/jpeg");
        assert.deepEqual(sessions[0].calls.filter(c => c[0] === "screenshot").map(c => c[1]), ["png", "jpeg"]);
    });

    test("bridge codes map onto the documented tool codes", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        const table = [
            [{ code: "not-found", message: "no such object" }, "not-found"],
            [{ code: "no-app", message: "x" }, "no-session"],
            [{ code: "no-frame", message: "x" }, "no-session"],
            [{ code: "locked", message: "x" }, "launch-failed"],
            [{ code: "error", message: "bridge.get did not answer within 10 ms" }, "timeout"],
        ];
        for (const [answer, code] of table) {
            sessions[0].answers.get = { ok: false, ...answer };
            assert.equal(parse(await toolbox.call("inspect", { id: "x" })).code, code, JSON.stringify(answer));
        }
        // anything else means the page is gone
        sessions[0].answers.get = { ok: false, code: "error", message: "bridge.get failed: boom" };
        assert.equal(parse(await toolbox.call("inspect", { id: "x" })).code, "session-lost");
    });

    test("a frames timeout is code timeout and keeps the session", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        sessions[0].framesError = new AgentError("timeout", "frames did not pass");
        const r = await toolbox.call("wait_frames", { n: 5 });
        assert.equal(parse(r).code, "timeout");
        assert.equal(sessions[0].closed, 0);
    });

    test("an unexpected exception is reported as internal, with the stack, and does not crash the toolbox", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        sessions[0].screenshotError = new TypeError("defect");
        const r = await toolbox.call("screenshot", {});
        assert.equal(parse(r).code, "internal");
        assert.match(parse(r).message, /TypeError: defect/);
        assert.equal(parse(await toolbox.call("memory", {})).objects, 3);
    });

    test("calls run one at a time, in order", async () => {
        const log = [];
        const { toolbox } = fakeToolbox({}, {
            async frames(n) { log.push(`start ${n}`); await new Promise(r => setTimeout(r, 30)); log.push(`end ${n}`); },
        });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        await Promise.all([toolbox.call("wait_frames", { n: 1 }), toolbox.call("wait_frames", { n: 2 }), toolbox.call("wait_frames", { n: 3 })]);
        assert.deepEqual(log, ["start 1", "end 1", "start 2", "end 2", "start 3", "end 3"]);
    });
});

describe("session lifecycle", () => {
    test("opening again reuses the session; a gpu change starts a new one and closes the old", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        await toolbox.call("scenario_open", { src: "folder" });
        assert.equal(sessions.length, 1);
        assert.equal(sessions[0].calls.filter(c => c[0] === "load").length, 2);
        await toolbox.call("scenario_open", { src: "ok.zip", gpu: true });
        assert.equal(sessions.length, 2);
        assert.equal(sessions[0].closed, 1);
        assert.equal(sessions[1].opts.gpu, true);
    });

    test("a scenario that fails to load is status load-failed (not an error) and the session stays for logs", async () => {
        const { toolbox, sessions } = fakeToolbox({}, { loadResult: { ok: false, code: "load-error", message: "boom", stack: "at awake" } });
        const r = await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.equal(r.isError, undefined);
        assert.deepEqual(parse(r), { status: "load-failed", code: "load-error", message: "boom", stack: "at awake" });
        assert.equal(parse(await toolbox.call("logs", {})).nextSeq, 2);
        assert.equal(sessions[0].closed, 0);
    });

    test("a no-manifest load is load-failed; not-found and launch-failed results are tool errors", async () => {
        for (const [code, expected, isError] of [["no-manifest", "no-manifest", false], ["not-found", "not-found", true], ["launch-failed", "launch-failed", true]]) {
            const { toolbox } = fakeToolbox({}, { loadResult: { ok: false, code, message: code } });
            const r = await toolbox.call("scenario_open", { src: "ok.zip" });
            assert.equal(Boolean(r.isError), isError, code);
            assert.equal(parse(r).code, expected);
        }
    });

    test("a load timeout is a timeout error; the stuck session is replaced by the next open", async () => {
        const { toolbox, sessions } = fakeToolbox({}, { loadResult: { ok: false, code: "timeout", message: "never loaded" } });
        assert.equal(parse(await toolbox.call("scenario_open", { src: "ok.zip" })).code, "timeout");
        assert.equal(parse(await toolbox.call("logs", {})).nextSeq, 2, "logs of the stuck session are readable");
        await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.equal(sessions.length, 2);
        assert.equal(sessions[0].closed, 1);
    });

    test("createSession failing is the error it threw, and leaves no session", async () => {
        const { toolbox } = fakeToolbox({
            createSession: async () => { throw new AgentError("launch-failed", "no browser"); },
        });
        const r = await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.deepEqual(parse(r), { code: "launch-failed", message: "no browser" });
        assert.equal(parse(await toolbox.call("memory", {})).code, "no-session");
    });

    test("the browser dying: the next call is session-lost, until scenario_open recovers", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        sessions[0].lost = true;
        const first = await toolbox.call("scene_tree", {});
        assert.equal(parse(first).code, "session-lost");
        assert.match(parse(first).message, /scenario_open/);
        assert.equal(sessions[0].closed, 1, "the dead session was released");
        assert.equal(parse(await toolbox.call("memory", {})).code, "session-lost");
        const reopened = await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.equal(parse(reopened).status, "open");
        assert.equal(sessions.length, 2);
        assert.equal(parse(await toolbox.call("memory", {})).objects, 3);
    });

    test("a page error that says the browser closed is session-lost even before the flag is set", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        sessions[0].screenshotError = new Error("Target page, context or browser has been closed");
        assert.equal(parse(await toolbox.call("screenshot", {})).code, "session-lost");
        assert.equal(parse(await toolbox.call("session_close", {})).closed, false);
        assert.equal(parse(await toolbox.call("memory", {})).code, "no-session");
    });

    test("session_close closes once; a second close is no-session; a dead session can be closed", async () => {
        const { toolbox, sessions } = fakeToolbox();
        await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.deepEqual(parse(await toolbox.call("session_close", {})), { closed: true });
        assert.equal(sessions[0].closed, 1);
        assert.equal(parse(await toolbox.call("session_close", {})).code, "no-session");
        assert.equal(parse(await toolbox.call("scene_tree", {})).code, "no-session");
    });

    test("a session that refuses to close does not break close()", async () => {
        const { toolbox } = fakeToolbox({}, { async close() { throw new Error("already gone"); } });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.deepEqual(parse(await toolbox.call("session_close", {})), { closed: true });
        await toolbox.close();
    });
});

describe("scenario_run", () => {
    test("returns the report, images for the shots, and the session stays open; shot files go away on close", async () => {
        const { toolbox, sessions } = fakeToolbox();
        const r = await toolbox.call("scenario_run", { src: "ok.zip", frames: 5, shots: [4, 0, 4] });
        const report = parse(r);
        assert.equal(report.status, "ok");
        assert.equal(report.build.version, "test");
        assert.equal(report.shots.length, 2);
        assert.equal(r.content.filter(c => c.type === "image").length, 2);
        assert.ok(report.shots.every(file => readFileSync(file).equals(PNG)));
        assert.deepEqual(sessions[0].calls.filter(c => c[0] === "frames").map(c => c[1]), [0, 4, 0]);
        assert.equal(parse(await toolbox.call("memory", {})).objects, 3, "still open");
        await toolbox.close();
        assert.ok(report.shots.every(file => !existsSync(file)));
    });
    test("a scenario error is a report with status error, not a tool error", async () => {
        const { toolbox } = fakeToolbox({}, { loadResult: { ok: false, code: "load-error", message: "boom", stack: "s" } });
        const r = await toolbox.call("scenario_run", { src: "ok.zip" });
        assert.equal(r.isError, undefined);
        assert.equal(parse(r).status, "error");
        assert.equal(parse(r).errors[0].message, "boom");
    });
    test("a frames timeout during the run gives status timeout and the next open starts fresh", async () => {
        const { toolbox, sessions } = fakeToolbox({}, { framesError: new AgentError("timeout", "slow") });
        assert.equal(parse(await toolbox.call("scenario_run", { src: "ok.zip" })).status, "timeout");
        await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.equal(sessions.length, 2);
    });
    test("a missing path is a not-found tool error", async () => {
        const { toolbox } = fakeToolbox();
        assert.equal(parse(await toolbox.call("scenario_run", { src: "gone.zip" })).code, "not-found");
    });
});

describe("scenario_build", () => {
    test("summarizes a ZIP", async () => {
        const { toolbox } = fakeToolbox();
        const data = parse(await toolbox.call("scenario_build", { src: "ok.zip" }));
        assert.deepEqual([data.status, data.kind, data.entries, data.scripts], ["ok", "zip", 2, ["scripts/Main.js"]]);
        assert.deepEqual(data.manifest, { id: "fixture", name: "Fixture", version: "1.0.0", entryPoint: "Main.js" });
        assert.ok(data.bytes > 100);
    });
    test("a folder is packed by ScenarioCreator; a failing build is status build-failed with its output", async () => {
        const creator = tempDir();
        const zipHex = FIXTURES.ok().toString("hex");
        writeFileSync(join(creator, "build-package.mjs"), `
import { writeFileSync } from "node:fs";
const out = process.argv[process.argv.indexOf("--out") + 1];
writeFileSync(out, Buffer.from("${zipHex}", "hex"));`);
        const ok = fakeToolbox({ env: { ...process.env, WETOOLS_SCENARIO_CREATOR: creator } });
        const failing = tempDir();
        writeFileSync(join(failing, "build-package.mjs"), 'console.error("scripts/Main.ts(3,1): error TS2322"); process.exit(1);');
        const built = parse(await ok.toolbox.call("scenario_build", { src: "folder" }));
        assert.deepEqual([built.status, built.kind, built.entries], ["ok", "folder", 2]);

        const broken = fakeToolbox({ env: { ...process.env, WETOOLS_SCENARIO_CREATOR: failing } });
        const failed = await broken.toolbox.call("scenario_build", { src: "folder" });
        assert.equal(failed.isError, undefined);
        assert.equal(parse(failed).status, "build-failed");
        assert.match(parse(failed).message, /TS2322/);
    });
    test("a missing ScenarioCreator is launch-failed with a hint", async () => {
        const { toolbox } = fakeToolbox({ env: { ...process.env, WETOOLS_SCENARIO_CREATOR: join(tempDir(), "none") } });
        const r = parse(await toolbox.call("scenario_build", { src: "folder" }));
        assert.equal(r.code, "launch-failed");
        assert.match(r.message, /WETOOLS_SCENARIO_CREATOR/);
    });
});

describe("summarizeZip", () => {
    const entry = (name, data, method) => {
        const compressed = method === 8 ? deflateRawSync(data) : data;
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(crc32(data), 14);
        local.writeUInt32LE(compressed.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        return { name, compressed, method, local: Buffer.concat([local, Buffer.from(name), compressed]) };
    };
    const build = entries => {
        let offset = 0;
        const central = entries.map(e => {
            const c = Buffer.alloc(46);
            c.writeUInt32LE(0x02014b50, 0);
            c.writeUInt16LE(e.method, 10);
            c.writeUInt32LE(e.compressed.length, 20);
            c.writeUInt16LE(e.name.length, 28);
            c.writeUInt32LE(offset, 42);
            offset += e.local.length;
            return Buffer.concat([c, Buffer.from(e.name)]);
        });
        const dir = Buffer.concat(central);
        const end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(entries.length, 10);
        end.writeUInt32LE(dir.length, 12);
        end.writeUInt32LE(offset, 16);
        return Buffer.concat([...entries.map(e => e.local), dir, end]);
    };

    test("reads a deflated manifest and lists scripts", () => {
        const manifest = Buffer.from(JSON.stringify({ id: "x", name: "X", version: "2", entryPoint: "A.js", other: 1 }));
        const info = summarizeZip(build([entry("manifest.json", manifest, 8), entry("scripts/A.js", Buffer.from("1"), 0), entry("assets/t.png", Buffer.from("2"), 0)]));
        assert.deepEqual(info, { entries: 3, scripts: ["scripts/A.js"], manifest: { id: "x", name: "X", version: "2", entryPoint: "A.js" } });
    });
    test("a ZIP without a manifest, a bad manifest, garbage and an empty buffer never throw", () => {
        assert.equal(summarizeZip(build([entry("scripts/A.js", Buffer.from("1"), 0)])).manifest, null);
        assert.equal(summarizeZip(build([entry("manifest.json", Buffer.from("{nope"), 0)])).manifest, null);
        assert.deepEqual(summarizeZip(Buffer.from("not a zip at all, really not")), { entries: 0, scripts: [], manifest: null });
        assert.deepEqual(summarizeZip(Buffer.alloc(0)), { entries: 0, scripts: [], manifest: null });
        const truncated = build([entry("manifest.json", Buffer.from("{}"), 0)]);
        assert.equal(summarizeZip(truncated.subarray(0, truncated.length - 30)).entries, 0);
    });
});

describe("api_lookup", () => {
    const lookup = async (args, extra = {}) => {
        const { toolbox } = fakeToolbox({ apiJsonPath: API_JSON, ...extra });
        return toolbox.call("api_lookup", args);
    };

    test("finds members with signatures and summaries, best match first", async () => {
        const data = parse(await lookup({ query: "rotate" }));
        assert.equal(data.total, 1);
        assert.deepEqual(data.results[0], { name: "rotate", kind: "method", path: "Transform.rotate", signature: "(eulers: Vector3, space?: number[]): void", summary: "Rotates by Euler angles." });
        const transform = parse(await lookup({ query: "transform" }));
        assert.deepEqual(transform.results.map(r => r.path), ["Transform", "Transform.rotate", "Transform.position"]);
        assert.equal(transform.results[2].signature, '1 | object');
    });
    test("several words must all match; limit caps the list but not total", async () => {
        assert.equal(parse(await lookup({ query: "transform euler" })).results[0].path, "Transform.rotate");
        const capped = parse(await lookup({ query: "transform", limit: 1 }));
        assert.deepEqual([capped.results.length, capped.total], [1, 3]);
    });
    test("DW-5.6 no hits is an empty list, not an error", async () => {
        const r = await lookup({ query: "zzzz-nothing" });
        assert.equal(r.isError, undefined);
        const data = parse(r);
        assert.deepEqual([data.total, data.results], [0, []]);
        assert.match(data.hint, /No symbol matches/);
        assert.equal(parse(await lookup({ query: "   " })).total, 0);
    });
    test("types render as readable signatures, including tuples, intersections, callbacks and unknown shapes", async () => {
        const sigs = Object.fromEntries(parse(await lookup({ query: "mixed", limit: 10 })).results.map(r => [r.name, r.signature]));
        assert.equal(sigs.tuple, "[string, readonly Map<K>[]]");
        assert.equal(sigs.both, "A & B");
        assert.equal(sigs.callback, "Function");
        assert.equal(sigs.mystery, "unknown");
        assert.equal(sigs.deep, "unknown[][][][][]"); // nesting past four levels is cut, not followed
        assert.equal(sigs.Mixed, "enum Mixed"); // a container has no type of its own, so signature names its kind
        assert.equal(parse(await lookup({ query: "mixed" })).results[0].kind, "enum");
    });
    test("an unsupported kind is not indexed", async () => {
        assert.equal(parse(await lookup({ query: "ignored" })).total, 0);
    });
    test("a missing or broken api.json is not-found with the hint", async () => {
        const missing = parse(await lookup({ query: "x" }, { apiJsonPath: join(tempDir(), "none.json") }));
        assert.equal(missing.code, "not-found");
        assert.match(missing.message, /docs:ai|WETOOLS_API_JSON/);
        const broken = join(tempDir(), "api.json");
        writeFileSync(broken, "{not json");
        assert.equal(parse(await lookup({ query: "x" }, { apiJsonPath: broken })).code, "not-found");
    });
    test("WETOOLS_API_JSON picks the file", async () => {
        const r = await lookup({ query: "Vector3" }, { apiJsonPath: undefined, env: { ...process.env, WETOOLS_API_JSON: API_JSON } });
        assert.equal(parse(r).total, 1);
    });
});

describe("api_lookup hit shape, inherited members, fallback, known issues", () => {
    const REAL_API = process.env.WETOOLS_API_JSON ?? join(ROOT, "..", "WebEngineTS", "docs", "ai", "api.json");
    const real = existsSync(REAL_API) ? test : test.skip;
    const run = async (file, query, extra = {}) => parse(await fakeToolbox({ apiJsonPath: file }).toolbox.call("api_lookup", { query, ...extra }));
    const inh = name => ({ type: "reference", name });
    const method = (id, name, inheritedFrom) => sample(id, name, 2048, { inheritedFrom: inheritedFrom && inh(inheritedFrom), signatures: [{ name, kind: 4096, type: { type: "intrinsic", name: "void" } }] });
    const fixture = (issues) => {
        const dir = tempDir();
        writeFileSync(join(dir, "api.json"), JSON.stringify({ children: [
            sample(1, "Component", 128, { children: [method(2, "findThing"), method(3, "other")] }),
            sample(4, "Light", 128, { children: [method(5, "findThing", "Component.findThing")] }),
            sample(6, "Camera", 128, { children: [method(7, "findThing", "Component.findThing")] }),
            sample(8, "Input", 128, { children: [method(9, "getAxis")] }),
        ] }));
        if (issues !== undefined) writeFileSync(join(dir, "known-issues.json"), issues);
        return join(dir, "api.json");
    };
    const issue = (symbol) => ({ symbol, gap: "G10", summary: "always 0", workaround: "use getKey" });

    test("an accessor with only a setter comment takes the setter summary", async () => {
        const dir = tempDir();
        const acc = sample(2, "size", 262144, { getSignature: { name: "size", type: { type: "intrinsic", name: "number" } }, setSignature: { name: "size", parameters: [], comment: { summary: [{ kind: "text", text: "Sets the size." }] } } });
        writeFileSync(join(dir, "api.json"), JSON.stringify({ children: [sample(1, "Box", 128, { children: [acc] })] }));
        const r = await run(join(dir, "api.json"), "Box.size");
        assert.equal(r.results[0].summary, "Sets the size.");
    });
    test("an inherited accessor collapses onto its declaring class", async () => {
        const dir = tempDir();
        const acc = (id, from) => sample(id, "size", 262144, { getSignature: { name: "size", type: { type: "intrinsic", name: "number" }, ...(from ? { inheritedFrom: inh(from) } : {}) } });
        writeFileSync(join(dir, "api.json"), JSON.stringify({ children: [
            sample(1, "Base", 128, { children: [acc(2)] }),
            sample(3, "Child", 128, { children: [acc(4, "Base.size")] }),
        ] }));
        const r = await run(join(dir, "api.json"), "size");
        assert.deepEqual(r.results.map(h => h.path), ["Base.size"]);
        assert.equal(r.results[0].inheritedBy, 1);
    });
    test("DW-6.1 inherited duplicates collapse onto the declaring class and count the inheritors", async () => {
        const r = await run(fixture(), "findThing");
        assert.deepEqual(r.results.map(h => h.path), ["Component.findThing"]);
        assert.equal(r.results[0].inheritedBy, 2);
        assert.equal(r.total, 1);
    });
    real("DW-6.1 real api: getComponentInChildren is led by Component/GameObject, at most 3 hits", async () => {
        const r = await run(REAL_API, "getComponentInChildren");
        assert.ok(r.results.length <= 3);
        assert.match(r.results[0].path, /^(Component|GameObject)\./);
    });
    real("DW-6.1 real api: 'UI button onClick' finds Button.onClick first (OR fallback)", async () => {
        const r = await run(REAL_API, "UI button onClick");
        assert.equal(r.results[0].path, "Button.onClick");
        assert.equal(r.results[0].fallback, true);
        assert.match(r.note, /some of them/);
    });
    real("real api: Button.onClick has a summary and a signature naming UIEvent", async () => {
        const hit = (await run(REAL_API, "Button.onClick")).results.find(h => h.path === "Button.onClick");
        assert.ok(hit.summary.length > 0);
        assert.match(hit.signature, /UIEvent/);
    });
    test("getter-only and setter-only accessors take summary and type from their signature", async () => {
        const file = join(tempDir(), "api.json");
        const doc = text => ({ summary: [{ kind: "text", text }] });
        writeFileSync(file, JSON.stringify({ children: [sample(1, "Box", 128, { children: [
            sample(2, "size", 262144, { getSignature: { name: "size", kind: 524288, comment: doc("Edge length."), type: { type: "intrinsic", name: "number" } } }),
            sample(3, "label", 262144, { setSignature: { name: "label", kind: 1048576, comment: doc("Caption."), parameters: [{ name: "v", type: { type: "intrinsic", name: "string" } }] } }),
        ] })] }));
        const byPath = Object.fromEntries((await run(file, "Box")).results.map(h => [h.path, h]));
        assert.deepEqual([byPath["Box.size"].summary, byPath["Box.size"].signature], ["Edge length.", "number"]);
        assert.deepEqual([byPath["Box.label"].summary, byPath["Box.label"].signature], ["Caption.", "string"]);
    });
    test("an all-words match is not marked as fallback; every hit has a signature", async () => {
        const r = await run(fixture(), "component");
        assert.ok(r.results.length > 0 && r.results.every(h => typeof h.signature === "string" && h.signature && !("fallback" in h)));
        assert.equal(r.note, undefined);
    });
    test("OR fallback with no match at all gives an empty list and a hint", async () => {
        const r = await run(fixture(), "qqq www eee");
        assert.deepEqual([r.total, r.results], [0, []]);
        assert.ok(r.hint);
    });
    test("DW-6.2 knownIssue is attached by symbol; stale symbols are reported", async () => {
        const file = fixture(JSON.stringify({ version: 1, issues: [issue("Input.getAxis"), issue("Input.gone")] }));
        const r = await run(file, "Input.getAxis");
        assert.deepEqual(r.results[0].knownIssue, { gap: "G10", summary: "always 0", workaround: "use getKey" });
        assert.deepEqual(r.staleKnownIssues, ["Input.gone"]);
        assert.equal((await run(file, "other")).results[0].knownIssue, undefined);
    });
    test("DW-6.2 an inherited member's known issue is still found when named on the subclass", async () => {
        const file = fixture(JSON.stringify({ version: 1, issues: [issue("Light.findThing")] }));
        assert.equal((await run(file, "findThing")).staleKnownIssues, undefined);
    });
    test("a missing known-issues.json means none; a malformed one is ignored with one warning", async () => {
        assert.equal((await run(fixture(), "Input.getAxis")).results[0].knownIssue, undefined);
        const bad = fixture("{oops");
        const written = [];
        const orig = process.stderr.write;
        process.stderr.write = chunk => (written.push(String(chunk)), true);
        try {
            for (let i = 0; i < 2; i++) assert.equal((await run(bad, "Input.getAxis")).results[0].path, "Input.getAxis");
        } finally { process.stderr.write = orig; }
        assert.equal(written.length, 1);
        assert.match(written[0], /malformed/);
        assert.equal((await run(fixture('{"version":1,"issues":"x"}'), "Input.getAxis")).total, 1);
    });
});

describe("shared options", () => {
    test("the allowed root defaults to the folder that holds this repo; --timeout is bounded", async () => {
        const { commonOptions } = await import("../src/options.mjs");
        assert.deepEqual(commonOptions({}, {}), { roots: [dirname(ROOT)], timeoutMs: 60000, caps: [] });
        assert.deepEqual(commonOptions({ root: ["a"], timeout: "5000" }, { WETOOLS_ROOTS: "b" }), { roots: ["a"], timeoutMs: 5000, caps: [] });
        assert.deepEqual(commonOptions({}, { WETOOLS_ROOTS: ["b", "c"].join(process.platform === "win32" ? ";" : ":") }).roots, ["b", "c"]);
        assert.throws(() => commonOptions({ timeout: "99" }, {}), /--timeout/);
        assert.throws(() => commonOptions({ timeout: "3600001" }, {}), /--timeout/);
    });
});

describe("DW-5.3 wetools matches the MCP tool", () => {
    const flat = result => ({ isError: Boolean(result.isError), text: resultText(result) });
    const mcpCall = async (toolbox, name, args) => {
        const { client } = await mcpPair(toolbox);
        return client.callTool({ name, arguments: args });
    };
    const cli = async (argv, toolbox, stdin) => {
        const io = captureIo();
        const code = await wetools(argv, { ...io, stdin: stdin ?? new PassThrough().end(), createToolboxFn: () => toolbox });
        return { code, out: io.out.join(""), err: io.err.join("") };
    };
    const lines = (...requests) => new PassThrough().end(requests.map(r => JSON.stringify(r)).join("\n"));

    for (const name of TOOLS) {
        test(`${name}: same JSON for the same input, fresh server and process`, async () => {
            const cases = [VALID[name], ...INVALID[name].slice(0, 1)];
            for (const args of cases) {
                const viaMcp = await mcpCall(fakeToolbox({ apiJsonPath: API_JSON }).toolbox, name, args);
                const viaCli = await cli([name, JSON.stringify(args)], fakeToolbox({ apiJsonPath: API_JSON }).toolbox);
                const sameTemp = text => text.replace(/webengine-shots-\w+/g, "webengine-shots-X"); // each toolbox has its own shots folder
                assert.equal(sameTemp(viaCli.out), `${sameTemp(mcpText(viaMcp))}\n`, JSON.stringify(args));
                assert.equal(viaCli.code, viaMcp.isError ? 1 : 0);
            }
        });
    }

    for (const name of SESSION_TOOLS.filter(n => n !== "session_close").concat("scenario_run")) {
        test(`${name}: same JSON on an open session (open, then the tool; the CLI through batch)`, async () => {
            const args = VALID[name];
            const a = fakeToolbox();
            await mcpCall(a.toolbox, "scenario_open", { src: "ok.zip" });
            const viaMcp = flat(await mcpCall(a.toolbox, name, args));
            const b = fakeToolbox();
            const viaCli = await cli(["batch"], b.toolbox, lines({ tool: "scenario_open", args: { src: "ok.zip" } }, { tool: name, args }));
            const [, second] = viaCli.out.trim().split("\n").map(JSON.parse);
            assert.equal(second.isError, viaMcp.isError);
            const normalize = obj => (name === "scenario_run" ? { ...obj, shots: [] } : obj);
            assert.deepEqual(normalize(second.result), normalize(JSON.parse(viaMcp.text)));
        });
    }

    test("MCP reports isError for tool errors and text JSON with the code", async () => {
        const result = await mcpCall(fakeToolbox().toolbox, "memory", {});
        assert.equal(result.isError, true);
        assert.equal(JSON.parse(result.content[0].text).code, "no-session");
    });

    test("an image tool: MCP returns image content, wetools saves the file and prints the same JSON", async () => {
        const open = async () => { const t = fakeToolbox(); await t.toolbox.call("scenario_open", { src: "ok.zip" }); return t.toolbox; };
        const viaMcp = await mcpCall(await open(), "screenshot", { type: "jpeg" });
        assert.equal(viaMcp.content[1].type, "image");
        const out = join(tempDir(), "shots");
        const viaCli = await cli(["batch", "--out", out], await open(), lines({ tool: "screenshot", args: { type: "jpeg" } }));
        const line = JSON.parse(viaCli.out);
        assert.deepEqual(line.result, JSON.parse(mcpText(viaMcp)));
        assert.ok(readFileSync(line.images[0]).equals(PNG));
        assert.match(line.images[0], /\.jpg$/);
    });

    test("CLI details: --list, --help, usage errors, bad JSON, stdin arguments, batch bad lines", async () => {
        const { toolbox } = fakeToolbox({ apiJsonPath: API_JSON });
        const list = await cli(["--list"], toolbox);
        assert.deepEqual(JSON.parse(list.out).map(t => t.name), TOOLS);
        assert.equal((await cli(["--help"], toolbox)).code, 0);
        for (const argv of [[], ["a", "b", "c"], ["--bogus"], ["memory", "--timeout", "5"], ["memory", "--timeout", "x"]]) {
            const r = await cli(argv, toolbox);
            assert.equal(r.code, 2, argv.join(" "));
            assert.match(r.err, /usage:/);
        }
        const badJson = await cli(["memory", "{nope"], toolbox);
        assert.equal(badJson.code, 1);
        assert.equal(JSON.parse(badJson.out).code, "bad-input");
        assert.equal((await cli(["api_lookup", "-"], toolbox, new PassThrough().end('{"query":"Vector3"}'))).code, 0);
        assert.equal(JSON.parse((await cli(["memory", ""], toolbox)).out).code, "no-session");

        const batchOut = await cli(["batch", "--keep-going"], toolbox, new PassThrough().end('\n{"tool":"api_lookup","args":{"query":"x"}}\nnot json\n{"args":{}}\n{"tool":"memory"}\n'));
        const rows = batchOut.out.trim().split("\n").map(JSON.parse);
        assert.deepEqual(rows.map(r => [r.tool, r.isError]), [["api_lookup", false], [null, true], [null, true], ["memory", true]]);
        assert.match(rows[1].result.message, /line 2/);
        assert.equal(batchOut.code, 1);
        assert.equal((await cli(["batch"], toolbox, lines({ tool: "api_lookup", args: { query: "x" } }))).code, 0);
    });

    test("a toolbox that cannot be created is exit 2", async () => {
        const io = captureIo();
        const code = await wetools(["memory", "--root", join(tempDir(), "missing")], { ...io, stdin: new PassThrough().end() });
        assert.equal(code, 2);
        assert.match(io.err.join(""), /ENOENT/);
    });

    test("WETOOLS_ROOTS and --root choose the allowed folders", async () => {
        const ws = workspace();
        const run = async (argv, env) => {
            const io = captureIo(env);
            await wetools(argv, { ...io, stdin: new PassThrough().end() });
            return JSON.parse(io.out.join(""));
        };
        assert.equal((await run(["scenario_build", '{"src":"ok.zip"}', "--root", ws.root], {})).status, "ok");
        assert.equal((await run(["scenario_build", '{"src":"ok.zip"}'], { WETOOLS_ROOTS: ws.root })).status, "ok");
        assert.equal((await run(["scenario_build", '{"src":"../outside/secret.zip"}', "--root", ws.root], {})).code, "bad-input");
        assert.equal((await run(["scenario_build", '{"src":"secret.zip"}', "--root", ws.root, "--root", ws.outside], {})).code, "not-found");
    });
});

describe("webengine-mcp process", () => {
    const BIN = join(ROOT, "bin", "webengine-mcp.mjs");
    const exit = child => new Promise(resolve => child.once("exit", code => resolve(code)));

    test("serves tools over stdio, answers errors as tool errors, and exits when stdin closes", async () => {
        const ws = workspace();
        const transport = new StdioClientTransport({ command: process.execPath, args: [BIN, "--root", ws.root], env: { ...process.env, WETOOLS_API_JSON: API_JSON }, stderr: "pipe" });
        const client = new Client({ name: "test", version: "0" });
        await client.connect(transport);
        try {
            const { tools } = await client.listTools();
            assert.deepEqual(tools.map(t => t.name), TOOLS);
            const noSession = await client.callTool({ name: "scene_tree", arguments: {} });
            assert.deepEqual([noSession.isError, JSON.parse(noSession.content[0].text).code], [true, "no-session"]);
            const escape = await client.callTool({ name: "scenario_open", arguments: { src: "../../.." } });
            assert.equal(JSON.parse(escape.content[0].text).code, "bad-input");
            const api = await client.callTool({ name: "api_lookup", arguments: { query: "rotate" } });
            assert.equal(JSON.parse(api.content[0].text).results[0].path, "Transform.rotate");
        } finally {
            await client.close();
        }
    });

    test("--help, a bad flag and a bad --timeout / --root exit cleanly with usage", async () => {
        const run = args => new Promise(resolve => {
            const child = spawn(process.execPath, [BIN, ...args], { stdio: ["pipe", "pipe", "pipe"] });
            let err = "";
            child.stderr.on("data", d => { err += d; });
            child.once("exit", code => resolve({ code, err }));
            child.stdin.end();
        });
        assert.equal((await run(["--help"])).code, 0);
        for (const args of [["--bogus"], ["--timeout", "5"], ["--root", join(tempDir(), "missing")]]) {
            const r = await run(args);
            assert.equal(r.code, 2, args.join(" "));
            assert.match(r.err, /webengine-mcp:/);
        }
    });

    test("main() answers over injected streams and closes the toolbox when the client leaves", async () => {
        const stdin = new PassThrough();
        const stdout = new PassThrough();
        const { toolbox } = fakeToolbox();
        let closed = 0;
        const original = toolbox.close;
        toolbox.close = () => { closed++; return original(); };
        const io = captureIo();
        const done = mcpMain(["--root", tempDir()], { ...io, stdin, stdout, createToolboxFn: () => toolbox });
        const seen = new Promise(resolve => stdout.once("data", d => resolve(d.toString())));
        stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } })}\n`);
        assert.match(await seen, /"serverInfo":\{"name":"webengine"/);
        stdin.end();
        assert.equal(await done, 0);
        assert.equal(closed, 1);
        assert.match(io.err.join(""), /ready/);
    });

    test("no source file but the static server listens, and nothing spawns a shell", () => {
        const offenders = [];
        for (const file of ["cli", "host", "mcp", "mcp-main", "options", "paths", "playwright", "report", "run", "session", "source", "toolbox", "wetools", "zipinfo", "apidocs"]) {
            const code = readFileSync(join(ROOT, "src", `${file}.mjs`), "utf8");
            if (/\.listen\(|shell\s*:\s*true|\bexec\(|execSync|spawnSync\(/.test(code)) offenders.push(file);
        }
        assert.deepEqual(offenders, []);
    });
});
