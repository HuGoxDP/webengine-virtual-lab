// Phase 4 in a real browser: drive the clicker scenario (pause, click, step, input), crop an object, and the Chromium fallback.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createSession } from "../src/session.mjs";
import { scenarioCreatorDir } from "../src/source.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { NO_BROWSER, tempDir, writeFixture } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(ROOT, "tests", "fixtures");
const packer = join(scenarioCreatorDir(), "build-package.mjs");
const NO_PACKER = !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--engine-types"') ? "ScenarioCreator lacks build-package --dir/--out" : false;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BUTTON = "HUD/Panel/Grow Button";
const LABEL = "HUD/Panel/Clicks Label";

const data = result => JSON.parse(result.content[0].text);

describe("DW-4.2 and DW-4.3 clicker scenario", { skip: NO_BROWSER || NO_PACKER, timeout: 400_000 }, () => {
    let toolbox;
    const call = async (name, args) => {
        const result = await toolbox.call(name, args);
        assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args)}: ${result.content[0].text}`);
        return result;
    };
    const label = async () => data(await call("inspect", { id: LABEL })).components.find(c => c.type === "UIText").fields.text;
    const open = async () => assert.equal(data(await call("scenario_open", { src: "clicker" })).status, "open");
    const space = async () => {
        await call("input", { events: [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }] });
        assert.equal(data(await call("step", { n: 1 })).ran, 1);
    };

    before(async () => {
        toolbox = createToolbox({ roots: [FIXTURES], timeoutMs: 120_000, caps: ["control"] });
        const opened = data(await call("scenario_open", { src: "clicker" }));
        assert.equal(opened.status, "open", JSON.stringify(opened));
    });
    after(() => toolbox?.close());

    test("DW-4.2 pause, click the button by path, step 1: the label reads Clicks: 1", async () => {
        await open();
        assert.equal(await label(), "Clicks: 0");
        assert.equal(data(await call("pause", {})).paused, true);
        const clicked = data(await call("click", { id: BUTTON }));
        assert.equal(clicked.clicked, true, JSON.stringify(clicked));
        assert.equal(data(await call("step", { n: 1 })).ran, 1);
        assert.equal(await label(), "Clicks: 1");
    });

    test("DW-4.2 input Space and step 1 count one click each: Clicks: 1, then Clicks: 2", async () => {
        await open();
        await call("pause", {});
        assert.deepEqual(data(await call("input", { events: [{ type: "keydown", key: "Space" }, { type: "keyup", key: "Space" }] })), { queued: 2 });
        await call("step", { n: 1 });
        assert.equal(await label(), "Clicks: 1");
        await space();
        assert.equal(await label(), "Clicks: 2");
    });

    test("a clicked button stays selected, so Space also submits it (engine behaviour): click then Space is Clicks: 3", async () => {
        await open();
        await call("pause", {});
        await call("click", { id: BUTTON });
        await space();
        assert.equal(await label(), "Clicks: 3");
    });

    test("a click by ref from query works; a click on the sphere is a refusal (not-ui), not an error", async () => {
        await open();
        await call("pause", {});
        const hit = data(await call("query", { name: "Grow Button" })).hits[0];
        assert.equal(data(await call("click", { id: hit.ref })).clicked, true);
        await call("step", { n: 1 });
        assert.equal(await label(), "Clicks: 1");
        const sphere = data(await call("click", { id: "Sphere" }));
        assert.deepEqual([sphere.clicked, sphere.reason], [false, "not-ui"]);
    });

    test("DW-4.2 wait_frames on a paused loop is refused at once; pause false resumes, pause true pauses again", async () => {
        await call("pause", {});
        const refused = await toolbox.call("wait_frames", { n: 2 });
        assert.equal(refused.isError, true);
        assert.equal(data(refused).code, "not-supported");
        assert.deepEqual(data(await call("wait_frames", { n: 2, pause: false, timeScale: 1 })), { waited: 2, timeScale: 1 });
        assert.deepEqual(data(await call("wait_frames", { n: 2, pause: true })), { waited: 2, paused: true });
        assert.equal(data(await toolbox.call("click", { id: "n99999" })).code, "not-found");
        await call("resume", {});
    });

    test("visible lists the sphere with a screen box, nearest first, in text and json", async () => {
        const json = data(await call("visible", {}));
        const sphere = json.hits.find(h => h.path === "Sphere");
        assert.ok(sphere, JSON.stringify(json));
        assert.ok(sphere.rect.w > 0 && sphere.rect.h > 0);
        assert.match((await call("visible", { format: "text" })).content[0].text, /^- Sphere \[ref=n\d+\] /m);
    });

    test("DW-4.3 screenshot {object} returns a small PNG of that object; camera and size work; width 5000 is bad-input", async () => {
        const shot = await call("screenshot", { object: "Sphere", width: 128, height: 128 });
        const meta = data(shot);
        const png = Buffer.from(shot.content[1].data, "base64");
        assert.deepEqual(png.subarray(0, 8), PNG);
        assert.ok(meta.width <= 128 && meta.height <= 128 && meta.width > 0, JSON.stringify(meta));
        const page = Buffer.from((await call("screenshot", {})).content[1].data, "base64");
        assert.ok(png.length < page.length, `object shot ${png.length} bytes, page ${page.length}`);

        const camera = data(await call("screenshot", { camera: "Main Camera", width: 100 }));
        assert.ok(camera.width <= 100 && camera.width > 0, JSON.stringify(camera));

        const tooBig = await toolbox.call("screenshot", { object: "Sphere", width: 5000 });
        assert.equal(tooBig.isError, true);
        assert.equal(data(tooBig).code, "bad-input");
        assert.equal(data(await toolbox.call("screenshot", { object: "NoSuchObject" })).code, "not-found");
    });
});

describe("DW-4.4 Chromium fallback", { skip: NO_BROWSER, timeout: 180_000 }, () => {
    test("WETOOLS_BROWSER_CHANNEL=none starts Playwright's Chromium and runs a scenario", async () => {
        const session = await createSession({ timeoutMs: 60_000, env: { ...process.env, WETOOLS_BROWSER_CHANNEL: "none" } });
        try {
            assert.equal(session.browser, "chromium");
            const loaded = await session.load(writeFixture("ok"));
            assert.equal(loaded.ok, true, JSON.stringify(loaded));
            assert.deepEqual((await session.screenshot()).subarray(0, 8), PNG);
        } finally {
            await session.close();
        }
    });

    test("no Chromium and no Edge (channel none, empty browsers path): exit 2 with one actionable message", () => {
        const empty = join(tempDir(), "no-browsers");
        mkdirSync(empty);
        const done = spawnSync(process.execPath, [join(ROOT, "bin", "scenario-run.mjs"), writeFixture("ok"), "--timeout", "10000"],
            { encoding: "utf8", env: { ...process.env, WETOOLS_BROWSER_CHANNEL: "none", PLAYWRIGHT_BROWSERS_PATH: empty } });
        assert.equal(done.status, 2, done.stderr);
        assert.match(done.stderr, /Install Microsoft Edge/);
        assert.match(done.stderr, /playwright install chromium/);
        assert.match(done.stderr, /WETOOLS_BROWSER_PATH/);
    });
});
