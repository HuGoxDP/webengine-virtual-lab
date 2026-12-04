import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import JSZip from "jszip";
import { Scenario } from "../src/engine/core/scenario/Scenario";
import { ScenarioBehaviour } from "../src/engine/core/scenario/ScenarioBehaviour";
import { Resources } from "../src/engine/core/assets/Resources";
import { AssetDatabase } from "../src/engine/core/assets/AssetDatabase";

/**
 * C4r8 parity (DW-1.3, DW-1.4): the engine's `Scenario.run()` imports every
 * pre-linked script — the entry first, the rest in sorted path order, each
 * module once — the way the editor already did. These two tests pin the
 * behaviour a *clean* and a *dirty* scenario exhibit on top of
 * `ScenarioScriptRegistration.test.ts`, which pins the component-registration
 * consequences (AC-1/AC-2).
 *
 * The Node seam is copied from the sibling test, not imported from it: a real
 * ZIP through `loadFromData`, `URL.createObjectURL` handing out `data:` URLs
 * carrying the rewritten source (Node imports them natively, once per URL,
 * like the browser's module cache), and the scripts taking their engine
 * classes from a `globalThis` bridge. Every module source carries a unique
 * tag, because Node caches by URL and no two tests may share one.
 */

const BRIDGE = "__parityEngine";

/** The module evaluation order, recorded by each tagged test module. */
declare global {
    var __parityOrder: string[];
}

/**
 * An entry module that statically imports the given other scripts.
 * `recordOrder` controls whether the entry pushes to `__parityOrder`;
 * DW-1.4's entry does not record (no stub installed) so it does not throw.
 */
function entryCode(tag: string, imports: string[], recordOrder: boolean = true): string {
    const importLines = imports.map(p => `import "./${p}";`).join("\n");
    const pushLine = recordOrder
        ? `globalThis.__parityOrder.push("scripts/main.js");\n`
        : "";
    return `// ${tag}\n` +
        `${importLines}\n` +
        `${pushLine}` +
        `const { ScenarioBehaviour } = globalThis.${BRIDGE};\n` +
        `export default class Main extends ScenarioBehaviour {}\n`;
}

/** A plain script module: records its own evaluation and exports a value. */
function plainCode(path: string, tag: string): string {
    return `// ${tag}\n` +
        `globalThis.__parityOrder.push(${JSON.stringify(path)});\n` +
        `export const ${path.replace(/\W/g, "_")} = ${JSON.stringify(path)};\n`;
}

async function loaded(scripts: Record<string, string>): Promise<Scenario> {
    const zip = new JSZip();
    zip.file("manifest.json", JSON.stringify({
        manifestVersion: "1.0", id: "parity", name: "Script Registration Parity",
        version: "1.0.0", entryPoint: "main.js",
    }));
    for (const [path, code] of Object.entries(scripts)) zip.file(path, code);
    const data = await zip.generateAsync({ type: "arraybuffer" });

    const scenario = new Scenario();
    await scenario.loadFromData(data);

    // The Node seam, installed after the ZIP is built and parsed: pre-linking
    // mints the URLs, run() imports them. The fake Blob serves the rewritten
    // source the `data:` URL carries.
    vi.stubGlobal("Blob", class {
        constructor(public parts: unknown[]) {}
        async text(): Promise<string> {
            return this.parts
                .map(p => typeof p === "string" ? p : new TextDecoder().decode(p as ArrayBuffer))
                .join("");
        }
    });
    vi.spyOn(URL, "createObjectURL").mockImplementation(
        (blob: Blob | MediaSource) =>
            "data:text/javascript," +
            encodeURIComponent((blob as unknown as { parts: string[] }).parts.join("")),
    );
    return scenario;
}

beforeEach(() => {
    vi.stubGlobal(BRIDGE, { ScenarioBehaviour });
});

afterEach(() => {
    Scenario.current?.unload();
    Resources.releaseSource();
    AssetDatabase.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("C4r8 parity: every pre-linked script is imported, entry first", () => {
    test("DW-1.3: an entry that statically imports every other script evaluates once per module, ESM order, with no console.error or console.warn", async () => {
        vi.stubGlobal("__parityOrder", []);
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "log").mockImplementation(() => undefined);

        const scenario = await loaded({
            "scripts/main.js": entryCode("parity-dw-1-3", ["u1.js", "u2.js", "lib/Spin.js"]),
            "scripts/u1.js": plainCode("scripts/u1.js", "parity-dw-1-3"),
            "scripts/u2.js": plainCode("scripts/u2.js", "parity-dw-1-3"),
            "scripts/lib/Spin.js": plainCode("scripts/lib/Spin.js", "parity-dw-1-3"),
        });

        await scenario.run();

        expect(scenario.isRunning).toBe(true);

        const order = globalThis.__parityOrder;
        const counts = new Map<string, number>();
        for (const p of order) counts.set(p, (counts.get(p) ?? 0) + 1);

        // ESM order: dependencies first, each module exactly once.
        expect(order.indexOf("scripts/u1.js")).toBeLessThan(order.indexOf("scripts/main.js"));
        expect(order.indexOf("scripts/u2.js")).toBeLessThan(order.indexOf("scripts/main.js"));
        expect(order.indexOf("scripts/lib/Spin.js")).toBeLessThan(order.indexOf("scripts/main.js"));

        // Each module ran exactly once (Node caches `data:` modules by URL).
        for (const p of ["scripts/main.js", "scripts/u1.js", "scripts/u2.js", "scripts/lib/Spin.js"]) {
            expect(counts.get(p)).toBe(1);
        }

        // A healthy run logs nothing at all.
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
    });

    test("DW-1.4: a non-entry script importing a throwing sibling is reported once per path, in order, and the scenario still runs", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "log").mockImplementation(() => undefined);

        // `a.js` statically imports `b.js`, which throws at evaluation.
        // Both `a.js` and `b.js` are non-entry scripts. The entry imports
        // neither, so the entry's import graph is clean and the remaining-
        // import pass is what hits both broken modules.
        const aCode =
            `// parity-dw-1-4-dirty\n` +
            `import "./b.js";\n` +
            `export {};\n`;
        const bCode =
            `// parity-dw-1-4-dirty\n` +
            `throw new Error("dirty module");\n`;

        const scenario = await loaded({
            "scripts/main.js": entryCode("parity-dw-1-4-dirty", [], /* recordOrder */ false),
            "scripts/a.js": aCode,
            "scripts/b.js": bCode,
        });

        await scenario.run();

        expect(scenario.isRunning).toBe(true);

        // The remaining-import pass imports `a.js` and `b.js` in sorted
        // order. Importing `a.js` fails because its static `import "./b.js"`
        // evaluates `b.js`, which throws. Importing `b.js` directly also
        // throws. Both failures are logged by path, in sorted order.
        expect(error).toHaveBeenCalledTimes(2);
        expect(error.mock.calls[0][0]).toMatch(/^\[Scenario\] Script "scripts\/a\.js" failed to load: /);
        expect(error.mock.calls[1][0]).toMatch(/^\[Scenario\] Script "scripts\/b\.js" failed to load: /);
    });
});
