// query, refs, text views and the `file` output, over the fake session (no browser).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { createOutputWriter } from "../src/output.mjs";
import { realRoots } from "../src/paths.mjs";
import { node, bigTree, fakeToolbox, parse, workspace } from "./fakes.mjs";

const LINK = process.platform === "win32" ? "junction" : "dir";
const withLines = (name, n) => Array.from({ length: n }, (_, i) => node(`${name}${i}`, [], { components: ["Transform", "LineRenderer"] }));
const sceneTree = () => [
    node("Camera", [], { components: ["Transform", "Camera"] }),
    node("Sun", [node("SunGlow", [], { components: ["Transform", "Light"], active: false })], { components: ["Transform", "MeshRenderer"] }),
    node("Orbits", withLines("Orbit", 201)),
];
const open = async (over = {}, extra = {}) => {
    const t = fakeToolbox(extra, { tree: sceneTree(), ...over });
    await t.toolbox.call("scenario_open", { src: "ok.zip" });
    return t;
};
const call = async (t, name, args = {}) => parse(await t.toolbox.call(name, args));
const text = async (t, name, args) => (await t.toolbox.call(name, args)).content[0].text;

describe("DW-4.2 query", () => {
    test("with returns every match (201 here) and refs usable by inspect", async () => {
        const t = await open();
        const r = await call(t, "query", { with: ["LineRenderer"] });
        assert.equal(r.count, 201);
        assert.equal(r.truncated, undefined);
        assert.deepEqual(Object.keys(r.hits[0]), ["ref", "path", "name", "components"]);
        assert.equal((await call(t, "inspect", { id: r.hits[7].ref })).name, "Orbit7");
    });
    test("name with match contains / prefix / exact, without, active", async () => {
        const t = await open();
        assert.deepEqual((await call(t, "query", { name: "Sun", match: "contains" })).hits.map(h => h.name), ["Sun", "SunGlow"]);
        assert.deepEqual((await call(t, "query", { name: "Sun" })).hits.map(h => h.name), ["Sun"]);
        assert.equal((await call(t, "query", { name: "Orbit1", match: "prefix" })).count, 111);
        assert.deepEqual((await call(t, "query", { name: "Sun", match: "contains", without: ["Light"] })).hits.map(h => h.name), ["Sun"]);
        assert.deepEqual((await call(t, "query", { active: false })).hits.map(h => h.name), ["SunGlow"]);
    });
    test("a cut result pages with nextCursor; the Agent default page is 250 and one hit more is asked for", async () => {
        const t = await open();
        const r = await call(t, "query", { with: ["LineRenderer"], limit: 5 });
        assert.deepEqual([r.count, r.truncated, r.nextCursor], [5, undefined, r.hits[4].ref]);
        await call(t, "query", {});
        const sent = t.sessions[0].calls.filter(c => c[0] === "query").map(c => c[1].limit);
        assert.deepEqual(sent, [6, 251]);
    });
    test("fields adds one get per hit, picks dotted keys, and caps the limit at 50", async () => {
        const t = await open();
        const r = await call(t, "query", { with: ["LineRenderer"], fields: ["world.position", "parent", "nope"], limit: 120 });
        assert.equal(r.count, 50);
        assert.equal(r.limitCapped, 50);
        assert.deepEqual(r.hits[0].fields, { "world.position": [1, 2, 3], parent: null });
        assert.equal(t.sessions[0].calls.filter(c => c[0] === "get").length, 50);
    });
    test("a hit that vanishes before its get reports the error in fields", async () => {
        const t = await open();
        t.sessions[0].answers.get = { ok: false, code: "not-found", message: "gone" };
        assert.deepEqual((await call(t, "query", { name: "Camera", fields: ["world"] })).hits[0].fields, { error: "gone" });
    });
    test("format text: one line per hit, no Transform, a footer", async () => {
        const t = await open();
        const out = await text(t, "query", { name: "Sun", match: "contains", format: "text" });
        const [sun, glow, footer] = out.split("\n");
        assert.match(sun, /^- Sun \[MeshRenderer\] \[ref=n\d+\]$/);
        assert.match(glow, /^- SunGlow \[Light\] \[ref=n\d+\]$/);
        assert.equal(footer, "# 2 hits");
    });
    test("a malformed bridge query is an error, not a crash", async () => {
        const t = await open();
        t.sessions[0].answers.query = { ok: false, code: "error", message: "bridge.query failed: invalid query" };
        assert.equal((await call(t, "query", {})).code, "session-lost");
    });
});

describe("DW-4.3 inspect by ref and @scenario", () => {
    test("a ref shows ref, parent, activeInHierarchy and world", async () => {
        const t = await open();
        const [hit] = (await call(t, "query", { name: "Sun" })).hits;
        const got = await call(t, "inspect", { id: hit.ref });
        assert.deepEqual([got.ref, got.parent, got.activeInHierarchy], [hit.ref, null, true]);
        assert.deepEqual(got.world.position, [1, 2, 3]);
        assert.deepEqual(t.sessions[0].calls.filter(c => c[0] === "get").at(-1), ["get", hit.ref]);
    });
    test("@scenario reads the scenario fields; a cut is flagged", async () => {
        const t = await open();
        assert.deepEqual(await call(t, "inspect", { id: "@scenario" }), { class: "Main", fields: { speed: 2 } });
        t.sessions[0].answers.scenario = { ok: true, value: { class: "Main", fields: {} }, truncated: true };
        assert.equal((await call(t, "inspect", { id: "@scenario" })).truncated, true);
        t.sessions[0].answers.scenario = { ok: false, code: "not-found", message: "no scenario behaviour is running." };
        assert.equal((await call(t, "inspect", { id: "@scenario" })).code, "not-found");
    });
    test("a path still works and its ref is remembered", async () => {
        const t = await open();
        assert.equal((await call(t, "inspect", { id: "Camera" })).name, "Camera");
    });
});

describe("DW-4.6 stale refs", () => {
    test("a ref this session never issued is not-found and tells the model to re-query", async () => {
        const t = await open();
        const r = await t.toolbox.call("inspect", { id: "n999" });
        assert.equal(r.isError, true);
        assert.equal(parse(r).code, "not-found");
        assert.match(parse(r).message, /query|scene_tree/);
        assert.equal(t.sessions[0].calls.filter(c => c[0] === "get").length, 0, "answered without asking the engine");
    });
    test("a destroyed object's ref is not-found with the same hint", async () => {
        const t = await open();
        const [hit] = (await call(t, "query", { name: "Camera" })).hits;
        t.sessions[0].tree = t.sessions[0].tree.filter(n => n.name !== "Camera");
        const r = await call(t, "inspect", { id: hit.ref });
        assert.equal(r.code, "not-found");
        assert.match(r.message, /destroyed.*query/);
    });
    test("a ref from an earlier session is refused after the scenario is opened again", async () => {
        const t = await open();
        const [hit] = (await call(t, "query", { name: "Camera" })).hits;
        await t.toolbox.call("scenario_open", { src: "ok.zip" });
        assert.equal((await call(t, "inspect", { id: hit.ref })).code, "not-found");
        await call(t, "scene_tree", {});
        assert.equal((await call(t, "inspect", { id: hit.ref })).name, "Camera");
    });
    test("a ref from before session_close is refused by a new session", async () => {
        const t = await open();
        const [hit] = (await call(t, "query", { name: "Camera" })).hits;
        await t.toolbox.call("session_close", {});
        await t.toolbox.call("scenario_open", { src: "ok.zip" });
        assert.equal((await call(t, "inspect", { id: hit.ref })).code, "not-found");
    });
});

describe("not-supported on an engine without the bridge feature", () => {
    for (const [tool, args, feature] of [["query", { name: "x" }, "query"], ["inspect", { id: "@scenario" }, "scenario"], ["scene_tree", {}, "ref"]]) {
        test(`${tool} names the missing feature and the fix`, async () => {
            const t = await open({ answers: { features: { ok: true, value: [] } } });
            const r = await t.toolbox.call(tool, args);
            assert.equal(r.isError, true);
            assert.equal(parse(r).code, "not-supported");
            assert.match(parse(r).message, new RegExp(`"${feature}".*release:local`));
        });
    }
    test("an engine whose bridge has no features property is the same as an empty list", async () => {
        const t = await open({ answers: { features: { ok: true, value: [] } } });
        assert.equal((await call(t, "inspect", { id: "Camera" })).name, "Camera", "path inspect needs no feature");
    });
    test("the features answer is read once per session", async () => {
        const t = await open();
        await call(t, "query", {});
        await call(t, "query", {});
        assert.equal(t.sessions[0].calls.filter(c => c[0] === "features").length, 1);
    });
});

describe("DW-4.4 scene_tree text and ref paging", () => {
    test("text lines: indent per level, components without Transform, ref, inactive; footer", async () => {
        const t = await open();
        const out = await text(t, "scene_tree", { format: "text", limit: 1000 });
        const lines = out.split("\n");
        assert.match(lines[0], /^- Camera \[Camera\] \[ref=n\d+\]$/);
        assert.match(lines[1], /^- Sun \[MeshRenderer\] \[ref=n\d+\]$/);
        assert.match(lines[2], /^  - SunGlow \[Light\] \[ref=n\d+\] \(inactive\)$/);
        assert.match(lines[3], /^- Orbits \[ref=n\d+\]$/);
        assert.match(lines.at(-1), /^# \d+ of 205 rows$/);
    });
    test("text is at most 40 % of the JSON size for the same rows", async () => {
        const t = await open({ tree: bigTree(400) });
        const json = await text(t, "scene_tree", { limit: 1000 });
        const compact = await text(t, "scene_tree", { limit: 1000, format: "text" });
        assert.ok(compact.length <= json.length * 0.4, `${compact.length} vs ${json.length}`);
    });
    test("text carries nextCursor and cursorReset notes", async () => {
        const t = await open({ tree: bigTree(10) });
        const first = await text(t, "scene_tree", { limit: 4, format: "text" });
        const next = first.match(/# nextCursor (n\d+)/)[1];
        const second = await text(t, "scene_tree", { limit: 4, format: "text", cursor: next });
        assert.ok(!second.includes("cursorReset"));
        t.sessions[0].tree = [node("Fresh")];
        assert.match(await text(t, "scene_tree", { format: "text", cursor: next }), /# cursorReset/);
    });
    test("paging by ref neither skips nor repeats while the scene grows", async () => {
        const t = await open({ tree: bigTree(60) });
        const seen = [];
        let cursor;
        let step = 0;
        do {
            const page = await call(t, "scene_tree", { limit: 10, ...(cursor ? { cursor } : {}) });
            seen.push(...page.rows.map(r => r.id));
            cursor = page.nextCursor;
            if (step++ === 1) {
                const holder = t.sessions[0].tree[1];
                holder.children.unshift(node("Early"));
                holder.children.push(node("Late"));
                t.sessions[0].tree.unshift(node("First"));
            }
            assert.equal(page.cursorReset, undefined);
        } while (cursor);
        assert.equal(new Set(seen).size, seen.length, "no repeats");
        const original = ["Camera", "Holder", ...Array.from({ length: 60 }, (_, i) => `Holder/Item${i}`)];
        assert.deepEqual(seen.filter(id => original.includes(id)), original, "no skips, in order");
        assert.ok(seen.includes("Late"));
        assert.ok(!seen.includes("Early") && !seen.includes("First"), "rows inserted behind the cursor are not replayed");
    });
    test("a destroyed cursor object restarts at the top with cursorReset", async () => {
        const t = await open({ tree: bigTree(30) });
        const first = await call(t, "scene_tree", { limit: 5 });
        const gone = t.sessions[0].tree[1].children.findIndex(c => c.ref === first.nextCursor);
        t.sessions[0].tree[1].children.splice(gone, 1);
        const again = await call(t, "scene_tree", { limit: 5, cursor: first.nextCursor });
        assert.equal(again.cursorReset, true);
        assert.equal(again.offset, 0);
        assert.equal(again.rows[0].id, "Camera");
    });
    test("rows carry refs and a cursor ref of the page is accepted", async () => {
        const t = await open();
        const page = await call(t, "scene_tree", { limit: 2 });
        assert.match(page.rows[0].ref, /^n\d+$/);
        assert.equal(page.nextCursor, page.rows[1].ref);
    });
});

describe("DW-4.5 file output", () => {
    const READS = [
        ["scene_tree", {}, s => assert.equal(s.total, 205)],
        ["query", { with: ["LineRenderer"] }, s => assert.equal(s.count, 201)],
        ["logs", {}, s => assert.equal(s.entries, 1)],
    ];
    for (const [tool, args, check] of READS) {
        test(`${tool} writes the full output and answers {file, summary}`, async () => {
            const t = await open();
            const r = await call(t, tool, { ...args, file: `out/${tool}.json` });
            assert.deepEqual(Object.keys(r), ["file", "summary"]);
            assert.equal(r.file, join(t.root, "out", `${tool}.json`));
            check(r.summary);
            const written = readFileSync(r.file, "utf8");
            assert.equal(r.summary.bytes, Buffer.byteLength(written));
            const plain = JSON.parse(written);
            if (tool === "scene_tree") assert.equal(plain.rows.length, 205, "every row, not one page");
            if (tool === "query") assert.equal(plain.hits.length, 201);
        });
    }
    test("scene_tree and query files hold the text format when asked", async () => {
        const t = await open();
        const r = await call(t, "scene_tree", { format: "text", file: "tree.txt" });
        assert.match(readFileSync(r.file, "utf8"), /^- Camera/);
        const q = await call(t, "query", { with: ["LineRenderer"], format: "text", file: "hits.txt" });
        assert.equal(readFileSync(q.file, "utf8").split("\n").length, 202);
    });
    test("scenario_run writes the report and still returns the requested shots", async () => {
        const t = fakeToolbox();
        const r = await t.toolbox.call("scenario_run", { src: "ok.zip", frames: 3, shots: [1], file: "run.json" });
        const [first, image] = r.content;
        const answer = JSON.parse(first.text);
        assert.equal(answer.summary.status, "ok");
        assert.equal(answer.summary.shots, 1);
        assert.equal(image.type, "image");
        assert.equal(JSON.parse(readFileSync(answer.file, "utf8")).status, "ok");
    });
    test("a bad scenario_run file is refused before any browser starts", async () => {
        const t = fakeToolbox();
        const r = await call(t, "scenario_run", { src: "ok.zip", file: "../x.json" });
        assert.equal(r.code, "bad-input");
        assert.equal(t.sessions.length, 0);
    });
    test("a failing call writes no file", async () => {
        const t = fakeToolbox();
        const r = await call(t, "scene_tree", { file: "never.json" });
        assert.equal(r.code, "no-session");
        assert.ok(!existsSync(join(t.root, "never.json")));
    });

    const refused = async (file, why) => {
        const t = await open();
        const r = await t.toolbox.call("scene_tree", { file });
        assert.equal(r.isError, true, why ?? file);
        assert.equal(parse(r).code, "bad-input", why ?? file);
        return t;
    };
    test("dot-dot segments are refused, even when they stay inside the root", async () => {
        for (const file of ["../x.json", "a/../x.json", "..\\x.json", "a\\..\\..\\x.json"]) await refused(file);
    });
    test("an absolute path outside the roots, another drive, UNC and device paths are refused", async () => {
        const t = await open();
        const outside = join(t.outside, "x.json");
        for (const file of [outside, "Z:\\leak.json", "Z:/leak.json", "C:leak.json", "\\\\server\\share\\x.json", "//server/share/x.json", "\\\\?\\C:\\x.json", "//./nul"]) {
            assert.equal(parse(await t.toolbox.call("scene_tree", { file })).code, "bad-input", file);
        }
        assert.ok(!existsSync(outside));
    });
    test("URL schemes, stream names, NUL, device names and other extensions are refused", async () => {
        for (const file of ["file:///tmp/x.json", "x.json:evil", "x\0.json", "nul.json", "CON.txt", "run.mjs", "x.exe", "noext", ".json.bat"]) await refused(file);
    });
    test("a symlink or junction inside the root pointing outside is refused, before and after it exists", async () => {
        const t = await open();
        symlinkSync(t.outside, join(t.root, "link"), LINK);
        for (const file of ["link/x.json", "link/new/x.json"]) assert.equal(parse(await t.toolbox.call("scene_tree", { file })).code, "bad-input", file);
        assert.ok(!existsSync(join(t.outside, "x.json")) && !existsSync(join(t.outside, "new")));
    });
    test("a symlink target file is refused", async () => {
        const t = await open();
        writeFileSync(join(t.outside, "target.json"), "keep");
        try {
            symlinkSync(join(t.outside, "target.json"), join(t.root, "l.json"), "file");
        } catch {
            return; // creating a file symlink needs a privilege some Windows accounts lack
        }
        assert.equal(parse(await t.toolbox.call("scene_tree", { file: "l.json" })).code, "bad-input");
        assert.equal(readFileSync(join(t.outside, "target.json"), "utf8"), "keep");
    });
    test("an existing file the tools did not write is never overwritten; a directory is refused", async () => {
        const t = await open();
        writeFileSync(join(t.root, "mine.json"), "precious");
        mkdirSync(join(t.root, "dir.json"));
        for (const file of ["mine.json", "dir.json", "ok.zip"]) assert.equal(parse(await t.toolbox.call("scene_tree", { file })).code, "bad-input", file);
        assert.equal(readFileSync(join(t.root, "mine.json"), "utf8"), "precious");
    });
    test("a file the tools wrote can be replaced by the next call", async () => {
        const t = await open();
        await call(t, "scene_tree", { file: "again.json", limit: 1 });
        const second = await call(t, "scene_tree", { file: "again.json", limit: 2 });
        assert.equal(JSON.parse(readFileSync(second.file, "utf8")).count, 2);
    });
    test("a parent that is a file is refused, not an internal error", async () => {
        const t = await open();
        writeFileSync(join(t.root, "plain.txt"), "x");
        assert.equal(parse(await t.toolbox.call("scene_tree", { file: "plain.txt/x.json" })).code, "bad-input");
    });
    test("check and write refuse a parent that is a file", () => {
        const ws = workspace();
        writeFileSync(join(ws.root, "plain.txt"), "x");
        const writer = createOutputWriter(realRoots([ws.root]));
        assert.throws(() => writer.check("plain.txt/x.json"), { code: "bad-input" });
        assert.throws(() => writer.write("plain.txt/deep/x.json", "1"), { code: "bad-input" });
    });
    test("an absolute path inside a root is allowed", async () => {
        const t = await open();
        const r = await call(t, "query", { name: "Sun", file: join(t.root, "abs.json") });
        assert.equal(r.file, join(t.root, "abs.json"));
    });
});

describe("output writer", () => {
    test("the second root is allowed and a relative path starts at the first", () => {
        const a = workspace();
        const b = workspace();
        const writer = createOutputWriter(realRoots([a.root, b.root]));
        assert.equal(writer.write("one.txt", "1"), join(a.root, "one.txt"));
        assert.equal(writer.write(join(b.root, "two.md"), "2"), join(b.root, "two.md"));
    });
    test("check refuses without creating anything", () => {
        const ws = workspace();
        const writer = createOutputWriter(realRoots([ws.root]));
        writer.check("new/dir/x.json");
        assert.ok(!existsSync(join(ws.root, "new")));
        assert.throws(() => writer.check("../x.json"), { code: "bad-input" });
    });
});
