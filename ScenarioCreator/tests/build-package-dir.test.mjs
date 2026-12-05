// `build-package.mjs --dir <folder> --out <zip>`: pack one folder to a chosen path, nothing else touched.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { rootDir } from "./helpers.mjs";

const pack = (...args) => spawnSync(process.execPath, [path.join(rootDir, "build-package.mjs"), ...args], { cwd: rootDir, encoding: "utf8" });
const tmp = () => mkdtempSync(path.join(tmpdir(), "pack-dir-"));
const zipNames = (file) => readFileSync(file).toString("latin1");

function scenarioOutsideRepo(source) {
    const dir = path.join(tmp(), "Outside");
    mkdirSync(path.join(dir, "scripts"), { recursive: true });
    writeFileSync(path.join(dir, "scripts", "Main.ts"), source);
    return dir;
}

test("--dir packs a folder inside the repo to exactly the chosen path", () => {
    const out = path.join(tmp(), "nested", "kepler.zip");
    const run = pack("--dir", path.join(rootDir, "Scenarios", "Kepler"), "--out", out);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(existsSync(out));
    assert.match(zipNames(out), /manifest\.json/);
    assert.equal(existsSync(path.join(rootDir, "Scenarios", "Kepler", "dist")), false, "staging dir is removed");
});

test("--dir compiles a folder outside the repo against the installed engine typings", () => {
    const dir = scenarioOutsideRepo(`import { ScenarioBehaviour } from "WebEngineTS";
export default class Main extends ScenarioBehaviour {}
`);
    const out = path.join(tmp(), "outside.zip");
    const run = pack("--dir", dir, "--out", out);
    assert.equal(run.status, 0, run.stderr);
    assert.match(zipNames(out), /scripts\/Main\.js/);
});

test("--engine-types picks the typings the folder compiles against", () => {
    const dir = scenarioOutsideRepo(`import { ScenarioBehaviour, OnlyInCustomTypings } from "WebEngineTS";
export default class Main extends ScenarioBehaviour { x = OnlyInCustomTypings; }
`);
    const types = path.join(tmp(), "Custom.d.ts");
    writeFileSync(types, `export declare class ScenarioBehaviour {}\nexport declare const OnlyInCustomTypings: number;\n`);
    const out = path.join(tmp(), "custom.zip");
    assert.equal(pack("--dir", dir, "--out", out, "--engine-types", types).status, 0);
    assert.notEqual(pack("--dir", dir, "--out", out).status, 0, "the installed typings lack that export");
});

test("--dir needs --out, a scripts folder, and a value", () => {
    assert.notEqual(pack("--dir", path.join(rootDir, "Scenarios", "Kepler")).status, 0);
    assert.notEqual(pack("--out", path.join(tmp(), "x.zip")).status, 0);
    const empty = pack("--dir", tmp(), "--out", path.join(tmp(), "x.zip"));
    assert.notEqual(empty.status, 0);
    assert.match(empty.stderr, /no scripts\/ folder/);
    assert.notEqual(pack("--dir").status, 0);
});
