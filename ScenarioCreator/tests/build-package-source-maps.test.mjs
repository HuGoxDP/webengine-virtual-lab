// `build-package.mjs --source-maps`: one .js.map per script in the ZIP, and the default build stays map-free.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { rootDir } from "./helpers.mjs";

const tar = process.env.SystemRoot ? path.join(process.env.SystemRoot, "System32", "tar.exe") : "tar";
const tmp = () => mkdtempSync(path.join(tmpdir(), "pack-maps-"));
const names = (zip) => execFileSync(tar, ["-tf", zip], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean).sort();
const read = (zip, name) => execFileSync(tar, ["-xOf", zip, name], { encoding: "utf8" });

function scenario() {
    const dir = path.join(tmp(), "Maps");
    mkdirSync(path.join(dir, "scripts", "nested"), { recursive: true });
    writeFileSync(path.join(dir, "scripts", "Main.ts"), `import { ScenarioBehaviour } from "WebEngineTS";
import { helper } from "./nested/Helper";
export default class Main extends ScenarioBehaviour { awake() { helper(); } }
`);
    writeFileSync(path.join(dir, "scripts", "nested", "Helper.ts"), "export function helper(): number { return 1; }\n");
    return dir;
}

const pack = (dir, ...flags) => {
    const out = path.join(tmp(), "out.zip");
    const run = spawnSync(process.execPath, [path.join(rootDir, "build-package.mjs"), "--dir", dir, "--out", out, ...flags], { cwd: rootDir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return out;
};

test("DW-5.1 default build holds no maps; --source-maps adds one .js.map per script and nothing else", () => {
    const dir = scenario();
    const plain = names(pack(dir));
    const mapped = names(pack(dir, "--source-maps"));
    assert.deepEqual(plain.filter((n) => n.endsWith(".map")), []);
    assert.deepEqual(mapped.filter((n) => n.endsWith(".map")), ["scripts/Main.js.map", "scripts/nested/Helper.js.map"]);
    assert.deepEqual(mapped.filter((n) => !n.endsWith(".map")), plain);
});

test("DW-5.1 the compiled scripts of both builds differ only by the sourceMappingURL line", () => {
    const dir = scenario();
    const plain = pack(dir);
    const mapped = pack(dir, "--source-maps");
    for (const name of ["scripts/Main.js", "scripts/nested/Helper.js"]) {
        const without = read(plain, name);
        assert.doesNotMatch(without, /sourceMappingURL/);
        assert.equal(read(mapped, name).replace(/\r?\n?\/\/# sourceMappingURL=.*\s*$/, ""), without.replace(/\r?\n$/, ""));
    }
    assert.equal(read(plain, "manifest.json"), read(mapped, "manifest.json"));
});

test("the map of a nested script names its TypeScript source", () => {
    const map = JSON.parse(read(pack(scenario(), "--source-maps"), "scripts/nested/Helper.js.map"));
    assert.equal(map.version, 3);
    assert.match(map.sources[0].replaceAll("\\", "/"), /scripts\/nested\/Helper\.ts$/);
});
