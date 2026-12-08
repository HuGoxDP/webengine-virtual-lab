// Shared test plumbing: a stored-ZIP writer and scenario fixtures that need no compiler.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

export const MANIFEST = JSON.stringify({
    manifestVersion: "1.0", id: "fixture", name: "Fixture", version: "1.0.0",
    entryPoint: "Main.js", assets: [], metadata: { scripts: ["scripts/Main.js"] },
});

const scenario = awakeBody => `import { ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer, Mesh, StandardMaterial, Debug, Vector3, ScriptableBehaviour, Time, Random, Input, KeyCode } from "WebEngineTS";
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

export const fixture = body => zip({ "manifest.json": MANIFEST, "scripts/Main.js": scenario(body) });

export const FIXTURES = {
    ok: () => fixture(CUBE),
    logsError: () => fixture(`${CUBE}\n        Debug.error("fixture reported a problem");`),
    throwsInAwake: () => fixture(`        throw new Error("boom from awake");`),
    // update never returns
    hangsInUpdate: () => fixture(`${CUBE}
        class Hang extends ScriptableBehaviour { update() { for (;;); } }
        cube.addComponent(Hang);`),
    // every frame burns 400 ms: progressing, but slowly
    slowUpdate: () => fixture(`${CUBE}
        class Slow extends ScriptableBehaviour { update() { const end = performance.now() + 400; while (performance.now() < end); } }
        cube.addComponent(Slow);`),
    setsTimeScale: () => fixture(`${CUBE}
        Time.timeScale = 0.25;
        Debug.log("timeScale=" + Time.timeScale);`),
    logsTimeScale: () => fixture(`${CUBE}
        Debug.log("timeScale=" + Time.timeScale);`),
    // logs one Random value per Space press
    logsRandomOnSpace: () => fixture(`${CUBE}
        class Roll extends ScriptableBehaviour { update() { if (Input.getKeyDown(KeyCode.Space)) Debug.log("roll " + Random.value); } }
        cube.addComponent(Roll);`),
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

/** Profile dirs (`wetools-profile-<pid>-*`) in the temp dir; all of them, or one process's. */
export const profileDirs = pid => readdirSync(tmpdir()).filter(n => n.startsWith(pid === undefined ? "wetools-profile-" : `wetools-profile-${pid}-`));

/** Browser pids recorded in the profile dirs of `pid` (all processes when omitted). */
export const browserPids = pid => profileDirs(pid).flatMap(d => {
    try {
        return [Number(readFileSync(join(tmpdir(), d, "wetools-browser.pid"), "utf8"))];
    } catch {
        return [];
    }
});

/** Collects every browser pid that shows up for `pid` until stopped (a kill removes the dir with its pid file). */
export function watchBrowserPids(pid) {
    const seen = new Set();
    const timer = setInterval(() => browserPids(pid).forEach(p => seen.add(p)), 50);
    return { seen, stop: () => clearInterval(timer) };
}

/** True while a process with this pid exists. */
export function alive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === "EPERM";
    }
}

/** Polls until `fn()` is true or `ms` pass. */
export async function until(fn, ms = 10_000) {
    const end = Date.now() + ms;
    while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 200));
    return fn();
}

/** A scenario folder on disk from { relative/path: text }; returns its path. */
export function writeFolder(files) {
    const dir = tempDir();
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, name)), { recursive: true });
        writeFileSync(join(dir, name), text);
    }
    return dir;
}
