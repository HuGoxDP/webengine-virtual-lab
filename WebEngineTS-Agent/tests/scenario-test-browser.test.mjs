// Phase 5 in a real browser: scenario_test on the clicker and lamp fixtures and on variants made from them, profile and mutate on Kepler.
// Needs a ScenarioCreator with `--with-tests` (WETOOLS_SCENARIO_CREATOR or the sibling folder).
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createSession } from "../src/session.mjs";
import { scenarioCreatorDir } from "../src/source.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { NO_BROWSER, tempDir } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(ROOT, "tests", "fixtures");
const creator = scenarioCreatorDir();
const packer = join(creator, "build-package.mjs");
const NO_PACKER = !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--with-tests"') ? "ScenarioCreator lacks build-package --with-tests" : false;
const KEPLER = join(creator, "Scenarios", "Kepler");
const SPEED_SLIDER = "UI Canvas/Slider Швидкість, × кругової/Slider.value";

const data = result => JSON.parse(result.content[0].text);
const SKIP = NO_BROWSER || NO_PACKER;

const VARIANTS = `import { ScenarioTest } from "WebEngineTS";

ScenarioTest.define("passes", async t => {
    t.expect(1 + 1).toBe(2);
});

ScenarioTest.define("wrong on purpose", async t => {
    await t.frames(1);
    t.expect(1 + 1).toBe(3);
});

ScenarioTest.define("throws", async t => {
    await t.frames(1);
    throw new Error("boom");
});

ScenarioTest.define("needs too many frames", async t => {
    await t.frames(100);
});

ScenarioTest.define("passes again", async t => {
    t.expect(t.find("Sphere").activeSelf).toBeTruthy();
});
`;
const lineOf = (text, needle) => text.split("\n").findIndex(l => l.includes(needle)) + 1;

describe("DW-5.2 scenario_test in a real browser", { skip: SKIP, timeout: 600_000 }, () => {
    let toolbox;
    let work;
    const call = async (name, args) => {
        const result = await toolbox.call(name, args);
        assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args)}: ${result.content[0].text}`);
        return result;
    };
    const variant = (name, edit) => {
        const dir = join(work, name);
        cpSync(join(FIXTURES, "clicker"), dir, { recursive: true });
        rmSync(join(dir, "tests"), { recursive: true, force: true });
        edit(dir);
        return dir;
    };
    const addTests = (dir, file, text) => {
        mkdirSync(join(dir, "tests"), { recursive: true });
        writeFileSync(join(dir, "tests", file), text);
    };

    before(() => {
        work = tempDir();
        toolbox = createToolbox({ roots: [FIXTURES, work], timeoutMs: 120_000, caps: ["test"] });
    });
    after(() => toolbox?.close());

    test("DW-5.2 the clicker scenario's tests pass", async () => {
        const result = data(await call("scenario_test", { src: "clicker" }));
        assert.equal(result.status, "pass", JSON.stringify(result));
        assert.deepEqual(result.tests.map(t => [t.name, t.status]), [
            ["Space counts one click", "pass"],
            ["clicking the button counts one click and grows the sphere", "pass"],
        ]);
        assert.deepEqual([result.passed, result.failed], [2, 0]);
        assert.ok(result.tests.every(t => t.frames > 0 && t.ms >= 0));
    });

    test("DW-5.2 the lamp scenario's tests pass", async () => {
        const result = data(await call("scenario_test", { src: "lamp" }));
        assert.equal(result.status, "pass", JSON.stringify(result));
        assert.deepEqual([result.passed, result.failed, result.tests.length], [3, 0, 3]);
    });

    test("DW-5.2 a single test runs by name; the same test twice in a row passes (the scenario is reloaded)", async () => {
        const name = "clicking the button counts one click and grows the sphere";
        for (let i = 0; i < 2; i++) {
            const result = data(await call("scenario_test", { src: "clicker", name }));
            assert.deepEqual([result.status, result.tests.map(t => t.name)], ["pass", [name]]);
        }
        const missing = data(await toolbox.call("scenario_test", { src: "clicker", name: "nope" }));
        assert.equal(missing.code, "not-found");
    });

    test("DW-5.2 a wrong expectation fails with source.file tests/<File>.ts and its line; error and timeout are told apart; the session survives", async () => {
        const dir = variant("variants", d => addTests(d, "Wrong.ts", VARIANTS));
        const result = data(await call("scenario_test", { src: dir, maxFrames: 20 }));
        assert.deepEqual(result.tests.map(t => t.status), ["pass", "fail", "error", "timeout", "pass"], JSON.stringify(result));
        assert.deepEqual([result.status, result.passed, result.failed], ["fail", 2, 3]);

        const wrong = result.tests[1].failure;
        assert.equal(wrong.source.file, "tests/Wrong.ts");
        assert.equal(wrong.source.line, lineOf(VARIANTS, "toBe(3)"));
        assert.ok(wrong.source.col >= 1);
        assert.deepEqual([wrong.expected, wrong.actual], [3, 2]);
        assert.match(wrong.message, /expected 2 to be 3/);
        assert.equal(wrong.stack, undefined);

        const thrown = result.tests[2].failure;
        assert.equal(thrown.source.file, "tests/Wrong.ts");
        assert.equal(thrown.source.line, lineOf(VARIANTS, "throw new Error"));
        assert.match(thrown.message, /Error: boom/);

        assert.match(result.tests[3].failure.message, /more than 20 frames/);
        assert.equal(result.tests[4].status, "pass", "the run went on after a timeout");
        assert.equal(data(await call("scene_tree", { depth: 0, limit: 1 })).total > 0, true, "the session is still usable");
    });

    test("DW-5.2 format text prints one line per test with the failure location", async () => {
        const dir = variant("text", d => addTests(d, "Wrong.ts", VARIANTS));
        const text = (await call("scenario_test", { src: dir, maxFrames: 20, format: "text" })).content[0].text;
        const lines = text.split("\n");
        assert.equal(lines[0], "fail 2 passed, 3 failed");
        assert.match(lines.find(l => l.startsWith("fail    wrong on purpose")), new RegExp(`tests/Wrong\\.ts:${lineOf(VARIANTS, "toBe(3)")}:\\d+ - expected 2 to be 3; expected 3, got 2`));
        assert.ok(lines.some(l => /^timeout\s+needs too many frames/.test(l)));
    });

    test("a scenario without tests/ answers an empty list and a hint", async () => {
        const dir = variant("none", () => {});
        const result = data(await call("scenario_test", { src: dir }));
        assert.deepEqual([result.status, result.passed, result.failed, result.tests], ["pass", 0, 0, []]);
        assert.match(result.hint, /ScenarioTest\.define/);
    });

    test("a test file that does not compile is build-failed with diagnostics naming tests/<File>.ts", async () => {
        const dir = variant("broken", d => addTests(d, "Broken.ts", `import { ScenarioTest } from "WebEngineTS";\nScenarioTest.define("x", async t => { const n: number = "no"; });\n`));
        const result = data(await call("scenario_test", { src: dir }));
        assert.equal(result.status, "build-failed");
        assert.equal(result.diagnostics[0].file, "tests/Broken.ts");
        assert.equal(result.diagnostics[0].line, 2);
    });

    test("scenario_open on a folder with a broken test file still opens: only scenario_test packs tests/", async () => {
        const dir = variant("openbroken", d => addTests(d, "Broken.ts", `const n: number = "no";\nexport {};\n`));
        const opened = data(await call("scenario_open", { src: dir }));
        assert.equal(opened.status, "open");
    });
});

describe("DW-5.3 profile and mutate on Kepler", { skip: SKIP || !existsSync(join(KEPLER, "scripts")) && "no ScenarioCreator/Scenarios/Kepler", timeout: 600_000 }, () => {
    let toolbox;
    const call = async (name, args) => {
        const result = await toolbox.call(name, args);
        assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args)}: ${result.content[0].text}`);
        return result;
    };
    const speed = async () => data(await call("inspect", { id: "@scenario" })).fields._speedFactor;

    before(async () => {
        toolbox = createToolbox({ roots: [creator], timeoutMs: 120_000, caps: ["profile", "mutate", "control"] });
        assert.equal(data(await call("scenario_open", { src: KEPLER })).status, "open");
    });
    after(() => toolbox?.close());

    test("DW-5.3 profile {frames: 60} is a compact summary under 4 KB", async () => {
        const text = (await call("profile", { frames: 60 })).content[0].text;
        assert.ok(Buffer.byteLength(text) < 4096, `${Buffer.byteLength(text)} bytes`);
        const summary = JSON.parse(text);
        assert.equal(summary.frames, 60);
        assert.ok(summary.frameMs.mean > 0 && summary.drawCalls > 0, text);
        assert.ok(Array.isArray(summary.top));
    });

    test("profile leaves a paused loop paused: step still works, and the loop resumes after", async () => {
        await call("pause", {});
        await call("profile", { frames: 3 });
        assert.equal(data(await call("step", { n: 1 })).ran, 1);
        await call("resume", {});
        await call("wait_frames", { n: 2 });
    });

    test("DW-5.3 mutate set changes a field and the next inspect @scenario shows it, with an undoing diff", async () => {
        assert.equal(await speed(), 0.7);
        const { diff } = data(await call("mutate", { op: "set", path: SPEED_SLIDER, value: 0.9 }));
        assert.deepEqual([diff.path, diff.before, diff.after], [SPEED_SLIDER, 0.7, 0.9]);
        assert.equal(await speed(), 0.9);
        await call("mutate", { op: "set", path: SPEED_SLIDER, value: diff.before });
        assert.equal(await speed(), 0.7);
    });

    test("mutate add and remove change a component and answer a diff; an unknown field is not-found", async () => {
        const added = data(await call("mutate", { op: "add", id: "Star", type: "Rigidbody" }));
        assert.equal(added.diff.before, null);
        assert.ok(added.diff.after);
        const removed = data(await call("mutate", { op: "remove", id: "Star", type: "Rigidbody" }));
        assert.ok(removed.diff.before);
        const bad = await toolbox.call("mutate", { op: "set", path: `${SPEED_SLIDER.replace("Slider.value", "Slider.noSuchField")}`, value: 1 });
        assert.equal(bad.isError, true);
        assert.equal(data(bad).code, "not-found");
    });

    test("DW-5.3 a toolbox without --caps mutate has no mutate tool, and its host leaves the scene read-only", async () => {
        const readOnly = createToolbox({ roots: [creator], timeoutMs: 120_000, caps: ["profile"] });
        try {
            assert.ok(!readOnly.tools.some(t => t.name === "mutate"));
            const answer = await readOnly.call("mutate", { op: "set", path: SPEED_SLIDER, value: 1 });
            assert.equal(data(answer).code, "not-found");
            assert.match(data(answer).message, /--caps mutate/);
        } finally {
            await readOnly.close();
        }
        const session = await createSession({ timeoutMs: 60_000 });
        try {
            assert.equal((await session.load(KEPLER)).ok, true);
            const locked = await session.bridge("set", SPEED_SLIDER, 1);
            assert.deepEqual([locked.ok, locked.code], [false, "locked"]);
        } finally {
            await session.close();
        }
    });
});
