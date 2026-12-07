import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import JSZip from "jszip";
import { RuntimeBridge, type WebEngineBridgeV1 } from "../src/engine/core/diagnostics/RuntimeBridge";
import { HostLock } from "../src/engine/core/diagnostics/HostLock";
import { _resetCapture } from "../src/engine/core/diagnostics/Debug";
import { Scenario } from "../src/engine/core/scenario/Scenario";
import { ScenarioBehaviour } from "../src/engine/core/scenario/ScenarioBehaviour";
import { GameObject } from "../src/engine/core/GameObject";
import { Behaviour } from "../src/engine/core/Behaviour";
import { SceneManager } from "../src/engine/core/SceneManager";
import { Resources } from "../src/engine/core/assets/Resources";
import { AssetDatabase } from "../src/engine/core/assets/AssetDatabase";
import { Serializable } from "../src/engine/core/reflection/Decorators";
import { Vector3 } from "../src/engine/core/math/Vector3";
import { Quaternion } from "../src/engine/core/math/Quaternion";

const g = globalThis as Record<string, any>;

@Serializable({ typeName: "Bridge.Ai.Spin" })
class Spin extends Behaviour {}
@Serializable({ typeName: "Bridge.Ai.Orbit" })
class Orbit extends Behaviour {}

function bridge(): WebEngineBridgeV1 {
    expect(RuntimeBridge.enable()).toBe(true);
    return g.__webengine_bridge__;
}
const ok = <T>(r: { ok: boolean }): T => { expect(r.ok).toBe(true); return (r as any).value as T; };

function clear(): void {
    for (const r of [...SceneManager.activeScene.getRootGameObjects()]) r.destroyImmediate();
}

beforeEach(() => {
    HostLock._resetForTests();
    _resetCapture();
    g.__webengine_application__ = {};
    clear();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
    clear();
    g.__webengine_application__ = null;
    HostLock._resetForTests();
    _resetCapture();
    vi.restoreAllMocks();
});

function scene() {
    const root = new GameObject("Root");
    root.addComponent(Spin);
    const a = new GameObject("Child");
    const b = new GameObject("Child");
    a.addComponent(Spin);
    a.addComponent(Orbit);
    a.transform.setParent(root.transform);
    b.transform.setParent(root.transform);
    const off = new GameObject("Childless");
    off.setActive(false);
    return { root, a, b, off };
}

describe("query (DW-3.1)", () => {
    test("features lists the additions", () => {
        expect(bridge().features).toEqual(expect.arrayContaining(["query", "ref", "pose", "scenario"]));
        expect(bridge().version).toBe(1);
    });

    test("name modes: exact default, prefix, contains", () => {
        scene();
        const b = bridge();
        expect(ok<any[]>(b.query({ name: "Child" })).map(h => h.path)).toEqual(["Root/Child[0]", "Root/Child[1]"]);
        expect(ok<any[]>(b.query({ name: "Chi", match: "prefix" }))).toHaveLength(3);
        expect(ok<any[]>(b.query({ name: "ild", match: "contains" }))).toHaveLength(3);
        expect(ok<any[]>(b.query({ name: "Chi" }))).toHaveLength(0);
    });

    test("with / without / active", () => {
        const s = scene();
        const b = bridge();
        const withBoth = ok<any[]>(b.query({ with: ["Bridge.Ai.Spin", "Bridge.Ai.Orbit"] }));
        expect(withBoth).toHaveLength(1);
        expect(withBoth[0]).toMatchObject({ ref: "n" + s.a.getInstanceID(), path: "Root/Child[0]", name: "Child" });
        expect(withBoth[0].components).toEqual(["Bridge.Ai.Spin", "Bridge.Ai.Orbit"]);
        expect(ok<any[]>(b.query({ with: ["Bridge.Ai.Spin"], without: ["Bridge.Ai.Orbit"] })).map(h => h.name)).toEqual(["Root"]);
        expect(ok<any[]>(b.query({ active: false })).map(h => h.name)).toEqual(["Childless"]);
        expect(ok<any[]>(b.query({ active: true }))).toHaveLength(3);
    });

    test("limit sets truncated; no query returns all", () => {
        scene();
        const r = bridge().query({ limit: 2 });
        expect(r.ok && r.value).toHaveLength(2);
        expect(r.ok && r.truncated).toBe(true);
        const all = bridge().query();
        expect(all.ok && all.value).toHaveLength(4);
        expect(all.ok && all.truncated).toBeUndefined();
        const exact = bridge().query({ limit: 4 });
        expect(exact.ok && exact.truncated).toBeUndefined();
    });

    test("unknown type -> empty, not an error", () => {
        scene();
        expect(bridge().query({ with: ["No.Such.Type"] })).toEqual({ ok: true, value: [] });
    });

    test("malformed query is an error result, never a throw", () => {
        for (const q of [{ name: 5 }, { match: "regex" }, { with: "Spin" }, { without: [1] }, { active: "yes" }]) {
            expect(bridge().query(q as never).ok).toBe(false);
        }
    });

    test("no app -> no-app; closed lock -> locked", () => {
        const b = bridge();
        g.__webengine_application__ = null;
        expect(b.query()).toMatchObject({ ok: false, code: "no-app" });
        g.__webengine_application__ = {};
        HostLock._resetForTests();
        expect(b.query()).toMatchObject({ ok: false, code: "locked" });
    });
});

describe("refs (DW-3.2)", () => {
    test("tree nodes carry refs and get(ref) equals get(path)", () => {
        scene();
        const b = bridge();
        const tree = ok<any[]>(b.tree());
        const child = tree[0].children[1];
        expect(child.ref).toMatch(/^n\d+$/);
        expect(tree[0].children[0].ref).not.toBe(child.ref);
        expect(b.get(child.ref)).toEqual(b.get(child.path));
    });

    test("a ref survives a sibling being destroyed", () => {
        const s = scene();
        const b = bridge();
        const ref = "n" + s.b.getInstanceID();
        s.a.destroyImmediate();
        expect(ok<any>(b.get(ref)).ref).toBe(ref);
        expect(ok<any>(b.get(ref)).name).toBe("Child");
    });

    test("destroyed and unknown refs are not-found", () => {
        const s = scene();
        const ref = "n" + s.a.getInstanceID();
        s.a.destroyImmediate();
        expect(bridge().get(ref)).toMatchObject({ ok: false, code: "not-found" });
        expect(bridge().get("n99999999")).toMatchObject({ ok: false, code: "not-found" });
        expect(bridge().get("n")).toMatchObject({ ok: false, code: "not-found" });
    });

    test("a ref of a non-GameObject is not-found", () => {
        const s = scene();
        const comp = s.a.getComponent(Spin)!;
        expect(bridge().get("n" + comp.getInstanceID())).toMatchObject({ ok: false, code: "not-found" });
    });
});

describe("pose (DW-3.3)", () => {
    test("world pose of a child under a rotated, scaled, moved parent", () => {
        const parent = new GameObject("P");
        const kid = new GameObject("K");
        kid.transform.setParent(parent.transform);
        parent.transform.position = new Vector3(10, 0, 0);
        parent.transform.localRotation = Quaternion.euler(0, 90, 0);
        parent.transform.localScale = new Vector3(2, 2, 2);
        kid.transform.localPosition = new Vector3(0, 0, 1);
        const v = ok<any>(bridge().get("P/K"));
        const p = kid.transform.position, r = kid.transform.rotation, sc = kid.transform.lossyScale;
        expect(v.world.position).toEqual([p.x, p.y, p.z]);
        expect(v.world.rotation).toEqual([r.x, r.y, r.z, r.w]);
        expect(v.world.scale).toEqual([sc.x, sc.y, sc.z]);
        expect(v.world.scale[0]).toBeCloseTo(2);
        expect(Math.abs(v.world.position[0] - 10)).toBeGreaterThan(1);
        expect(v.parent).toBe("n" + parent.getInstanceID());
        expect(ok<any>(bridge().get("P")).parent).toBeNull();
    });

    test("activeInHierarchy follows inactive ancestors", () => {
        const s = scene();
        s.root.setActive(false);
        expect(ok<any>(bridge().get("Root/Child[0]")).activeInHierarchy).toBe(false);
        expect(ok<any>(bridge().get("Root")).activeInHierarchy).toBe(false);
        s.root.setActive(true);
        expect(ok<any>(bridge().get("Root/Child[0]")).activeInHierarchy).toBe(true);
    });
});

describe("scenario() (DW-3.4)", () => {
    afterEach(() => {
        Scenario.current?.unload();
        Resources.releaseSource();
        AssetDatabase.clear();
        vi.unstubAllGlobals();
        delete g.__aiEngine;
    });

    async function run(body: string): Promise<void> {
        const zip = new JSZip();
        zip.file("manifest.json", JSON.stringify({ manifestVersion: "1.0", id: "b", name: "B", version: "1.0.0", entryPoint: "main.js" }));
        zip.file("scripts/main.js", `const { ScenarioBehaviour } = globalThis.__aiEngine;\nexport default class Lab extends ScenarioBehaviour {\n${body}\n}\n`);
        const scenario = new Scenario();
        await scenario.loadFromData(await zip.generateAsync({ type: "arraybuffer" }));
        vi.stubGlobal("Blob", class {
            constructor(public parts: unknown[]) {}
            async text(): Promise<string> { return this.parts.join(""); }
        });
        vi.spyOn(URL, "createObjectURL").mockImplementation(
            (blob: Blob | MediaSource) => "data:text/javascript," + encodeURIComponent((blob as unknown as { parts: string[] }).parts.join("")),
        );
        g.__aiEngine = { ScenarioBehaviour };
        await scenario.run();
    }

    test("class and public fields; private and function members left out", async () => {
        const b = bridge();
        await run(`step = 3; label = "hi"; flag = true; ratio = NaN; nested = { a: 1, deeper: { x: 1, deepest: { y: 1 } } }; list = [1, 2];\n fn() {}`);
        const v = ok<any>(b.scenario());
        expect(v.class).toBe("Lab");
        expect(v.fields).toMatchObject({ step: 3, label: "hi", flag: true, ratio: "NaN", list: [1, 2] });
        expect(v.fields.nested).toEqual({ a: 1, deeper: { x: 1, deepest: "[Object]" } });
        expect(v.fields).not.toHaveProperty("fn");
    });

    test("DW-4.3: _private user fields show; engine base fields never do", async () => {
        const b = bridge();
        await run(`_state = "running"; _tick = 7; step = 1; _inner = { _deep: 1, shown: 2 };`);
        const v = ok<any>(b.scenario());
        expect(v.fields).toMatchObject({ _state: "running", _tick: 7, step: 1 });
        expect(v.fields._inner).toEqual({ shown: 2 });
        for (const k of Object.keys(new ScenarioBehaviour())) expect(v.fields).not.toHaveProperty(k);
        expect(v.fields).not.toHaveProperty("_context");
        expect(v.fields).not.toHaveProperty("_started");
    });

    test("a behaviour with no fields of its own returns an empty fields object", async () => {
        const b = bridge();
        await run(``);
        expect(ok<any>(b.scenario()).fields).toEqual({});
    });

    test("cycles are cut and a throwing getter does not fail the call", async () => {
        const b = bridge();
        await run(`constructor() { super(); const a = { name: "a" }; a.self = a; this.loop = a; Object.defineProperty(this, "bad", { enumerable: true, get() { throw new Error("boom"); } }); }`);
        const v = ok<any>(b.scenario());
        expect(v.fields.loop).toEqual({ name: "a", self: "[Circular]" });
        expect(v.fields.bad).toContain("boom");
    });

    test("large fields are capped and flagged truncated; engine objects become refs", async () => {
        const b = bridge();
        const go = new GameObject("Held");
        g.__aiGo = go;
        await run(`big = "x".repeat(1000); items = Array.from({ length: 80 }, (_, i) => i); target = globalThis.__aiGo;`);
        const r = b.scenario();
        const v = ok<any>(r);
        expect(v.fields.big.length).toBeLessThan(300);
        expect(v.fields.items).toHaveLength(50);
        expect(v.fields.target).toBe("[GameObject n" + go.getInstanceID() + "]");
        expect(r.ok && r.truncated).toBe(true);
        delete g.__aiGo;
    });

    test("no scenario -> not-found; closed lock -> locked", async () => {
        const b = bridge();
        expect(b.scenario()).toMatchObject({ ok: false, code: "not-found" });
        await run(``);
        expect(ok<any>(b.scenario()).class).toBe("Lab");
        HostLock._resetForTests();
        expect(b.scenario()).toMatchObject({ ok: false, code: "locked" });
    });
});
