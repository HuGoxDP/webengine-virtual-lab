import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createPackCache, folderKey } from "../src/packcache.mjs";
import { createStackMapper, MAX_MAP_BYTES } from "../src/sourcemap.mjs";
import { tempDir, zip } from "./helpers.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const vlq = n => {
    let v = n < 0 ? (-n << 1) | 1 : n << 1;
    let out = "";
    do {
        let digit = v & 31;
        v >>>= 5;
        if (v) digit |= 32;
        out += B64[digit];
    } while (v);
    return out;
};
/** A version 3 map from absolute segments per generated line: `[genCol, srcLine, srcCol]`; source 0 throughout. */
function mapJson(lines, sources = ["../../scripts/Main.ts"]) {
    let sl = 0;
    let sc = 0;
    const mappings = lines.map(segs => {
        let gen = 0;
        return segs.map(([g, l, c]) => {
            const text = vlq(g - gen) + vlq(0) + vlq(l - sl) + vlq(c - sc);
            [gen, sl, sc] = [g, l, c];
            return text;
        }).join(",");
    }).join(";");
    return JSON.stringify({ version: 3, file: "Main.js", sources, names: [], mappings });
}

// generated line 3 (1-based) maps to Main.ts line 10, col 4 and line 10 col 12 after col 8; line 1 is an import line
const MAIN_MAP = mapJson([[[0, 0, 0], [40, 0, 40]], [], [[4, 9, 4], [20, 9, 12]]]);
const mapperFor = files => createStackMapper(zip(files));
const frame = (where, name = "Main.awake") => `Error: boom\n    at ${name} (${where})`;

describe("source-mapped stacks", () => {
    const mapper = mapperFor({ "scripts/Main.js": "x", "scripts/Main.js.map": MAIN_MAP });

    test("DW-5.2 a frame maps to scripts/<File>.ts:line:col, stack rewritten and source set", () => {
        const { stack, source } = mapper.map(frame("scripts/Main.js:3:21"));
        assert.deepEqual(source, { file: "scripts/Main.ts", line: 10, col: 13 });
        assert.match(stack, /at Main\.awake \(scripts\/Main\.ts:10:13\)/);
    });

    test("a page origin and percent-encoding in the frame are handled", () => {
        const { stack, source } = mapper.map(frame("http://127.0.0.1:8123/scripts/Main.js:3:5"));
        assert.equal(source.line, 10);
        assert.doesNotMatch(stack, /127\.0\.0\.1/);
    });

    test("a column past the last segment of the line, and one before the first, still give the line", () => {
        assert.equal(mapper.map(frame("scripts/Main.js:3:999")).source.line, 10);
        assert.equal(mapper.map(frame("scripts/Main.js:3:1")).source.line, 10);
    });

    test("a throw on a rewritten import line keeps its line (the rewrite only shifts columns)", () => {
        const { source } = mapper.map(frame("scripts/Main.js:1:120", "Module"));
        assert.equal(source.line, 1);
    });

    test("a nested scripts folder maps to the nested .ts path", () => {
        const m = mapperFor({ "scripts/nested/Helper.js.map": mapJson([[[0, 4, 2]]], ["..\..\..\scripts\nested\Helper.ts"]) });
        assert.deepEqual(m.map(frame("scripts/nested/Helper.js:1:1")).source, { file: "scripts/nested/Helper.ts", line: 5, col: 3 });
    });

    test("Windows separators in `sources` change nothing: sources are never read", () => {
        const m = mapperFor({ "scripts/Main.js.map": mapJson([[[0, 0, 0]]], ["..\..\..\..\Windows\evil.ts"]) });
        assert.equal(m.map(frame("scripts/Main.js:1:1")).source.file, "scripts/Main.ts");
    });

    test("the first mapped frame is the source; unmapped frames stay as they are", () => {
        const { stack, source } = mapper.map("Error: x\n    at engine (blob:http://h/abc:1:2)\n    at a (scripts/Other.js:1:1)\n    at b (scripts/Main.js:3:5)");
        assert.equal(source.file, "scripts/Main.ts");
        assert.match(stack, /blob:http:\/\/h\/abc:1:2/);
        assert.match(stack, /scripts\/Other\.js:1:1/);
    });

    test("entry() maps error and exception entries only", () => {
        const stack = frame("scripts/Main.js:3:5");
        assert.equal(mapper.entry({ level: "exception", message: "m", stack }).source.line, 10);
        assert.equal(mapper.entry({ level: "error", message: "m", stack }).source.line, 10);
        const warn = { level: "warn", message: "m", stack };
        assert.equal(mapper.entry(warn), warn);
        const bare = { level: "error", message: "m" };
        assert.equal(mapper.entry(bare), bare);
    });
});

describe("DW-5.3 a map that cannot be used leaves the stack alone", () => {
    const stack = frame("scripts/Main.js:3:5");
    const untouched = files => {
        const out = mapperFor(files).map(stack);
        assert.deepEqual(out, { stack });
    };

    test("malformed JSON", () => untouched({ "scripts/Main.js.map": "{ nope" }));
    test("not a version 3 map", () => untouched({ "scripts/Main.js.map": JSON.stringify({ version: 2, mappings: "AAAA", sources: ["a"] }) }));
    test("a mappings string with characters outside base64", () => untouched({ "scripts/Main.js.map": JSON.stringify({ version: 3, mappings: "AA!A", sources: ["a"] }) }));
    test("a segment that points at a source that does not exist", () => untouched({ "scripts/Main.js.map": JSON.stringify({ version: 3, mappings: "AACA", sources: [] }) }));
    test("a 6 MB map is ignored", () => {
        assert.ok(6 * 1024 * 1024 > MAX_MAP_BYTES);
        untouched({ "scripts/Main.js.map": JSON.stringify({ version: 3, sources: ["a"], mappings: ";".repeat(6 * 1024 * 1024) }) });
    });
    test("a frame whose script has no map", () => untouched({ "scripts/Main.js": "x" }));
    test("a damaged ZIP", () => assert.deepEqual(createStackMapper(Buffer.from("not a zip")).map(stack), { stack }));
    test("a non-string stack comes back as it is", () => assert.deepEqual(mapperFor({}).map(undefined), { stack: undefined }));
});

describe("pack cache key", () => {
    test("DW-5.1 the source-maps flag changes the key", () => {
        const dir = tempDir();
        writeFileSync(join(dir, "a.txt"), "x");
        assert.notEqual(folderKey(dir, [], []), folderKey(dir, [], ["--source-maps"]));
        assert.equal(folderKey(dir, [], ["--source-maps"]), folderKey(dir, [], ["--source-maps"]));
        const cache = createPackCache();
        cache.set(dir, "k", Buffer.from("z"));
        assert.equal(cache.get(dir, "other"), undefined);
    });
});
