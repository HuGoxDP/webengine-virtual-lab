import { test, expect } from "vitest";
import { Scenario } from "../../src/engine/core/scenario/Scenario";
import { ScenarioBehaviour } from "../../src/engine/core/scenario/ScenarioBehaviour";

const log: string[] = [];
class E extends ScenarioBehaviour {
    ready = false;
    async awake() { await new Promise(r => setTimeout(r, 200)); this.ready = true; }
    start() { log.push("start ready=" + this.ready); }
    update() { if (!this.ready) log.push("update-before-awake"); }
}
const manifest = { schema: 1, id: "x", entry: "scripts/main.js", scripts: [{ path: "scripts/main.js", url: "main.js" }], assets: [] };

test("start/update wait for awake", async () => {
    const s: any = new Scenario();
    const files: any = { "https://cdn.test/f/scenario.json": JSON.stringify(manifest), "https://cdn.test/f/main.js": "export default 1" };
    await s.loadFromManifestUrl("https://cdn.test/f/scenario.json", { fetch: async (u: string) => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(files[u]).buffer, json: async () => JSON.parse(files[u]) }) });
    s._prelinkAllScripts = async () => {};
    s._preloadCriticalAssets = async () => {};
    s._importRemainingScripts = async () => {};
    s._loadEntryScene = async () => {};
    s._loadEntryPoint = async () => new E();
    const p = s.run();
    for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 20)); if (s.isRunning) s._onUpdate(); }
    await p;
    console.log("isRunning-during", log);
    expect(log).toEqual([]);
});
