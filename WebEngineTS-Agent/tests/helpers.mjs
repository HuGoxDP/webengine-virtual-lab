// Shared test plumbing: a stored-ZIP writer and scenario fixtures that need no compiler.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";

/** Tests that need a real browser skip when `WETOOLS_BROWSER=0`. */
export const NO_BROWSER = process.env.WETOOLS_BROWSER === "0" ? "WETOOLS_BROWSER=0" : false;

export const tempDir = () => mkdtempSync(join(tmpdir(), "webengine-agent-test-"));

/** A ZIP (stored, no compression) of `{ path: text }`. */
export function zip(files) {
    const parts = [];
    const central = [];
    let offset = 0;
    for (const [name, text] of Object.entries(files)) {
        const data = Buffer.from(text);
        const nameBytes = Buffer.from(name);
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(20, 4);
        header.writeUInt32LE(crc32(data), 14);
        header.writeUInt32LE(data.length, 18);
        header.writeUInt32LE(data.length, 22);
        header.writeUInt16LE(nameBytes.length, 26);
        const entry = Buffer.concat([header, nameBytes, data]);
        const dir = Buffer.alloc(46);
        dir.writeUInt32LE(0x02014b50, 0);
        dir.writeUInt16LE(20, 4);
        dir.writeUInt16LE(20, 6);
        dir.writeUInt32LE(crc32(data), 16);
        dir.writeUInt32LE(data.length, 20);
        dir.writeUInt32LE(data.length, 24);
        dir.writeUInt16LE(nameBytes.length, 28);
        dir.writeUInt32LE(offset, 42);
        central.push(Buffer.concat([dir, nameBytes]));
        parts.push(entry);
        offset += entry.length;
    }
    const centralBytes = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(centralBytes.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, centralBytes, end]);
}

const MANIFEST = JSON.stringify({
    manifestVersion: "1.0", id: "fixture", name: "Fixture", version: "1.0.0",
    entryPoint: "Main.js", assets: [], metadata: { scripts: ["scripts/Main.js"] },
});

const scenario = awakeBody => `import { ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer, Mesh, StandardMaterial, Debug, Vector3 } from "WebEngineTS";
export default class Main extends ScenarioBehaviour {
    async awake() {
${awakeBody}
    }
}`;

const CUBE = `
        const cam = new GameObject("Main Camera");
        cam.addComponent(Camera);
        cam.transform.position = new Vector3(0, 0, -4);
        new GameObject("Sun").addComponent(DirectionalLight);
        const cube = new GameObject("Cube");
        cube.addComponent(MeshFilter).sharedMesh = Mesh.createCube();
        cube.addComponent(MeshRenderer).sharedMaterial = new StandardMaterial();
        Debug.log("fixture ready");`;

const fixture = body => zip({ "manifest.json": MANIFEST, "scripts/Main.js": scenario(body) });

export const FIXTURES = {
    ok: () => fixture(CUBE),
    logsError: () => fixture(`${CUBE}\n        Debug.error("fixture reported a problem");`),
    throwsInAwake: () => fixture(`        throw new Error("boom from awake");`),
    neverLoads: () => fixture(`        await new Promise(() => {});`),
    // 450 extra objects under one parent, for paging.
    manyObjects: () => fixture(`${CUBE}
        const holder = new GameObject("Holder");
        for (let i = 0; i < 450; i++) new GameObject("Item" + i).transform.setParent(holder.transform);`),
    noManifest: () => zip({ "scripts/Main.js": scenario(CUBE) }),
};

/** Writes a fixture ZIP into a fresh temp dir; returns its path. */
export function writeFixture(name, fileName = "scenario.zip") {
    const path = join(tempDir(), fileName);
    writeFileSync(path, FIXTURES[name]());
    return path;
}

/** An io object for `main()` that collects what it prints. */
export function captureIo(env = {}) {
    const out = [];
    const err = [];
    return { stdout: { write: s => out.push(s) }, stderr: { write: s => err.push(s) }, env: { ...process.env, ...env }, out, err };
}
