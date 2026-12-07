// `build-package.mjs --with-tests`: compiled `tests/*.js` join the ZIP; the default build ignores `tests/`.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { rootDir } from "./helpers.mjs";

const tar = process.env.SystemRoot ? path.join(process.env.SystemRoot, "System32", "tar.exe") : "tar";
const tmp = () => mkdtempSync(path.join(tmpdir(), "pack-tests-"));
const names = (zip) => execFileSync(tar, ["-tf", zip], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean).filter((n) => !n.endsWith("/")).sort();
const read = (zip, name) => execFileSync(tar, ["-xOf", zip, name], { encoding: "utf8" });

function scenario({ tests = true } = {}) {
    const dir = path.join(tmp(), "WithTests");
    mkdirSync(path.join(dir, "scripts"), { recursive: true });
    writeFileSync(path.join(dir, "scripts", "Main.ts"), `import { ScenarioBehaviour } from "WebEngineTS";
export class Counter { value = 1; }
export default class Main extends ScenarioBehaviour { awake() { new Counter(); } }
`);
    if (tests) {
        mkdirSync(path.join(dir, "tests"));
        writeFileSync(path.join(dir, "tests", "Counter.ts"), `import { ScenarioTest } from "WebEngineTS";
import { Counter } from "../scripts/Main.js";
ScenarioTest.define("counter starts at one", async t => { t.expect(new Counter().value).toBe(1); });
`);
    }
    return dir;
}

const pack = (dir, ...flags) => {
    const out = path.join(tmp(), "out.zip");
    const run = spawnSync(process.execPath, [path.join(rootDir, "build-package.mjs"), "--dir", dir, "--out", out, ...flags], { cwd: rootDir, encoding: "utf8" });
    return { out, run };
};
const ok = (dir, ...flags) => {
    const { out, run } = pack(dir, ...flags);
    assert.equal(run.status, 0, run.stderr + run.stdout);
    return out;
};

test("DW-5.1 the default build ignores tests/: every entry equals the build of the same scenario without tests/", () => {
    const withDir = ok(scenario());
    const withoutDir = ok(scenario({ tests: false }));
    assert.deepEqual(names(withDir), names(withoutDir));
    for (const name of names(withDir)) if (name !== "manifest.json") assert.equal(read(withDir, name), read(withoutDir, name), name);
});

test("DW-5.1 --with-tests adds tests/Counter.js and leaves every other entry as it was", () => {
    const dir = scenario();
    const plain = ok(dir);
    const full = ok(dir, "--with-tests");
    assert.deepEqual(names(full).filter((n) => !n.startsWith("tests/")), names(plain));
    assert.deepEqual(names(full).filter((n) => n.startsWith("tests/")), ["tests/Counter.js"]);
    for (const name of names(plain)) assert.equal(read(full, name), read(plain, name), name);
    assert.match(read(full, "tests/Counter.js"), /ScenarioTest\.define\("counter starts at one"/);
    assert.match(read(full, "tests/Counter.js"), /\.\.\/scripts\/Main\.js/);
});

test("DW-5.1 --with-tests --source-maps adds tests/Counter.js.map naming the TypeScript source", () => {
    const zip = ok(scenario(), "--with-tests", "--source-maps");
    assert.deepEqual(names(zip).filter((n) => n.startsWith("tests/")), ["tests/Counter.js", "tests/Counter.js.map"]);
    assert.ok(names(zip).includes("scripts/Main.js.map"));
    assert.match(JSON.parse(read(zip, "tests/Counter.js.map")).sources[0].replaceAll("\\", "/"), /tests\/Counter\.ts$/);
});

test("--with-tests on a scenario without tests/ packs exactly like the default", () => {
    const dir = scenario({ tests: false });
    assert.deepEqual(names(ok(dir, "--with-tests")), names(ok(dir)));
});

test("a type error in a test file fails the build with its file name", () => {
    const dir = scenario();
    writeFileSync(path.join(dir, "tests", "Broken.ts"), `const n: number = "no";\nexport {};\n`);
    const { run } = pack(dir, "--with-tests");
    assert.notEqual(run.status, 0);
    assert.match(run.stdout + run.stderr, /Broken\.ts/);
    assert.equal(pack(dir).run.status, 0, "the default build never reads tests/");
    rmSync(dir, { recursive: true, force: true });
});
