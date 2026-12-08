// Phase 2 of P4 in a real browser: why on render-state, explore with replay, and the findings each kind of fixture gives.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { createToolbox } from "../src/toolbox.mjs";
import { MANIFEST, NO_BROWSER, tempDir, zip } from "./helpers.mjs";

const data = result => JSON.parse(result.content[0].text);
const IMPORTS = "ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer, Mesh, StandardMaterial, MaterialRenderMode, Color, Vector3, ScriptableBehaviour, Input, KeyCode, Debug";
const pack = body => zip({ "manifest.json": MANIFEST, "scripts/Main.js": `import { ${IMPORTS} } from "WebEngineTS";
export default class Main extends ScenarioBehaviour { async awake() {
    new GameObject("Main Camera").addComponent(Camera);
    new GameObject("Sun").addComponent(DirectionalLight);
    const make = name => { const go = new GameObject(name); go.addComponent(MeshFilter).sharedMesh = Mesh.createCube(); go.addComponent(MeshRenderer).sharedMaterial = new StandardMaterial(); return go; };
    const cube = make("Cube");
${body}
} }` });
const behaviour = update => `    class B extends ScriptableBehaviour { update() { ${update} } }\n    cube.addComponent(B);`;

const FIXTURES = {
    render: pack(`    make("Off").getComponent(MeshRenderer).enabled = false;
    make("Hidden").layer = 3;
    cube.getComponent(Camera) ?? null;
    const m = new StandardMaterial(); m.renderMode = MaterialRenderMode.Fade; m.albedoColor = new Color(1, 1, 1, 0);
    make("Clear").getComponent(MeshRenderer).sharedMaterial = m;
    const f = new StandardMaterial(); f.renderMode = MaterialRenderMode.Fade; f.albedoColor = new Color(1, 1, 1, 0.4);
    make("Faint").getComponent(MeshRenderer).sharedMaterial = f;
    Camera.main.cullingMask = 1;`),
    clean: pack(behaviour("if (Input.getKeyDown(KeyCode.Space)) Debug.log('space');")),
    boom: pack(behaviour("if (Input.getKeyDown(KeyCode.KeyG)) throw new Error('boom on G');")),
    nan: pack(behaviour("if (Input.getKeyDown(KeyCode.KeyN)) this.transform.position = new Vector3(NaN, 0, 0);")),
    runaway: pack(behaviour("if (Input.getKeyDown(KeyCode.KeyR)) this.transform.position = new Vector3(5e7, 0, 0);")),
    nocam: zip({ "manifest.json": MANIFEST, "scripts/Main.js": `import { ScenarioBehaviour, GameObject, DirectionalLight } from "WebEngineTS";
export default class Main extends ScenarioBehaviour { async awake() { new GameObject("Sun").addComponent(DirectionalLight); } }` }),
};

describe("DW-2.1 / DW-2.2 / DW-2.3 in a real browser", { skip: NO_BROWSER, timeout: 900_000 }, () => {
    let toolbox;
    let dir;
    const call = async (name, args) => data(await toolbox.call(name, args));
    before(() => {
        dir = tempDir();
        for (const [name, bytes] of Object.entries(FIXTURES)) writeFileSync(join(dir, `${name}.zip`), bytes);
        toolbox = createToolbox({ roots: [dir], timeoutMs: 120_000, caps: ["control", "test"] });
    });
    after(() => toolbox?.close());

    test("DW-2.1 why reports renderer-disabled, layer-culled and transparent with unchecked empty", async () => {
        assert.equal((await call("scenario_open", { src: "render.zip" })).status, "open");
        await call("wait_frames", { n: 2 });
        const off = await call("visible", { why: "Off" });
        assert.equal(off.firstFailing, "renderer-disabled", JSON.stringify(off));
        assert.deepEqual(off.unchecked, []);
        const hidden = await call("visible", { why: "Hidden" });
        assert.equal(hidden.firstFailing, "layer-culled", JSON.stringify(hidden));
        assert.equal((await call("visible", { why: "Clear" })).firstFailing, "transparent");
        const faint = await call("visible", { why: "Faint" });
        assert.equal(faint.checks.find(c => c.id === "transparent").ok, true);
    });

    test("DW-2.2 explore finds the exception after a key press and replay of the saved file reproduces it", async () => {
        const found = await call("explore", { src: "boom.zip", frames: 600, out: "found" });
        assert.equal(found.findings.length, 1, JSON.stringify(found));
        const [f] = found.findings;
        assert.equal(f.kind, "exception");
        assert.match(f.message, /boom on G/);
        const doc = JSON.parse(readFileSync(f.replay, "utf8"));
        assert.equal(doc.expect.kind, "exception");
        const replayed = await call("replay", { src: "boom.zip", file: f.replay });
        assert.equal(replayed.reproduced, true, JSON.stringify(replayed));
    });

    test("DW-2.2 a clean fixture yields no findings in 600 frames with spike detection off", async () => {
        const r = await call("explore", { src: "clean.zip", frames: 600 });
        assert.deepEqual([r.runs, r.frames, r.findings], [1, 600, []]);
    });

    test("DW-2.3 nan, runaway and lint are found; a replay of each reproduces it", async () => {
        for (const [src, kind] of [["nan.zip", "nan"], ["runaway.zip", "runaway"], ["nocam.zip", "lint"]]) {
            const r = await call("explore", { src, frames: 600, out: "kinds" });
            assert.equal(r.findings[0]?.kind, kind, `${src}: ${JSON.stringify(r)}`);
            const replayed = await call("replay", { src, file: r.findings[0].replay });
            assert.equal(replayed.reproduced, true, `${src}: ${JSON.stringify(replayed)}`);
        }
    });

    test("DW-2.3 the same seed and options give the same findings twice; a spike finding is never reproduced", async () => {
        const run = async () => (await call("explore", { src: "boom.zip", frames: 600, seed: 5, out: "twice" })).findings.map(({ replay, ...rest }) => rest);
        assert.deepEqual(await run(), await run());
        const file = join(dir, "spike.json");
        const doc = JSON.parse(readFileSync((await call("explore", { src: "boom.zip", frames: 600, out: "twice" })).findings[0].replay, "utf8"));
        writeFileSync(file, JSON.stringify({ ...doc, expect: { kind: "spike", message: "x" } }));
        const r = await call("replay", { src: "boom.zip", file: "spike.json" });
        assert.equal(r.reproduced, false);
        assert.match(r.warnings.join(" "), /spike/);
    });
});
