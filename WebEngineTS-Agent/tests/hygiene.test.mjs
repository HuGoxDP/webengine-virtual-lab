// Phase 2 tool surface hygiene: "did you mean", annotations, prompts, docs drift, paging, file output, seed, batch.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createMcpServer } from "../src/mcp.mjs";
import { FALLBACK_KEY_CODES, KEY_CODES, loadKeyCodes, parseKeyCodes, suggest, withSuggestion } from "../src/suggest.mjs";
import { ANNOTATION_ROWS, BATCH_REFUSED, GROUPS, badInput, createToolbox } from "../src/toolbox.mjs";
import { main as wetools } from "../src/wetools.mjs";
import { createOutputWriter } from "../src/output.mjs";
import { realRoots } from "../src/paths.mjs";
import { PNG, fakeToolbox, node, parse } from "./fakes.mjs";
import { FIXTURES, NO_BROWSER, captureIo, tempDir } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS_MD = readFileSync(join(ROOT, "docs", "tools.md"), "utf8");
const ALL_CAPS = ["control", "test", "profile", "mutate"];
const lineRenderers = n => Array.from({ length: n }, (_, i) => node(`Line${i}`, [], { components: ["Transform", "LineRenderer"] }));
const open = async (extra = {}, over = {}) => {
    const t = fakeToolbox(extra, over);
    assert.equal(parse(await t.toolbox.call("scenario_open", { src: "ok.zip" })).status, "open");
    return t;
};

/** Tool names a docs/tools.md lacks a `###` section for, and names a section documents that are not tools. */
function docsDrift(toolNames, markdown, properties = {}) {
    const headings = markdown.split("\n").filter(l => l.startsWith("### "));
    const documented = new Set(headings.flatMap(h => [...h.matchAll(/`([a-z_]+)[ {`]/g)].map(m => m[1])));
    const missing = toolNames.filter(name => !documented.has(name));
    const unknown = [...documented].filter(name => name !== "file" && !toolNames.includes(name));
    const unlisted = toolNames.flatMap(name => {
        const heading = headings.find(h => new RegExp(`\`${name}[ {\`]`).test(h)) ?? "";
        const signature = heading.includes("...") ? "" : heading;
        return signature ? (properties[name] ?? []).filter(p => !new RegExp(`\\b${p}\\b`).test(signature)).map(p => `${name}.${p}`) : [];
    });
    return { missing, unknown, unlisted };
}

describe("suggest", () => {
    test("the closest name, a swapped pair, a case difference; null when nothing is close", () => {
        assert.equal(suggest("nmae", ["name", "match", "with"]), "name");
        assert.equal(suggest("Spce", ["Space", "KeyW"]), "Space");
        assert.equal(suggest("space", ["Space", "KeyW"]), "Space");
        assert.equal(suggest("contians", ["exact", "prefix", "contains"]), "contains");
        assert.equal(suggest("zzzzzz", ["name", "match", "with"]), null);
        assert.equal(suggest("", ["a"]), null);
        assert.equal(suggest(5, ["a"]), null);
        assert.equal(suggest("x", []), null);
    });

    test("withSuggestion and badInput render the answer; usage only when given", () => {
        assert.equal(withSuggestion("unknown argument \"nmae\"", "name"), "unknown argument \"nmae\"; did you mean \"name\"?");
        assert.equal(withSuggestion("m", null), "m");
        const e = badInput("unknown argument \"a\"", { suggest: "b", usage: "query {name?}" });
        assert.deepEqual([e.code, e.message], ["bad-input", "unknown argument \"a\"; did you mean \"b\"? Usage: query {name?}"]);
        assert.equal(badInput("plain").message, "plain");
    });

    test("KeyCode names come from the engine d.ts, else a fixed list", () => {
        assert.ok(KEY_CODES.includes("Space") && KEY_CODES.includes("KeyW"));
        assert.deepEqual(parseKeyCodes('declare enum KeyCode {\n  A = "KeyA",\n  B = "KeyB",\n}'), ["KeyA", "KeyB"]);
        assert.equal(parseKeyCodes("declare class Nothing {}"), null);
        assert.deepEqual(loadKeyCodes(join(tempDir(), "missing.d.ts")), FALLBACK_KEY_CODES);
        const empty = join(tempDir(), "empty.d.ts");
        writeFileSync(empty, "declare enum KeyCode {}");
        assert.deepEqual(loadKeyCodes(empty), FALLBACK_KEY_CODES);
        assert.ok(["Space", "KeyW", "ArrowUp", "Digit5", "F12", "ShiftLeft"].every(k => FALLBACK_KEY_CODES.includes(k)));
    });
});

describe("DW-2.1 did you mean", () => {
    test("DW-2.1 query {nmae} is bad-input naming name and the call shape, before any browser work", async () => {
        const { toolbox, sessions } = fakeToolbox();
        const r = await toolbox.call("query", { nmae: "x" });
        assert.equal(r.isError, true);
        assert.equal(parse(r).code, "bad-input");
        assert.match(parse(r).message, /unknown argument "nmae"; did you mean "name"\?/);
        assert.match(parse(r).message, /Usage: query \{name\?, match\?, with\?/);
        assert.equal(sessions.length, 0);
    });

    test("DW-2.1 input key Spce is refused suggesting Space", async () => {
        const { toolbox, sessions } = fakeToolbox({ caps: ["control"] });
        const r = await toolbox.call("input", { events: [{ type: "keydown", key: "Spce" }] });
        assert.equal(parse(r).code, "bad-input");
        assert.match(parse(r).message, /events\.0\.key: unknown key "Spce"; did you mean "Space"\?/);
        assert.match(parse(r).message, /KeyCode value/);
        assert.equal(sessions.length, 0);
        const ok = await (await open({ caps: ["control"] })).toolbox.call("input", { events: [{ type: "keydown", key: "Space" }] });
        assert.equal(ok.isError, undefined);
    });

    test("DW-2.1 an enum typo is suggested (match, format, topic) and an unknown tool too", async () => {
        const { toolbox } = fakeToolbox();
        const match = parse(await toolbox.call("query", { match: "contians" }));
        assert.match(match.message, /match: invalid value "contians"; expected one of "exact", "prefix", "contains"; did you mean "contains"\?/);
        assert.match(parse(await toolbox.call("scene_tree", { format: "tex" })).message, /did you mean "text"\?/);
        assert.match(parse(await toolbox.call("get_guide", { topic: "tols" })).message, /did you mean "tools"\?/);
        assert.match(parse(await toolbox.call("scene_tre", {})).message, /unknown tool "scene_tre".*did you mean "scene_tree"\?/);
    });

    test("DW-2.1 nothing close: the usage line only, no guess; several typos are all answered", async () => {
        const { toolbox } = fakeToolbox();
        const far = parse(await toolbox.call("query", { qqqqqqq: 1 }));
        assert.doesNotMatch(far.message, /did you mean/);
        assert.match(far.message, /unknown argument "qqqqqqq"\. Usage: query \{/);
        const two = parse(await toolbox.call("query", { nmae: "x", mtch: "exact" })).message;
        assert.match(two, /"nmae"; did you mean "name"\?/);
        assert.match(two, /"mtch"; did you mean "match"\?/);
    });

    test("DW-2.1 other bad input keeps its plain message", async () => {
        const { toolbox } = fakeToolbox();
        assert.match(parse(await toolbox.call("query", { limit: 0 })).message, /^limit: /);
        assert.doesNotMatch(parse(await toolbox.call("query", { limit: 0 })).message, /Usage/);
        assert.match(parse(await toolbox.call("query", { with: "Camera" })).message, /^with: /);
    });
});

describe("DW-2.2 annotations", () => {
    async function connect(extra = {}) {
        const { toolbox } = fakeToolbox({ caps: ALL_CAPS, ...extra });
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        const client = new Client({ name: "test", version: "0" });
        await Promise.all([createMcpServer(toolbox).connect(serverSide), client.connect(clientSide)]);
        return { client, toolbox };
    }

    test("DW-2.2 tools/list carries annotations on every tool", async () => {
        const { client } = await connect();
        const { tools } = await client.listTools();
        assert.ok(tools.length >= 24, `${tools.length} tools`);
        for (const t of tools) {
            const a = t.annotations;
            assert.ok(a && typeof a.title === "string" && a.title.length > 2, t.name);
            for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint"]) assert.equal(typeof a[hint], "boolean", `${t.name}.${hint}`);
            if (a.readOnlyHint) assert.equal(a.destructiveHint, false, `${t.name}: read-only is never destructive`);
        }
        const by = Object.fromEntries(tools.map(t => [t.name, t.annotations]));
        assert.equal(by.mutate.destructiveHint, true);
        assert.equal(by.mutate.readOnlyHint, false);
        for (const name of ["scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "api_lookup", "get_guide", "scenario_build"]) assert.equal(by[name].readOnlyHint, true, name);
        for (const name of ["scenario_open", "scenario_run", "scenario_test", "session_close", "batch"]) assert.equal(by[name].destructiveHint, true, name);
        for (const name of ["step", "input", "click", "wait_frames", "seed", "pause"]) assert.equal(by[name].readOnlyHint, false, name);
    });

    test("DW-2.2 the toolbox lists the same annotations for the CLI; every tool has one", () => {
        const { toolbox } = fakeToolbox({ caps: ALL_CAPS });
        for (const t of toolbox.tools) assert.ok(t.annotations?.title, t.name);
    });
});

describe("DW-2.3 prompts and get_guide", () => {
    const FILES = { "scenario-guide": "scenario-guide.md", llms: "llms-full.txt", "unity-map": "unity-map.md", "known-issues": "known-issues.json" };
    async function connect() {
        const dir = tempDir();
        for (const file of Object.values(FILES)) writeFileSync(join(dir, file), `content of ${file}`);
        const t = fakeToolbox({ caps: ALL_CAPS, apiJsonPath: join(dir, "api.json") });
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        const client = new Client({ name: "test", version: "0" });
        await Promise.all([createMcpServer(t.toolbox).connect(serverSide), client.connect(clientSide)]);
        return { client, ...t };
    }

    test("DW-2.3 prompts/list shows 6 prompts and every tool a prompt names exists", async () => {
        const { client, toolbox } = await connect();
        const { prompts } = await client.listPrompts();
        assert.deepEqual(prompts.map(p => p.name), ["write-scenario", "debug-invisible", "frame-spike", "leak-after-reload", "write-test", "play-test"]);
        const tools = new Set(toolbox.tools.map(t => t.name));
        for (const p of prompts) {
            assert.ok(p.description.length > 10, p.name);
            const { messages } = await client.getPrompt({ name: p.name });
            const text = messages[0].content.text;
            const named = [...text.matchAll(/`([^`]+)`/g)].map(m => m[1]);
            assert.ok(named.length >= 4, `${p.name} names tools`);
            for (const name of named) assert.ok(tools.has(name), `${p.name}: \`${name}\` is not a tool`);
            assert.match(text, /Traps?:/, p.name);
        }
        await assert.rejects(client.getPrompt({ name: "nope" }), /unknown prompt "nope"; prompts: write-scenario/);
    });

    test("DW-2.3 get_guide returns the text resources/read returns, for every topic", async () => {
        const { client } = await connect();
        for (const topic of ["scenario-guide", "llms", "unity-map", "known-issues", "tools"]) {
            const viaTool = await client.callTool({ name: "get_guide", arguments: { topic } });
            const viaResource = (await client.readResource({ uri: `webengine://docs/${topic}` })).contents[0].text;
            assert.equal(viaTool.isError, undefined, topic);
            assert.equal(viaTool.content[0].text, viaResource, topic);
        }
        assert.equal((await client.callTool({ name: "get_guide", arguments: { topic: "tools" } })).content[0].text, TOOLS_MD);
    });

    test("DW-2.3 an unreadable guide is not-found, an unknown topic bad-input", async () => {
        const { toolbox } = fakeToolbox({ apiJsonPath: join(tempDir(), "api.json") });
        const missing = await toolbox.call("get_guide", { topic: "llms" });
        assert.deepEqual([missing.isError, parse(missing).code], [true, "not-found"]);
        assert.doesNotMatch(parse(missing).message, /MCP error/);
        assert.equal(parse(await toolbox.call("get_guide", { topic: "nope" })).code, "bad-input");
    });
});

describe("DW-2.4 docs drift", () => {
    const all = () => fakeToolbox({ caps: ALL_CAPS }).toolbox.tools;
    const properties = () => Object.fromEntries(all().map(t => [t.name, Object.keys(t.inputSchema.properties ?? {})]));

    test("DW-2.4 docs/tools.md has a section for every tool, naming every argument, and none for a missing tool", () => {
        const names = all().map(t => t.name);
        assert.deepEqual(docsDrift(names, TOOLS_MD, properties()), { missing: [], unknown: [], unlisted: [] });
    });

    test("DW-2.4 removing a tool section fails the drift test", () => {
        const names = all().map(t => t.name);
        const without = TOOLS_MD.replace(/### `seed [\s\S]*?(?=\n### )/, "");
        assert.notEqual(without, TOOLS_MD);
        assert.deepEqual(docsDrift(names, without).missing, ["seed"]);
        const renamed = TOOLS_MD.replace("### `batch {", "### `bacth {");
        assert.deepEqual([docsDrift(names, renamed).missing, docsDrift(names, renamed).unknown], [["batch"], ["bacth"]]);
        const dropped = TOOLS_MD.replace(/(### `query \{[^}]*?), cursor\?/, "$1");
        assert.deepEqual(docsDrift(names, dropped, properties()).unlisted, ["query.cursor"]);
    });
});

describe("doc lists against the code", () => {
    const README = readFileSync(join(ROOT, "README.md"), "utf8");
    const { toolbox } = fakeToolbox({ caps: ALL_CAPS });
    const batchTool = toolbox.tools.find(t => t.name === "batch");

    test("the batch description names every refused tool, and docs/tools.md does too", () => {
        for (const name of BATCH_REFUSED) assert.ok(batchTool.description.includes(name), `description lacks ${name}`);
        const section = TOOLS_MD.slice(TOOLS_MD.indexOf("### `batch {"), TOOLS_MD.indexOf("### `api_lookup"));
        for (const name of BATCH_REFUSED) assert.ok(section.includes(`\`${name}\``), `tools.md batch lacks ${name}`);
    });

    test("README lists every tool of every group", () => {
        for (const [group, names] of Object.entries(GROUPS)) for (const name of names) assert.ok(README.includes(`\`${name}\``), `README lacks ${group}/${name}`);
    });

    test("the Annotations paragraph names exactly the destructive tools", () => {
        const paragraph = TOOLS_MD.slice(TOOLS_MD.indexOf("## Annotations"), TOOLS_MD.indexOf("## Wrong calls"));
        const destructive = Object.entries(ANNOTATION_ROWS).filter(([, row]) => row[2]).map(([name]) => name);
        const named = (paragraph.split("Destructive")[1] ?? "").match(/`[a-z_]+`/g)?.map(x => x.slice(1, -1)) ?? [];
        assert.deepEqual([...named].sort(), destructive.sort());
    });
});

describe("DW-2.5 paging and file output", () => {
    test("DW-2.5 a 300-hit query pages with nextCursor and the pages add up", async () => {
        const t = await open({}, { tree: [node("Camera"), node("Holder", lineRenderers(300))] });
        const call = args => t.toolbox.call("query", args).then(parse);
        const first = await call({ with: ["LineRenderer"] });
        assert.equal(first.count, 250);
        assert.equal(first.nextCursor, first.hits[249].ref);
        assert.equal(first.truncated, undefined);
        const second = await call({ with: ["LineRenderer"], cursor: first.nextCursor });
        assert.equal(second.count, 50);
        assert.equal(second.nextCursor, undefined);
        assert.deepEqual(new Set([...first.hits, ...second.hits].map(h => h.ref)).size, 300);
        let cursor;
        const seen = [];
        do {
            const page = await call({ with: ["LineRenderer"], limit: 70, ...(cursor ? { cursor } : {}) });
            seen.push(...page.hits.map(h => h.path));
            cursor = page.nextCursor;
        } while (cursor);
        assert.equal(new Set(seen).size, 300);
        const text = (await t.toolbox.call("query", { with: ["LineRenderer"], limit: 2, format: "text" })).content[0].text;
        assert.match(text, /# 2 hits, nextCursor n\d+/);
    });

    test("DW-2.5 a cursor that is not a hit of this query is bad-input; one that is exactly the end gives an empty page", async () => {
        const t = await open({}, { tree: [node("Camera"), node("Holder", lineRenderers(5))] });
        const lines = parse(await t.toolbox.call("query", { with: ["LineRenderer"], limit: 2 }));
        const other = parse(await t.toolbox.call("query", { name: "Camera" })).hits[0].ref;
        const r = await t.toolbox.call("query", { with: ["LineRenderer"], cursor: other });
        assert.deepEqual([r.isError, parse(r).code], [true, "bad-input"]);
        assert.match(parse(r).message, /not a hit of this query/);
        assert.equal(parse(await t.toolbox.call("query", { with: ["LineRenderer"], cursor: "n999999" })).code, "bad-input");
        const last = parse(await t.toolbox.call("query", { with: ["LineRenderer"], cursor: lines.hits[1].ref, limit: 10 }));
        assert.deepEqual([last.count, last.nextCursor], [3, undefined]);
    });

    test("DW-2.5 fields keep the page at 50 and the bridge is asked for one more", async () => {
        const t = await open({}, { tree: [node("Holder", lineRenderers(80))] });
        const r = parse(await t.toolbox.call("query", { with: ["LineRenderer"], fields: ["name"], limit: 200 }));
        assert.deepEqual([r.count, r.limitCapped, r.nextCursor], [50, 50, r.hits[49].ref]);
        assert.equal(t.sessions[0].calls.filter(c => c[0] === "query").at(-1)[1].limit, 51);
    });

    const hitsOf = n => Array.from({ length: n }, (_, i) => ({ ref: `n${i + 1}`, path: `Obj${i}`, rect: { x: i, y: 0, w: 1, h: 1 }, depth: i }));

    test("DW-2.5 visible pages too, a stale cursor is bad-input, and the engine cap is reported", async () => {
        const t = await open({}, { answers: { visible: { ok: true, value: hitsOf(300) } } });
        const first = parse(await t.toolbox.call("visible", { limit: 100 }));
        assert.deepEqual([first.count, first.nextCursor], [100, "n100"]);
        const second = parse(await t.toolbox.call("visible", { limit: 100, cursor: first.nextCursor }));
        assert.deepEqual([second.hits[0].ref, second.nextCursor], ["n101", "n200"]);
        const third = parse(await t.toolbox.call("visible", { limit: 100, cursor: second.nextCursor }));
        assert.deepEqual([third.count, third.nextCursor], [100, undefined]);
        assert.match((await t.toolbox.call("visible", { limit: 100, format: "text" })).content[0].text, /# 100 visible, nextCursor n100/);
        const stale = await t.toolbox.call("visible", { cursor: "n9999" });
        assert.deepEqual([stale.isError, parse(stale).code], [true, "bad-input"]);
        assert.match(parse(stale).message, /not in this view/);
        const sent = t.sessions[0].calls.filter(c => c[0] === "visible").map(c => c[1].limit);
        assert.deepEqual(sent.slice(0, 3), [101, 1000, 1000]);
    });

    test("DW-2.5 screenshot {file} writes the PNG, answers the path and carries no image", async () => {
        const t = await open();
        const r = await t.toolbox.call("screenshot", { file: "shots/a.png" });
        assert.equal(r.content.length, 1);
        assert.equal(r.content[0].type, "text");
        const answer = parse(r);
        assert.equal(answer.file, join(t.root, "shots", "a.png"));
        assert.deepEqual([answer.summary.type, answer.summary.bytes], ["png", PNG.length]);
        assert.deepEqual(readFileSync(answer.file), PNG);
        const crop = parse(await t.toolbox.call("screenshot", { file: "crop.jpeg", type: "jpeg", object: "Cube" }));
        assert.deepEqual([crop.summary.type, crop.summary.width], ["jpeg", 8]);
        assert.ok(existsSync(crop.file));
    });

    test("DW-2.5 screenshot file dirty cases: outside roots, wrong extension for the type, text extension, existing file", async () => {
        const t = await open();
        const refuse = async args => {
            const r = await t.toolbox.call("screenshot", args);
            assert.deepEqual([r.isError, parse(r).code], [true, "bad-input"], JSON.stringify(args));
            return parse(r).message;
        };
        await refuse({ file: "../escape.png" });
        await refuse({ file: join(t.outside, "x.png") });
        assert.match(await refuse({ file: "a.json" }), /\.png/);
        assert.match(await refuse({ file: "a.png", type: "jpeg" }), /\.jpg or \.jpeg for type jpeg/);
        assert.match(await refuse({ file: "a.jpg" }), /\.png for type png/);
        writeFileSync(join(t.root, "taken.png"), "mine");
        assert.match(await refuse({ file: "taken.png" }), /already exists/);
        assert.equal(readFileSync(join(t.root, "taken.png"), "utf8"), "mine");
        await t.toolbox.call("screenshot", { file: "again.png" });
        assert.equal(parse(await t.toolbox.call("screenshot", { file: "again.png" })).summary.type, "png");
        assert.ok(!existsSync(join(t.outside, "x.png")));
    });

    test("DW-2.5 the image kind of the output writer only takes image extensions", () => {
        const ws = tempDir();
        const writer = createOutputWriter(realRoots([ws]));
        assert.throws(() => writer.check("a.png"), /file must end in \.json/);
        assert.throws(() => writer.check("a.json", "image"), /file must end in \.png/);
        assert.doesNotThrow(() => writer.check("a.PNG", "image"));
        assert.equal(readFileSync(writer.write("b.png", PNG, "image")).length, PNG.length);
    });

    test("DW-2.5 profile, memory and visible with file write JSON there and answer the path", async () => {
        const profile = { frames: 3, frameMs: { mean: 1, p95: 2 }, drawCalls: 4 };
        const t = await open({ caps: ["profile"] }, { answers: { profile: { ok: true, value: profile }, visible: { ok: true, value: hitsOf(300) } } });
        const asked = async (tool, args) => {
            const r = await t.toolbox.call(tool, args);
            assert.equal(r.content.length, 1, tool);
            return parse(r);
        };
        const p = await asked("profile", { frames: 3, file: "out/profile.json" });
        assert.deepEqual(JSON.parse(readFileSync(p.file, "utf8")), profile);
        assert.ok(p.summary.bytes > 10);
        const m = await asked("memory", { file: "out/memory.json" });
        assert.deepEqual(JSON.parse(readFileSync(m.file, "utf8")), { objects: 3 });
        const v = await asked("visible", { file: "out/visible.json" });
        const saved = JSON.parse(readFileSync(v.file, "utf8"));
        assert.deepEqual([saved.count, saved.nextCursor, saved.hits.length], [300, undefined, 300]);
        assert.equal(v.summary.count, 300);
        assert.equal(t.sessions[0].calls.filter(c => c[0] === "visible").at(-1)[1].limit, 1000);
        for (const tool of ["profile", "memory", "visible"]) {
            const r = await t.toolbox.call(tool, { ...(tool === "profile" ? { frames: 1 } : {}), file: "../nope.json" });
            assert.deepEqual([r.isError, parse(r).code], [true, "bad-input"], tool);
        }
        assert.ok(!existsSync(join(t.base, "nope.json")));
    });
});

describe("DW-2.6 seed and batch", () => {
    test("DW-2.6 seed answers {seed}, calls the bridge, needs the random feature and a session", async () => {
        const t = await open({ caps: ["control"] });
        assert.deepEqual(parse(await t.toolbox.call("seed", { value: 42 })), { seed: 42 });
        assert.deepEqual(t.sessions[0].calls.find(c => c[0] === "seed"), ["seed", 42]);
        assert.deepEqual(parse(await t.toolbox.call("seed", { value: "7" })), { seed: 7 });
        assert.deepEqual(parse(await t.toolbox.call("seed", { value: -5 })), { seed: -5 });
        for (const value of [1.5, "x", null, Infinity, 2 ** 60]) assert.equal(parse(await t.toolbox.call("seed", { value })).code, "bad-input", String(value));
        assert.equal(parse(await t.toolbox.call("seed", {})).code, "bad-input");
        const none = fakeToolbox({ caps: ["control"] });
        assert.equal(parse(await none.toolbox.call("seed", { value: 1 })).code, "no-session");
        const old = await open({ caps: ["control"] }, { answers: { features: { ok: true, value: ["query"] } } });
        assert.equal(parse(await old.toolbox.call("seed", { value: 1 })).code, "not-supported");
        assert.equal(fakeToolbox().toolbox.tools.some(t => t.name === "seed"), false, "seed is a control tool");
    });

    test("DW-2.6 a 3-call batch answers 3 results in order", async () => {
        const t = await open();
        const r = await t.toolbox.call("batch", { calls: [{ tool: "scene_tree", args: { format: "text" } }, { tool: "memory" }, { tool: "query", args: { name: "Cube" } }] });
        const { results } = parse(r);
        assert.deepEqual(results.map(x => [x.tool, x.ok]), [["scene_tree", true], ["memory", true], ["query", true]]);
        assert.match(results[0].result, /^- Camera/);
        assert.deepEqual(results[1].result, { objects: 3 });
        assert.equal(results[2].result.hits[0].name, "Cube");
        assert.equal(r.isError, undefined);
    });

    test("DW-2.6 a 26-call batch is refused, 25 run", async () => {
        const t = await open();
        const calls = n => ({ calls: Array.from({ length: n }, () => ({ tool: "memory" })) });
        const big = await t.toolbox.call("batch", calls(26));
        assert.deepEqual([big.isError, parse(big).code], [true, "bad-input"]);
        assert.match(parse(big).message, /calls/);
        assert.equal(parse(await t.toolbox.call("batch", calls(25))).results.length, 25);
        assert.equal(parse(await t.toolbox.call("batch", { calls: [] })).code, "bad-input");
    });

    test("DW-2.6 batch refuses batch, session_close, scenario_open and scenario_run inside it and runs nothing", async () => {
        const t = await open();
        const before = t.sessions[0].calls.length;
        for (const tool of ["batch", "session_close", "scenario_open", "scenario_run"]) {
            const r = await t.toolbox.call("batch", { calls: [{ tool: "memory" }, { tool, args: { src: "ok.zip", calls: [{ tool: "memory" }] } }] });
            assert.deepEqual([r.isError, parse(r).code], [true, "bad-input"], tool);
            assert.match(parse(r).message, new RegExp(`batch cannot run "${tool}"`));
        }
        assert.equal(t.sessions[0].calls.length, before, "no call ran");
        assert.equal(t.sessions[0].closed, 0);
    });

    test("DW-2.6 a failing row stays a row; stopOnError ends the batch there", async () => {
        const t = await open();
        const calls = [{ tool: "memory" }, { tool: "inspect", args: { id: "n77" } }, { tool: "query", args: { nmae: "x" } }, { tool: "scene_tre" }, { tool: "memory" }];
        const all = parse(await t.toolbox.call("batch", { calls })).results;
        assert.deepEqual(all.map(x => x.ok), [true, false, false, false, true]);
        assert.equal(all[1].error.code, "not-found");
        assert.match(all[2].error.message, /did you mean "name"/);
        assert.match(all[3].error.message, /did you mean "scene_tree"/);
        const stopped = parse(await t.toolbox.call("batch", { calls, stopOnError: true })).results;
        assert.deepEqual(stopped.map(x => x.ok), [true, false]);
    });

    test("DW-2.6 a tool of a disabled group is a not-found row and the others run", async () => {
        const t = await open();
        const { results } = parse(await t.toolbox.call("batch", { calls: [{ tool: "pause" }, { tool: "memory" }] }));
        assert.deepEqual(results.map(x => x.ok), [false, true]);
        assert.equal(results[0].error.code, "not-found");
        assert.match(results[0].error.message, /--caps control/);
        const first = parse(await t.toolbox.call("batch", { calls: [{ tool: "pause" }, { tool: "memory" }], stopOnError: true })).results;
        assert.equal(first.length, 1);
        assert.ok(!t.sessions[0].calls.some(c => c[0] === "pause"));
    });

    test("DW-2.6 batch works on stateful tools in order, keeps images, and honours file inside a row", async () => {
        const t = await open({ caps: ["control"] });
        const r = await t.toolbox.call("batch", { calls: [{ tool: "pause" }, { tool: "seed", args: { value: 3 } }, { tool: "step", args: { n: 2 } }, { tool: "screenshot" }, { tool: "memory", args: { file: "m.json" } }, { tool: "get_guide", args: { topic: "nope" } }] });
        const { results } = parse(r);
        assert.deepEqual(results.map(x => x.ok), [true, true, true, true, true, false]);
        assert.deepEqual(results[2].result, { frame: 9, ran: 2 });
        assert.equal(results[3].images, 1);
        assert.deepEqual(r.content.filter(c => c.type === "image").map(c => Buffer.from(c.data, "base64")), [PNG]);
        assert.ok(existsSync(results[4].result.file));
        assert.equal(results[5].error.code, "bad-input");
        const many = await t.toolbox.call("batch", { calls: Array.from({ length: 9 }, () => ({ tool: "screenshot" })) });
        assert.equal(parse(many).code, "bad-input");
        const noSession = fakeToolbox();
        assert.equal(parse(await noSession.toolbox.call("batch", { calls: [{ tool: "memory" }] })).results[0].error.code, "no-session");
    });

    test("DW-2.6 wetools: batch with a JSON argument is the tool, without one it reads stdin lines", async () => {
        const t = await open();
        const cli = async (argv, stdin) => {
            const io = captureIo();
            const code = await wetools(argv, { ...io, stdin: stdin ?? new PassThrough().end(), createToolboxFn: () => t.toolbox });
            return { code, out: io.out.join("") };
        };
        const tool = await cli(["batch", JSON.stringify({ calls: [{ tool: "memory" }, { tool: "query", args: { name: "Cube" } }] })]);
        assert.equal(tool.code, 0);
        assert.deepEqual(JSON.parse(tool.out).results.map(x => x.ok), [true, true]);
        const lines = await cli(["batch"], new PassThrough().end('{"tool":"memory"}\n'));
        assert.deepEqual(JSON.parse(lines.out.trim()).tool, "memory");
    });
});

describe("DW-2.7 use when / not when", () => {
    test("DW-2.7 the five tools say when to use them and when not", () => {
        const { toolbox } = fakeToolbox({ caps: ["profile"] });
        const description = name => toolbox.tools.find(t => t.name === name).description;
        for (const name of ["scenario_run", "scene_tree", "query", "visible", "profile"]) {
            assert.match(description(name), /^Use when: .+/m, name);
            assert.match(description(name), /^Not when: .+/m, name);
        }
    });
});

describe("DW-2.6 seed in a real browser", { skip: NO_BROWSER, timeout: 300_000 }, () => {
    test("DW-2.6 the same seed gives the same Random output on two runs; another seed differs", async () => {
        const dir = tempDir();
        writeFileSync(join(dir, "roll.zip"), FIXTURES.logsRandomOnSpace());
        const toolbox = createToolbox({ roots: [dir], timeoutMs: 60_000, caps: ["control"] });
        const roll = async seed => {
            assert.equal(parse(await toolbox.call("scenario_open", { src: "roll.zip" })).status, "open");
            assert.equal(parse(await toolbox.call("pause", {})).paused, true);
            assert.deepEqual(parse(await toolbox.call("seed", { value: seed })), { seed });
            await toolbox.call("input", { events: [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }] });
            assert.equal(parse(await toolbox.call("step", { n: 1 })).ran, 1);
            const entries = parse(await toolbox.call("logs", { filter: "roll " })).entries;
            assert.equal(entries.length, 1, JSON.stringify(entries));
            return entries[0].message;
        };
        try {
            const a = await roll(42);
            const b = await roll(42);
            assert.match(a, /^roll 0\.\d+/);
            assert.equal(a, b);
            assert.notEqual(await roll(43), a);
        } finally {
            await toolbox.close();
        }
    });
});
