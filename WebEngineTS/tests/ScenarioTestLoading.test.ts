import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import JSZip from "jszip";
import { Scenario } from "../src/engine/core/scenario/Scenario";
import { ScenarioBehaviour } from "../src/engine/core/scenario/ScenarioBehaviour";
import { Resources } from "../src/engine/core/assets/Resources";
import { AssetDatabase } from "../src/engine/core/assets/AssetDatabase";
import { ScenarioTest } from "../src/engine/core/testing/ScenarioTest";
import { HostLock } from "../src/engine/core/diagnostics/HostLock";

/** Same Node seam as ScenarioScriptRegistration.test.ts: blob: URLs become data: URLs, engine classes come from a globalThis bridge. */
const BRIDGE = "__p3Engine";

const entry = (tag: string): string =>
    `// ${tag}\nconst { ScenarioBehaviour } = globalThis.${BRIDGE};\nexport default class Main extends ScenarioBehaviour {}\n`;

const testModule = (tag: string, ...names: string[]): string =>
    `// ${tag}\nconst { ScenarioTest } = globalThis.${BRIDGE};\n` +
    names.map(n => `ScenarioTest.define(${JSON.stringify(n)}, async () => {});\n`).join("");

async function loaded(files: Record<string, string>): Promise<Scenario> {
    const zip = new JSZip();
    zip.file("manifest.json", JSON.stringify({
        manifestVersion: "1.0", id: "tests-load", name: "Tests Loading Spec", version: "1.0.0", entryPoint: "main.js",
    }));
    for (const [path, code] of Object.entries(files)) zip.file(path, code);
    const scenario = new Scenario();
    await scenario.loadFromData(await zip.generateAsync({ type: "arraybuffer" }));
    vi.stubGlobal("Blob", class {
        constructor(public parts: unknown[]) {}
        async text(): Promise<string> { return this.parts.map(p => typeof p === "string" ? p : new TextDecoder().decode(p as ArrayBuffer)).join(""); }
    });
    vi.spyOn(URL, "createObjectURL").mockImplementation(
        (blob: Blob | MediaSource) => "data:text/javascript," + encodeURIComponent((blob as unknown as { parts: string[] }).parts.join("")),
    );
    return scenario;
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubGlobal(BRIDGE, { ScenarioBehaviour, ScenarioTest });
    HostLock._resetForTests();
    ScenarioTest._clear();
});

afterEach(() => {
    Scenario.current?.unload();
    Resources.releaseSource();
    AssetDatabase.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    HostLock._resetForTests();
    ScenarioTest._clear();
});

describe("tests/ modules of a scenario ZIP", () => {
    test("DW-3.1 with the bridge open, tests/*.js are imported after the scripts and register with their file", async () => {
        HostLock.open();
        const scenario = await loaded({
            "scripts/main.js": entry("open-1"),
            "tests/B.js": testModule("open-b", "second"),
            "tests/A.js": testModule("open-a", "first"),
        });
        await scenario.run();
        expect(ScenarioTest._list()).toEqual([{ name: "first", file: "tests/A.js" }, { name: "second", file: "tests/B.js" }]);
    });

    test("a test module may import a script by its relative path", async () => {
        HostLock.open();
        const scenario = await loaded({
            "scripts/main.js": entry("rel-1"),
            "scripts/util.js": `globalThis.${BRIDGE}.answer = 42;\nexport const answer = 42;\n`,
            "tests/Uses.js": `import { answer } from "../scripts/util.js";\n` + testModule("rel-t", "uses") + `globalThis.${BRIDGE}.seen = answer;\n`,
        });
        await scenario.run();
        expect((globalThis as Record<string, any>)[BRIDGE].seen).toBe(42);
        expect(ScenarioTest._list()).toEqual([{ name: "uses", file: "tests/Uses.js" }]);
    });

    test("without the bridge the test modules are not read or imported", async () => {
        const scenario = await loaded({ "scripts/main.js": entry("closed-1"), "tests/A.js": testModule("closed-a", "never") });
        await scenario.run();
        expect(ScenarioTest._list()).toEqual([]);
    });

    test("a scenario without tests behaves as before, and tests are not run as scripts", async () => {
        HostLock.open();
        const scenario = await loaded({ "scripts/main.js": entry("plain-1"), "scripts/other.js": "export const x = 1;\n" });
        await scenario.run();
        expect(scenario.isRunning).toBe(true);
        expect(ScenarioTest._list()).toEqual([]);
    });

    test("a test module that throws is logged and skipped; the scenario still runs", async () => {
        HostLock.open();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const scenario = await loaded({
            "scripts/main.js": entry("throw-1"),
            "tests/Bad.js": `throw new Error("bad test module");\n`,
            "tests/Good.js": testModule("throw-g", "good"),
        });
        await scenario.run();
        expect(scenario.isRunning).toBe(true);
        expect(error.mock.calls.some(c => String(c[0]).includes('Test module "tests/Bad.js"'))).toBe(true);
        expect(ScenarioTest._list()).toEqual([{ name: "good", file: "tests/Good.js" }]);
    });

    test("unload clears the registered tests", async () => {
        HostLock.open();
        const scenario = await loaded({ "scripts/main.js": entry("unload-1"), "tests/A.js": testModule("unload-a", "t") });
        await scenario.run();
        expect(ScenarioTest._list()).toHaveLength(1);
        scenario.unload();
        expect(ScenarioTest._list()).toEqual([]);
    });
});
