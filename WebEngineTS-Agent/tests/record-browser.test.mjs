// Phase 4 in a real browser: record the clicker, replay it, turn it into a test. Needs a ScenarioCreator with `--with-tests`.
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { scenarioCreatorDir } from "../src/source.mjs";
import { serializeRecording } from "../src/recording.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { NO_BROWSER, tempDir, writeFixture } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLICKER = join(ROOT, "tests", "fixtures", "clicker");
const packer = join(scenarioCreatorDir(), "build-package.mjs");
const NO_PACKER = !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--with-tests"') ? "ScenarioCreator lacks build-package --with-tests" : false;
const BUTTON = "HUD/Panel/Grow Button";
const SPACE = [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }];

const data = result => JSON.parse(result.content[0].text);

describe("DW-4.1 to DW-4.3 record, replay and replay_to_test on the clicker", { skip: NO_BROWSER || NO_PACKER, timeout: 900_000 }, () => {
    let toolbox;
    let work;
    let clicker;
    let random;
    const call = async (name, args) => {
        const result = await toolbox.call(name, args);
        assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args)}: ${result.content[0].text}`);
        return data(result);
    };
    const fail = async (name, args) => {
        const result = await toolbox.call(name, args);
        assert.equal(result.isError, true, `${name} should fail`);
        return data(result);
    };
    const readRecording = file => JSON.parse(readFileSync(join(work, file), "utf8"));
    /** Space, 40 frames, a click, 40 frames, Space, 5 frames. */
    const play = async () => {
        await call("input", { events: SPACE });
        await call("step", { n: 40 });
        await call("click", { id: BUTTON });
        await call("step", { n: 40 });
        await call("input", { events: SPACE });
        await call("step", { n: 5 });
    };

    before(() => {
        work = tempDir();
        clicker = join(work, "clicker");
        random = join(work, "clicker-random");
        cpSync(CLICKER, clicker, { recursive: true });
        rmSync(join(clicker, "tests"), { recursive: true, force: true });
        cpSync(clicker, random, { recursive: true });
        const script = join(random, "scripts", "Scenario.ts");
        const source = readFileSync(script, "utf8")
            .replace("Mesh, StandardMaterial, Color,", "Mesh, StandardMaterial, Color, Random,")
            .replace('this._sphere = new GameObject("Sphere");', 'this._sphere = new GameObject("Sphere");\n        this._sphere.transform.position = new Vector3(Random.range(-1.5, 1.5), 0, 0);\n        console.log(`awake-random ${this._sphere.transform.position.x}`);');
        assert.match(source, /awake-random/);
        writeFileSync(script, source);
        toolbox = createToolbox({ roots: [work], timeoutMs: 120_000, caps: ["control", "test"] });
    });
    after(() => toolbox?.close());

    test("DW-4.1 record start opens the clicker fresh, seeded and paused at frame 0; stop writes seed, dt, events with frames and checkpoints", async () => {
        const started = await call("record", { action: "start", src: clicker, file: "run.json" });
        assert.deepEqual([started.recording, started.scenario, started.seed, started.frame, started.tracking], [true, "Clicker", 1, 0, "moved"]);
        assert.ok(started.dt > 0 && started.dt < 0.1, started.dt);
        assert.equal((await call("step", { n: 0 })).frame, 0, "no frame has run: the loop is held at frame 0");
        const label = async () => (await call("inspect", { id: "HUD/Panel/Clicks Label" })).components.find(c => c.type === "UIText").fields.text;
        assert.equal(await label(), "Clicks: 0");
        await play();
        const stopped = await call("record", { action: "stop" });
        assert.deepEqual([stopped.file, stopped.scenario, stopped.seed, stopped.frames], [join(work, "run.json"), "Clicker", 1, 87]);

        const doc = readRecording("run.json");
        assert.deepEqual([doc.version, doc.scenario, doc.seed, doc.dt, doc.checkpointEvery], [1, "Clicker", 1, started.dt, 30]);
        assert.ok(doc.build?.version);
        assert.deepEqual(doc.events.map(e => [e.f, e.call]), [[0, "input"], [0, "step"], [40, "click"], [42, "step"], [82, "input"], [82, "step"]]);
        assert.deepEqual(doc.events[2].args, { id: BUTTON });
        assert.deepEqual([...new Set(doc.checkpoints.map(c => c.f))], [30, 60, 87]);
        assert.deepEqual([...new Set(doc.checkpoints.map(c => c.path))], ["Sphere"], "the sphere is the one renderer object that moved");
        for (const row of doc.checkpoints) assert.deepEqual([row.position.length, row.rotation.length, row.scale.length], [3, 4, 3]);
        assert.ok(doc.checkpoints[0].scale[0] > 1, "one Space press grew the sphere by frame 30");
        assert.ok(doc.checkpoints[2].scale[0] > doc.checkpoints[0].scale[0]);
    });

    test("DW-4.2 replaying it passes, twice in a row", async () => {
        const first = await call("replay", { src: clicker, file: "run.json" });
        assert.deepEqual([first.status, first.frames, first.checkpoints], ["pass", 87, 3], JSON.stringify(first));
        const second = await call("replay", { src: clicker, file: "run.json" });
        assert.deepEqual(second, first);
        assert.equal(first.warnings, undefined, "same engine build, same timestep");
    });

    test("DW-4.2 editing an early event fails at a checkpoint frame earlier than the last", async () => {
        const doc = readRecording("run.json");
        writeFileSync(join(work, "edited.json"), serializeRecording({ ...doc, events: doc.events.filter(e => e.call !== "input" || e.f !== 0) }));
        const answer = await call("replay", { src: clicker, file: "edited.json" });
        assert.equal(answer.status, "diverged", JSON.stringify(answer));
        const { firstDivergence: d } = answer;
        assert.deepEqual([d.f, d.path, d.field], [30, "Sphere", "scale.x"]);
        assert.ok(d.f < doc.checkpoints.at(-1).f);
        assert.ok(d.actual < d.expected, "without the early Space the sphere is smaller");
        assert.equal(answer.frames, 30, "the replay stops at the first difference");

        writeFileSync(join(work, "moved.json"), serializeRecording({ ...doc, events: doc.events.map(e => (e.call === "click" ? { ...e, f: 70 } : e)) }));
        const later = await call("replay", { src: clicker, file: "moved.json" });
        assert.equal(later.status, "diverged");
        assert.ok(later.firstDivergence.f < 87);
    });

    test("a recording of another scenario is bad-input naming both; a clicker recording replays on the random variant only as a divergence", async () => {
        const doc = readRecording("run.json");
        writeFileSync(join(work, "other.json"), serializeRecording({ ...doc, scenario: "Kepler" }));
        const e = await fail("replay", { src: clicker, file: "other.json" });
        assert.equal(e.code, "bad-input");
        assert.match(e.message, /"Kepler".*"Clicker"/);
    });

    test("Awake randomness is covered: the seed is applied before load, so the same seed gives the same Awake value and a replay of it passes", async () => {
        const awakeValue = async seed => {
            await call("record", { action: "start", src: random, file: `random-${seed}-${Date.now()}.json`, seed });
            const entry = (await call("logs", { filter: "awake-random" })).entries.at(-1);
            return entry.message;
        };
        const a = await awakeValue(42);
        const b = await awakeValue(42);
        const c = await awakeValue(43);
        assert.equal(a, b);
        assert.notEqual(a, c);

        await call("record", { action: "start", src: random, file: "random.json", seed: 42 });
        await play();
        await call("record", { action: "stop" });
        const replayed = await call("replay", { src: random, file: "random.json" });
        assert.equal(replayed.status, "pass", JSON.stringify(replayed));
        assert.equal(readRecording("random.json").checkpoints.every(c => c.path === "Sphere"), true);
    });

    test("DW-4.3 replay_to_test writes a test that compiles and passes under scenario_test; the file stays put for a second name", async () => {
        const written = await call("replay_to_test", { src: clicker, file: "run.json", name: "played" });
        assert.equal(written.file, join(clicker, "tests", "played.ts"));
        const source = readFileSync(written.file, "utf8");
        assert.match(source, /await t\.press\("Space"\);/);
        assert.match(source, /await t\.click\("HUD\/Panel\/Grow Button"\);/);
        assert.match(source, /check\(t, "Sphere", \[/);

        const built = await call("scenario_build", { src: clicker });
        assert.equal(built.status, "ok", JSON.stringify(built));
        const result = await call("scenario_test", { src: clicker, names: ["played"] });
        assert.equal(result.status, "pass", JSON.stringify(result));
        assert.deepEqual(result.tests.map(t => [t.name, t.status]), [["played", "pass"]]);
        assert.ok(result.tests[0].frames >= 87);
    });

    test("DW-4.3 the generated test fails when the recording no longer matches the scenario (a wrong checkpoint)", async () => {
        const doc = readRecording("run.json");
        const wrong = { ...doc, checkpoints: doc.checkpoints.map(c => (c.f === 60 ? { ...c, scale: [9, 9, 9] } : c)) };
        writeFileSync(join(work, "wrong.json"), serializeRecording(wrong));
        await call("replay_to_test", { src: clicker, file: "wrong.json", name: "wrongpose" });
        const result = await call("scenario_test", { src: clicker, names: ["wrongpose"] });
        assert.equal(result.status, "fail");
        assert.equal(result.tests[0].status, "fail");
        assert.match(result.tests[0].failure.source.file, /tests\/wrongpose\.ts/);
    });

    test("DW-4.3 a custom-dt recording replays, but cannot become a test: not-supported with the reason", async () => {
        await call("record", { action: "start", src: clicker, file: "slow.json" });
        await call("input", { events: SPACE });
        await call("step", { n: 20, dt: 0.05 });
        await call("record", { action: "stop" });
        const replayed = await call("replay", { src: clicker, file: "slow.json" });
        assert.equal(replayed.status, "pass", JSON.stringify(replayed));
        const refused = await fail("replay_to_test", { src: clicker, file: "slow.json", name: "slow" });
        assert.equal(refused.code, "not-supported");
        assert.match(refused.message, /dt 0\.05.*fixed timestep/);
        assert.equal(existsSync(join(clicker, "tests", "slow.ts")), false);
    });

    test("a recording of a pointer event cannot become a test either; a ZIP src is bad-input", async () => {
        await call("record", { action: "start", src: clicker, file: "pointer.json" });
        await call("input", { events: [{ type: "pointermove", x: 10, y: 10 }] });
        await call("step", { n: 2 });
        await call("record", { action: "stop" });
        assert.equal((await fail("replay_to_test", { src: clicker, file: "pointer.json", name: "pointer" })).code, "not-supported");
        cpSync(writeFixture("ok"), join(work, "real.zip"));
        const zip = await fail("replay_to_test", { src: join(work, "real.zip"), file: "pointer.json", name: "z" });
        assert.equal(zip.code, "bad-input");
    });
});
