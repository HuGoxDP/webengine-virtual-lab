// Phase 5 in a real browser: golden images, the perf baseline and numbered frames on the clicker. Needs a ScenarioCreator with `--engine-types`.
import assert from "node:assert/strict";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { scenarioCreatorDir } from "../src/source.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { NO_BROWSER, tempDir, writeFixture } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLICKER = join(ROOT, "tests", "fixtures", "clicker");
const packer = join(scenarioCreatorDir(), "build-package.mjs");
const NO_PACKER = !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--engine-types"') ? "ScenarioCreator lacks build-package --dir/--out" : false;
const BUTTON = "HUD/Panel/Grow Button";
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const LOOSE = 1000;

const data = result => JSON.parse(result.content[0].text);

describe("DW-5.1 to DW-5.4 gates on the clicker", { skip: NO_BROWSER || NO_PACKER, timeout: 900_000 }, () => {
    let toolbox;
    let work;
    let clicker;
    let golden;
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
    const open = async src => assert.equal((await call("scenario_open", { src })).status, "open");
    /** Opens the clicker, pauses it and runs a few frames, so every capture is of the same frame. */
    const settle = async () => {
        await open(clicker);
        await call("pause", {});
        await call("step", { n: 3 });
    };

    before(() => {
        work = tempDir();
        clicker = join(work, "clicker");
        golden = join(clicker, "tests", "__golden__");
        cpSync(CLICKER, clicker, { recursive: true });
        rmSync(join(clicker, "tests"), { recursive: true, force: true });
        toolbox = createToolbox({ roots: [work], timeoutMs: 120_000, caps: ["control", "test", "profile"] });
    });
    after(() => toolbox?.close());

    test("DW-5.1 update writes the golden and sidecar; the same frame passes with 0 pixels; a clicked, grown sphere fails with a count and a diff PNG", async () => {
        await settle();
        const updated = await call("screenshot_compare", { name: "start", update: true });
        assert.deepEqual([updated.status, updated.updated], ["pass", true]);
        assert.deepEqual(readFileSync(join(golden, "start.png")).subarray(0, 4), PNG_MAGIC);
        const sidecar = JSON.parse(readFileSync(join(golden, "start.json"), "utf8"));
        assert.ok(sidecar.build?.version);
        assert.equal(sidecar.renderer, "software");
        assert.deepEqual(sidecar.size, { width: updated.width, height: updated.height });
        assert.ok(updated.width > 100 && updated.height > 100, `${updated.width}x${updated.height}`);

        const same = await call("screenshot_compare", { name: "start" });
        assert.deepEqual([same.status, same.diffPixels, same.diffPercent], ["pass", 0, 0]);

        assert.equal((await call("click", { id: BUTTON })).clicked, true);
        await call("step", { n: 2 });
        const moved = await call("screenshot_compare", { name: "start" });
        assert.equal(moved.status, "fail", JSON.stringify(moved));
        assert.ok(moved.diffPixels > 100, moved.diffPixels);
        assert.equal(moved.diffPercent, Math.round((moved.diffPixels / (moved.width * moved.height)) * 1e6) / 1e4);
        for (const file of [moved.files.actual, moved.files.diff]) assert.deepEqual(readFileSync(file).subarray(0, 4), PNG_MAGIC);
        assert.deepEqual(readdirSync(golden).sort(), ["start.actual.png", "start.diff.png", "start.json", "start.png"]);

        const allowed = await call("screenshot_compare", { name: "start", maxDiffPercent: Math.min(100, moved.diffPercent + 1) });
        assert.deepEqual([allowed.status, allowed.diffPixels], ["pass", moved.diffPixels]);
        assert.deepEqual(readdirSync(golden).sort(), ["start.json", "start.png"], "a pass clears the stale actual and diff files");
    });

    test("DW-5.1 a golden recorded on another build prints a note; no golden is not-found; an object crop gates a small picture", async () => {
        await settle();
        const sidecar = join(golden, "start.json");
        writeFileSync(sidecar, readFileSync(sidecar, "utf8").replace(/"version": "[^"]*"/, '"version": "0.0.0-older"'));
        const noted = await call("screenshot_compare", { name: "start", maxDiffPercent: 100 });
        assert.match(noted.note, /golden was recorded on engine build 0\.0\.0-older/);

        const missing = await fail("screenshot_compare", { name: "never-recorded" });
        assert.equal(missing.code, "not-found");
        assert.equal(existsSync(join(golden, "never-recorded.png")), false);

        const crop = await call("screenshot_compare", { name: "sphere", object: "Sphere", update: true });
        assert.ok(crop.width < 960 && crop.width > 0, `${crop.width}x${crop.height}`);
        assert.deepEqual([(await call("screenshot_compare", { name: "sphere", object: "Sphere" })).diffPixels], [0]);
        const sized = await call("screenshot_compare", { name: "start", object: "Sphere" });
        assert.equal(sized.status, "fail");
        assert.match(sized.note, /golden is \d+x\d+, the frame is \d+x\d+/);
    });

    test("DW-5.1 a scenario opened from a ZIP is bad-input: goldens need a folder", async () => {
        cpSync(writeFixture("ok"), join(work, "ok.zip"));
        await open(join(work, "ok.zip"));
        const refused = await fail("screenshot_compare", { name: "zipped", update: true });
        assert.equal(refused.code, "bad-input");
        assert.match(refused.message, /scenario folder/);
    });

    test("DW-5.3 the clicker passes its own baseline, and fails naming drawCalls once a mesh is added", async () => {
        const wrote = await call("perf_check", { src: clicker, update: true, frames: 30 });
        assert.deepEqual([wrote.status, wrote.updated], ["pass", true]);
        const file = join(clicker, "tests", "perf.baseline.json");
        const base = JSON.parse(readFileSync(file, "utf8"));
        assert.deepEqual([base.frames, base.drawCalls > 0, base.triangles > 0, typeof base.meanMs], [30, true, true, "number"]);
        assert.ok(base.build?.version);

        const same = await call("perf_check", { src: clicker, tolerancePercent: LOOSE });
        assert.equal(same.status, "pass", JSON.stringify(same));
        assert.deepEqual(same.metrics.map(m => m.name), ["meanMs", "p95Ms", "drawCalls", "triangles", "textures", "vramMb"]);

        const more = join(work, "clicker-more");
        cpSync(clicker, more, { recursive: true });
        const script = join(more, "scripts", "Scenario.ts");
        const source = readFileSync(script, "utf8");
        const anchor = "this._sphere.addComponent(MeshRenderer).sharedMaterial = this._material;";
        assert.ok(source.includes(anchor));
        writeFileSync(script, source.replace(anchor, `${anchor}
        const extra = new GameObject("Extra");
        extra.addComponent(MeshFilter).sharedMesh = Mesh.createSphere();
        extra.addComponent(MeshRenderer).sharedMaterial = this._material;
        extra.transform.position = new Vector3(2, 0, 0);`));
        const worse = await call("perf_check", { src: more, tolerancePercent: LOOSE });
        assert.equal(worse.status, "fail", JSON.stringify(worse));
        assert.ok(worse.failed.includes("drawCalls"), JSON.stringify(worse.failed));
        const row = worse.metrics.find(m => m.name === "drawCalls");
        assert.deepEqual([row.ok, row.actual > row.baseline], [false, true]);
    });

    test("DW-5.3 no baseline is not-found", async () => {
        const bare = join(work, "clicker-bare");
        cpSync(CLICKER, bare, { recursive: true });
        rmSync(join(bare, "tests"), { recursive: true, force: true });
        assert.equal((await fail("perf_check", { src: bare })).code, "not-found");
    });

    test("DW-5.4 5 frames at every=2 give 5 files and advance the frame counter by 10; count 301 is bad-input", async () => {
        await settle();
        const before = (await call("step", { n: 0 })).frame;
        const r = await call("capture_frames", { every: 2, count: 5, dir: "frames" });
        assert.equal(r.files, 5);
        assert.equal(r.dir, join(work, "frames"));
        assert.equal(r.frame, before + 10);
        assert.equal((await call("step", { n: 0 })).frame, before + 10);
        const names = readdirSync(join(work, "frames")).sort();
        assert.deepEqual(names, ["frame-0001.png", "frame-0002.png", "frame-0003.png", "frame-0004.png", "frame-0005.png"]);
        for (const name of names) assert.deepEqual(readFileSync(join(work, "frames", name)).subarray(0, 4), PNG_MAGIC);
        assert.match(r.ffmpeg, /^ffmpeg -framerate 30 -i ".*frames\/frame-%04d\.png"/);

        const tooMany = await fail("capture_frames", { every: 1, count: 301, dir: "more" });
        assert.equal(tooMany.code, "bad-input");
        assert.equal((await call("step", { n: 0 })).frame, before + 10, "a refused call runs no frame");
        assert.equal(existsSync(join(work, "more")), false);
    });
});
