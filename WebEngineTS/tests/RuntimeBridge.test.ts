import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import JSZip from "jszip";
import { RuntimeBridge, type WebEngineBridgeV1 } from "../src/engine/core/diagnostics/RuntimeBridge";
import { MemoryProfiler } from "../src/engine/core/diagnostics/MemoryProfiler";
import { HostLock } from "../src/engine/core/diagnostics/HostLock";
import { Debug, _resetCapture } from "../src/engine/core/diagnostics/Debug";
import { Scenario } from "../src/engine/core/scenario/Scenario";
import { ScenarioBehaviour } from "../src/engine/core/scenario/ScenarioBehaviour";
import { GameObject } from "../src/engine/core/GameObject";
import { Behaviour } from "../src/engine/core/Behaviour";
import { SceneManager } from "../src/engine/core/SceneManager";
import { Resources } from "../src/engine/core/assets/Resources";
import { AssetDatabase } from "../src/engine/core/assets/AssetDatabase";
import { Serializable, SerializedField } from "../src/engine/core/reflection/Decorators";
import { Time } from "../src/engine/core/Time";

const g = globalThis as Record<string, any>;

@Serializable({ typeName: "Bridge.Spin" })
class Spin extends Behaviour {
    @SerializedField() public speed: number = 3;
}

function bridge(): WebEngineBridgeV1 {
    expect(RuntimeBridge.enable()).toBe(true);
    return g.__webengine_bridge__;
}

function build(): void {
    const root = new GameObject("Root");
    root.addComponent(Spin);
    const a = new GameObject("Child");
    const b = new GameObject("Child");
    a.transform.setParent(root.transform);
    b.transform.setParent(root.transform);
    new GameObject("Deep").transform.setParent(b.transform);
    new GameObject("Odd/Name[1]");
}

function clear(): void {
    for (const r of [...SceneManager.activeScene.getRootGameObjects()]) r.destroyImmediate();
}

beforeEach(() => {
    HostLock._resetForTests();
    _resetCapture();
    g.__webengine_application__ = { captureFrame: vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })) };
    clear();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
    clear();
    g.__webengine_application__ = null;
    HostLock._resetForTests();
    _resetCapture();
    vi.restoreAllMocks();
});

describe("enable and the host lock", () => {
    test("DW-2.1: the host enables it; then version 1", () => {
        expect(bridge().version).toBe(1);
    });

    test("once published the global cannot be assigned, deleted or redefined", () => {
        const b = bridge();
        const d = Object.getOwnPropertyDescriptor(globalThis, "__webengine_bridge__")!;
        expect(d.configurable).toBe(false);
        expect(d.writable).toBe(false);
        expect(Object.isFrozen(b)).toBe(true);
        expect(() => { "use strict"; g.__webengine_bridge__ = {}; }).toThrow();
        expect(() => { "use strict"; delete g.__webengine_bridge__; }).toThrow();
        expect(() => Object.defineProperty(globalThis, "__webengine_bridge__", { value: {} })).toThrow();
        expect(g.__webengine_bridge__).toBe(b);
        expect(RuntimeBridge.enable()).toBe(true);
        expect(g.__webengine_bridge__).toBe(b);
    });

    test("Debug.capture has no _reset on the scenario-reachable object", () => {
        expect((Debug.capture as unknown as Record<string, unknown>)._reset).toBeUndefined();
    });

    test("enable refuses with a warning once the lock is frozen", () => {
        RuntimeBridge.lockHost();
        expect(RuntimeBridge.enable()).toBe(false);
        expect(console.warn).toHaveBeenCalled();
    });

    test("methods answer locked when the lock is not open", () => {
        const b = bridge();
        HostLock._resetForTests();
        expect(b.types()).toMatchObject({ ok: false, code: "locked" });
    });
});

describe("DW-2.2: a scenario cannot open the lock", () => {
    afterEach(() => { Scenario.current?.unload(); Resources.releaseSource(); AssetDatabase.clear(); vi.unstubAllGlobals(); });

    async function loaded(entry: string): Promise<Scenario> {
        const zip = new JSZip();
        zip.file("manifest.json", JSON.stringify({ manifestVersion: "1.0", id: "b", name: "B", version: "1.0.0", entryPoint: "main.js" }));
        zip.file("scripts/main.js", entry);
        const scenario = new Scenario();
        await scenario.loadFromData(await zip.generateAsync({ type: "arraybuffer" }));
        vi.stubGlobal("Blob", class {
            constructor(public parts: unknown[]) {}
            async text(): Promise<string> { return this.parts.join(""); }
        });
        vi.spyOn(URL, "createObjectURL").mockImplementation(
            (blob: Blob | MediaSource) => "data:text/javascript," + encodeURIComponent((blob as unknown as { parts: string[] }).parts.join("")),
        );
        return scenario;
    }

    test("enable(), allowHost() and capture.start() from a scenario script are refused; the global stays undefined", async () => {
        const before = g.__webengine_bridge__;
        g.__bridgeEngine = { ScenarioBehaviour, RuntimeBridge, Debug };
        const scenario = await loaded(
            `const { ScenarioBehaviour, RuntimeBridge, Debug } = globalThis.__bridgeEngine;\n` +
            `export default class Main extends ScenarioBehaviour {\n` +
            `    awake() { globalThis.__bridgeResult = [RuntimeBridge.enable(), Debug.capture.allowHost()]; Debug.capture.start(); }\n` +
            `}\n`);

        await scenario.run();

        expect(g.__bridgeResult).toEqual([false, false]);
        expect(g.__webengine_bridge__).toBe(before);
        expect(HostLock.isOpen).toBe(false);
        console.warn("after");
        expect(Debug.capture.read().entries).toEqual([]);
        delete g.__bridgeEngine;
        delete g.__bridgeResult;
    });

    test("a host that opened the lock before run() keeps it, and cannot reopen later", async () => {
        const b = bridge();
        const scenario = await loaded("export default class Main {}");
        await scenario.run().catch(() => undefined);
        expect(HostLock.isOpen).toBe(true);
        expect(b.types().ok).toBe(true);
    });
});

describe("queries", () => {
    test("DW-2.4 tree: paths, components, duplicates indexed, names escaped", () => {
        build();
        const r = bridge().tree();
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.value.map(n => n.id)).toEqual(["Root", "Odd%2FName%5B1]"]);
        const root = r.value[0];
        expect(root).toMatchObject({ name: "Root", path: "Root", active: true, components: ["Bridge.Spin"] });
        expect(root.children!.map(c => c.id)).toEqual(["Root/Child[0]", "Root/Child[1]"]);
        expect(root.children![1].children![0].id).toBe("Root/Child[1]/Deep");
        expect(r.truncated).toBeUndefined();
    });

    test("tree depth and limit report truncation", () => {
        build();
        const shallow = bridge().tree({ depth: 1 });
        expect(shallow.ok && shallow.value[0].children![1].truncated).toBe(true);
        expect(shallow.ok && shallow.value[0].truncated).toBeUndefined();
        expect(shallow.ok && shallow.truncated).toBe(true);
        const whole = bridge().tree({ limit: 5 });
        expect(whole.ok && whole.truncated).toBeUndefined();
        const capped = bridge().tree({ limit: 3 });
        expect(capped.ok && capped.truncated).toBe(true);
        const tiny = bridge().tree({ limit: 2 });
        expect(tiny.ok && tiny.value).toHaveLength(1);
        expect(tiny.ok && tiny.value[0].truncated).toBe(true);
        const roots = bridge().tree({ limit: 1 });
        expect(roots.ok && roots.truncated).toBe(true);
        expect(roots.ok && roots.value).toHaveLength(1);
    });

    test("DW-2.7 tree: an object whose getter throws is still returned with an error marker", () => {
        build();
        const root = SceneManager.activeScene.getRootGameObjects().find(o => o.name === "Root")!;
        const child = root.transform.getChild(0).gameObject;
        Object.defineProperty(child, "activeSelf", { get() { throw new Error("getter exploded"); } });
        const r = bridge().tree();
        expect(r.ok).toBe(true);
        const node = r.ok ? r.value[0].children![0] : null;
        expect(node?.error).toContain("getter exploded");
        expect(node?.id).toBe("Root/Child[0]");
        expect(r.ok && r.value[0].children).toHaveLength(2);
    });

    test("DW-2.4 get: serialized object by path; unknown id is not-found", () => {
        build();
        const b = bridge();
        const r = b.get("Root");
        expect(r.ok && r.value.name).toBe("Root");
        expect(r.ok && r.value.components[0]).toMatchObject({ type: "Bridge.Spin", fields: { speed: 3 } });
        expect(r.ok && r.value.children.map(c => c.name)).toEqual(["Child", "Child"]);
        const deep = b.get("Root/Child[1]/Deep");
        expect(deep.ok && deep.value.name).toBe("Deep");
        expect(b.get("Odd%2FName%5B1]").ok).toBe(true);
        for (const bad of ["Nope", "Root/Child[5]", "", "Root/Child[1]/Nope"]) {
            expect(b.get(bad)).toMatchObject({ ok: false, code: "not-found" });
        }
        expect(b.get(undefined as unknown as string)).toMatchObject({ ok: false, code: "not-found" });
    });

    test("DW-2.4 logs, memory, types, build return their shapes", () => {
        const b = bridge();
        Debug.capture.start();
        console.warn("hello bridge");
        const logs = b.logs();
        expect(logs.ok && logs.value.entries.some(e => e.message === "hello bridge" && e.level === "warn")).toBe(true);
        expect(logs.ok && logs.value.nextSeq).toBeGreaterThan(0);

        const mem = b.memory();
        expect(mem.ok && typeof mem.value).toBe("object");
        const types = b.types();
        expect(types.ok && types.value).toContain("Bridge.Spin");
        const info = b.build();
        expect(info.ok && typeof info.value.version).toBe("string");
    });

    test("a failing memory snapshot is an error result, not a throw", () => {
        vi.spyOn(MemoryProfiler, "snapshot").mockImplementation(() => { throw new Error("no gpu"); });
        expect(bridge().memory()).toMatchObject({ ok: false, code: "error", message: expect.stringContaining("no gpu") });
    });

    test("DW-2.4 no-app: tree, get and capture say so when the application is gone", async () => {
        build();
        const b = bridge();
        g.__webengine_application__ = null;
        expect(b.tree()).toMatchObject({ ok: false, code: "no-app" });
        expect(b.get("Root")).toMatchObject({ ok: false, code: "no-app" });
        expect(await b.capture()).toMatchObject({ ok: false, code: "no-app" });
    });
});

describe("capture", () => {
    test("DW-2.7: before the first frame it is no-frame", async () => {
        vi.spyOn(Time, "frameCount", "get").mockReturnValue(0);
        const r = await bridge().capture();
        expect(r).toMatchObject({ ok: false, code: "no-frame" });
        expect(g.__webengine_application__.captureFrame).not.toHaveBeenCalled();
    });

    test("after a frame it returns a data URL; jpeg is requested by type", async () => {
        vi.spyOn(Time, "frameCount", "get").mockReturnValue(5);
        const b = bridge();
        expect(await b.capture()).toEqual({ ok: true, value: "data:image/png;base64,AQID" });
        await b.capture("jpeg");
        expect(g.__webengine_application__.captureFrame).toHaveBeenLastCalledWith({ type: "image/jpeg" });
    });

    test("a rejected capture is an error result", async () => {
        vi.spyOn(Time, "frameCount", "get").mockReturnValue(5);
        g.__webengine_application__.captureFrame = vi.fn(async () => { throw new Error("context lost"); });
        expect(await bridge().capture()).toMatchObject({ ok: false, code: "error", message: expect.stringContaining("context lost") });
    });
});

describe("scenario script source URL", () => {
    test("generated source ends with a sanitized sourceURL line", () => {
        const out = (Scenario as unknown as { _withSourceUrl(c: string, p: string): string })
            ._withSourceUrl("export {};", "scripts/a b\nc.js");
        expect(out.endsWith("\n//# sourceURL=scripts/a%20bc.js")).toBe(true);
        expect(out.split("\n").length).toBe(2);
    });
});
