// Phase 3 in a real browser: live lint rules, visible {why}, scenario_test filters.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { scenarioCreatorDir } from "../src/source.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { MANIFEST, NO_BROWSER, fixture, tempDir, zip } from "./helpers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packer = join(scenarioCreatorDir(), "build-package.mjs");
const NO_PACKER = !existsSync(packer) || !readFileSync(packer, "utf8").includes('"--with-tests"') ? "ScenarioCreator lacks build-package --with-tests" : false;
const data = result => JSON.parse(result.content[0].text);

const SCENE = `
        const cam = new GameObject("Main Camera");
        cam.addComponent(Camera);
        cam.transform.position = new Vector3(0, 0, -4);
        const make = (name, parent) => {
            const go = new GameObject(name);
            go.addComponent(MeshFilter).sharedMesh = Mesh.createCube();
            go.addComponent(MeshRenderer).sharedMaterial = new StandardMaterial();
            if (parent) go.transform.setParent(parent.transform);
            return go;
        };
        const room = new GameObject("Room");
        const lamp = make("Lamp", room);
        make("Flat").transform.localScale = new Vector3(1, 0, 1);
        make("Twin"); make("Twin");
        make("Broken").transform.localScale = new Vector3(NaN, 1, 1);
        room.setActive(false);`;

describe("DW-3.3 / DW-3.4 live lint and why in a real browser", { skip: NO_BROWSER, timeout: 300_000 }, () => {
    let toolbox;
    let dir;
    const call = async (name, args) => data(await toolbox.call(name, args));
    before(() => {
        dir = tempDir();
        writeFileSync(join(dir, "scene.zip"), fixture(SCENE));
        toolbox = createToolbox({ roots: [dir], timeoutMs: 120_000, caps: ["test"], env: { ...process.env, WETOOLS_LINT_DRAWCALLS: "0" } });
    });
    after(() => toolbox?.close());

    test("DW-3.3 NaN scale, duplicate siblings, no light and the draw-call budget are reported with paths", async () => {
        const r = await call("scenario_lint", { src: "scene.zip", live: true, frames: 3 });
        const by = rule => r.findings.filter(f => f.rule === rule);
        assert.deepEqual(by("bad-scale").map(f => f.path).sort(), ["Broken", "Flat"]);
        assert.equal(by("dup-sibling")[0].path, "Twin[1]");
        assert.equal(by("no-light").length, 1);
        assert.equal(by("no-camera").length, 0);
        assert.equal(r.live.status, "checked");
    });

    test("DW-3.4 an object under an inactive parent, a zero-scale object, and the pinned unchecked list", async () => {
        const open = await call("scenario_open", { src: "scene.zip" });
        assert.equal(open.status, "open");
        await call("wait_frames", { n: 2 });
        const lamp = await call("visible", { why: "Room/Lamp" });
        assert.equal(lamp.firstFailing, "inactive-parent");
        assert.match(lamp.checks.find(c => c.id === "inactive-parent").detail, /Room/);
        const flat = await call("visible", { why: "Flat" });
        assert.equal(flat.firstFailing, "zero-scale", JSON.stringify(flat));
        assert.deepEqual(lamp.unchecked, ["renderer-disabled", "layer-culled", "transparent"]);
        assert.equal((await call("visible", { why: "Nope" })).code, "not-found");
    });
});

describe("DW-3.3 camera, MissingComponent and budgets in a real browser", { skip: NO_BROWSER, timeout: 300_000 }, () => {
    let dir;
    before(() => {
        dir = tempDir();
        const script = body => `import { ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer, Mesh, StandardMaterial, SceneSerializer, Texture2D, Vector3 } from "WebEngineTS";
export default class Main extends ScenarioBehaviour { async awake() {${body}} }`;
        const pack = body => zip({ "manifest.json": MANIFEST, "scripts/Main.js": script(body) });
        writeFileSync(join(dir, "nocam.zip"), pack('new GameObject("Sun").addComponent(DirectionalLight);'));
        writeFileSync(join(dir, "missing.zip"), pack(`
            const cam = new GameObject("Main Camera"); cam.addComponent(Camera);
            new GameObject("Sun").addComponent(DirectionalLight);
            SceneSerializer.deserializeGameObject({ name: "Ghost", active: true, children: [],
                transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, scale: { x: 1, y: 1, z: 1 } },
                components: [{ type: "NoSuchComponentType", fields: { a: 1 } }] });`));
        writeFileSync(join(dir, "cube.zip"), pack(`
            new GameObject("Main Camera").addComponent(Camera);
            new GameObject("Sun").addComponent(DirectionalLight);
            const tex = new Texture2D(256, 256);
            const cube = new GameObject("Cube");
            cube.addComponent(MeshFilter).sharedMesh = Mesh.createCube();
            const mat = new StandardMaterial();
            cube.addComponent(MeshRenderer).sharedMaterial = mat;
            globalThis.__keepTexture = tex;`));
    });
    const lint = async (src, env = {}) => {
        const toolbox = createToolbox({ roots: [dir], timeoutMs: 120_000, caps: ["test"], env: { ...process.env, ...env } });
        try {
            return data(await toolbox.call("scenario_lint", { src, live: true, frames: 3 }));
        } finally {
            await toolbox.close();
        }
    };
    const ids = r => r.findings.map(f => f.rule);

    test("DW-3.3 a scene without a camera reports no-camera", async () => {
        const r = await lint("nocam.zip");
        assert.ok(ids(r).includes("no-camera"), JSON.stringify(r));
        assert.ok(!ids(r).includes("no-light"));
    });
    test("DW-3.3 an unregistered component type becomes a MissingComponent finding with the object path", async () => {
        const r = await lint("missing.zip");
        const f = r.findings.find(x => x.rule === "missing-component");
        assert.equal(f?.path, "Ghost", JSON.stringify(r));
    });
    test("DW-3.3 draw-call and texture budgets trip when set to 0", async () => {
        const r = await lint("cube.zip", { WETOOLS_LINT_DRAWCALLS: "0", WETOOLS_LINT_TEXTURE_MB: "0" });
        assert.ok(ids(r).includes("drawcall-budget"), JSON.stringify(r));
        assert.ok(ids(r).includes("texture-budget"), JSON.stringify(r));
        assert.ok(!ids(await lint("cube.zip")).some(id => id.endsWith("-budget")));
    });
});

describe("DW-3.5 scenario_test filters in a real browser", { skip: NO_BROWSER || NO_PACKER, timeout: 600_000 }, () => {
    let toolbox;
    let dir;
    before(() => {
        const work = tempDir();
        dir = join(work, "three");
        cpSync(join(ROOT, "tests", "fixtures", "clicker"), dir, { recursive: true });
        rmSync(join(dir, "tests"), { recursive: true, force: true });
        mkdirSync(join(dir, "tests"));
        writeFileSync(join(dir, "tests", "Three.ts"), `import { ScenarioTest } from "WebEngineTS";
ScenarioTest.define("one", async t => { t.expect(1).toBe(1); });
ScenarioTest.define("two fails", async t => { t.expect(1).toBe(2); });
ScenarioTest.define("three", async t => { t.expect(2).toBe(2); });
`);
        toolbox = createToolbox({ roots: [work], timeoutMs: 120_000, caps: ["test"] });
    });
    after(() => toolbox?.close());

    test("DW-3.5 include failing returns only the failing test, names selects", async () => {
        const failing = data(await toolbox.call("scenario_test", { src: dir, include: "failing" }));
        assert.deepEqual(failing.tests.map(t => t.name), ["two fails"]);
        assert.deepEqual([failing.passed, failing.failed], [2, 1]);
        const picked = data(await toolbox.call("scenario_test", { src: dir, names: ["three", "one"] }));
        assert.deepEqual(picked.tests.map(t => [t.name, t.status]), [["one", "pass"], ["three", "pass"]]);
    });
});
