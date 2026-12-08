import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { GraphicsAPI, GraphicsPowerPreference } from "../src/engine/core/rendering/RenderBackend";
import type { RenderBackend, RenderBackendOptions, RenderBackendStats } from "../src/engine/core/rendering/RenderBackend";
import { Time } from "../src/engine/core/Time";
import { Input } from "../src/engine/core/Input";
import { KeyCode } from "../src/engine/core/KeyCode";
import { SceneManager } from "../src/engine/core/SceneManager";
import { GameObject } from "../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../src/engine/core/ScriptableBehaviour";
import { Camera } from "../src/engine/core/components/Camera";
import { PointLight } from "../src/engine/core/components/PointLight";
import { Vector3 } from "../src/engine/core/math/Vector3";
import { Button } from "../src/engine/core/ui/Button";
import { EventSystem } from "../src/engine/core/ui/EventSystem";
import { Canvas } from "../src/engine/core/ui/Canvas";
import { Serializable, SerializedField } from "../src/engine/core/reflection/Decorators";
import { TypeRegistry } from "../src/engine/core/reflection/TypeRegistry";
import { FieldType } from "../src/engine/core/reflection/Types";
import { RuntimeBridge, type WebEngineBridgeV1 } from "../src/engine/core/diagnostics/RuntimeBridge";
import { HostLock } from "../src/engine/core/diagnostics/HostLock";
import { ScenarioTest } from "../src/engine/core/testing/ScenarioTest";

class FakeBackend implements RenderBackend {
    public readonly api = GraphicsAPI.WebGPU;
    public pixelRatio: number;
    public exposure = 1;
    public shadowsEnabled = true;
    public readonly stats: RenderBackendStats | null = null;
    constructor(options: RenderBackendOptions) { this.pixelRatio = options.pixelRatio; }
    public setSize(): void {}
    public setClearColor(): void {}
    public clear(): void {}
    public renderScene(): void {}
    public readPixels(): boolean { return false; }
    public warmup(): void {}
    public dispose(): void {}
}

const g = globalThis as Record<string, any>;

function installDomStubs(): () => void {
    const saved = { window: g.window, document: g.document, raf: g.requestAnimationFrame };
    g.window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 };
    g.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
    g.requestAnimationFrame = vi.fn(() => 0);
    return () => { g.window = saved.window; g.document = saved.document; g.requestAnimationFrame = saved.raf; };
}

const stubCanvas = (): HTMLCanvasElement => ({
    addEventListener() {}, removeEventListener() {},
    clientWidth: 800, clientHeight: 600,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
} as unknown as HTMLCanvasElement);

const log = { updates: 0, spaceDowns: 0 };

/** A scenario script: serialized fields of several kinds, a public method, a private one, a frame callback. */
@Serializable({ typeName: "P3.Hero" })
class Hero extends ScriptableBehaviour {
    @SerializedField() public speed: number = 3;
    @SerializedField() public alive: boolean = true;
    @SerializedField() public label: string = "hero";
    @SerializedField({ type: FieldType.Vector3 }) public target: Vector3 = new Vector3(1, 2, 3);
    public count = 0;
    public override update(): void {
        log.updates++;
        if (Input.getKeyDown(KeyCode.Space)) log.spaceDowns++;
    }
    public bump(n: number): number { this.count += n; return this.count; }
    public later(): Promise<number> { return Promise.resolve(1); }
    public explode(): void { throw new Error("kaboom"); }
    public _secret(): string { return "hidden"; }
}

@Serializable({ typeName: "P3.Plain" })
class Plain extends ScriptableBehaviour {}

const clear = (): void => { for (const r of [...SceneManager.activeScene.getRootGameObjects()]) r.destroyImmediate(); };

function button(name: string, x: number, y: number): Button {
    const go = new GameObject(name);
    const btn = go.addComponent(Button);
    const rt = btn.rectTransform;
    rt.anchorMin.set(0, 0);
    rt.anchorMax.set(0, 0);
    rt.pivot.set(0, 0);
    rt.anchoredPosition.set(x, y);
    rt.sizeDelta.set(100, 50);
    return btn;
}

describe("bridge: ScenarioTest, profile, gated writes", () => {
    let restoreDom: () => void;
    let app: any;
    let bridge: WebEngineBridgeV1;
    let clock = 10_000;

    const open = (write: boolean): void => {
        HostLock._resetForTests();
        expect(RuntimeBridge.enable(write ? { write: true } : undefined)).toBe(true);
    };

    beforeEach(async () => {
        restoreDom = installDomStubs();
        clock = 10_000;
        vi.spyOn(performance, "now").mockImplementation(() => (clock += 0.5));
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "log").mockImplementation(() => undefined);
        log.updates = 0;
        log.spaceDowns = 0;
        ScenarioTest._clear();
        HostLock._resetForTests();
        Canvas._reset();
        EventSystem._reset();
        const { Application } = await import("../src/engine/core/Application");
        Application.backendFactory = o => new FakeBackend(o);
        app = new Application(stubCanvas());
        app.isPlaying = true;
        app._lastFrameTime = clock;
        app._fixedUpdateAccumulator = 0;
        clear();
        open(true);
        RuntimeBridge._setEngineTypes(TypeRegistry.all.filter(n => !n.startsWith("P3.")));
        bridge = g.__webengine_bridge__;
    });

    afterEach(async () => {
        Time.timeScale = 1;
        (Input as any)._clearHeldState();
        Input._dispose();
        vi.restoreAllMocks();
        clear();
        ScenarioTest._clear();
        const { Application } = await import("../src/engine/core/Application");
        Application.current?.dispose();
        Application.backendFactory = null;
        Application.powerPreference = GraphicsPowerPreference.HighPerformance;
        Canvas._reset();
        EventSystem._reset();
        HostLock._resetForTests();
        restoreDom();
    });

    const ok = <T>(r: { ok: boolean }): T => { expect(r).toMatchObject({ ok: true }); return (r as any).value as T; };
    const hero = (): Hero => new GameObject("Hero").addComponent(Hero);

    test("features lists test, profile and write", () => {
        expect(bridge.features).toEqual(expect.arrayContaining(["test", "profile", "write"]));
    });

    describe("DW-3.1 ScenarioTest", () => {
        test("DW-3.1 a test using frames, press, click and expect passes", async () => {
            hero();
            let clicks = 0;
            button("Go", 0, 0).onClick = () => { clicks++; };
            ScenarioTest.define("flow", async t => {
                await t.frames(3);
                await t.press("Space");
                await t.click("Go");
                t.expect(clicks).toBe(1);
                t.expect(t.find("Hero").name).toBe("Hero");
                t.expect(0.1 + 0.2).toBeCloseTo(0.3);
                t.expect("x").toBeTruthy();
            });
            expect(ok<any[]>(bridge.tests())).toEqual([{ name: "flow" }]);
            const r = ok<any>(await bridge.runTest("flow"));
            expect(r).toMatchObject({ name: "flow", status: "pass" });
            expect(r.frames).toBe(3 + 2 + 2);
            expect(log.spaceDowns).toBe(1);
            expect(log.updates).toBeGreaterThanOrEqual(5);
        });

        test("DW-3.1 a failing expectation reports message, expected, actual and a stack into the test file", async () => {
            ScenarioTest.define("wrong", async t => { t.expect(2 + 2).toBe(5); });
            const r = ok<any>(await bridge.runTest("wrong"));
            expect(r.status).toBe("fail");
            expect(r.failure).toMatchObject({ expected: 5, actual: 4 });
            expect(r.failure.message).toContain("4");
            expect(r.failure.stack).toContain("BridgeScenarioTest.test");
        });

        test("DW-3.1 a throw is status error with its stack", async () => {
            ScenarioTest.define("boom", async () => { throw new TypeError("nope"); });
            const r = ok<any>(await bridge.runTest("boom"));
            expect(r.status).toBe("error");
            expect(r.failure.message).toBe("TypeError: nope");
            expect(r.failure.stack).toContain("BridgeScenarioTest.test");
        });

        describe("DW-1 waitFor", () => {
            test("DW-1.1 returns the frames waited when the predicate turns true", async () => {
                hero();
                let got = -1;
                ScenarioTest.define("w", async t => { got = await t.waitFor(() => log.updates >= 4); });
                const r = ok<any>(await bridge.runTest("w"));
                expect(r.status).toBe("pass");
                expect(got).toBe(4);
                expect(r.frames).toBe(4);
            });

            test("DW-1.1 an already true predicate waits 0 frames", async () => {
                let got = -1;
                ScenarioTest.define("w0", async t => { got = await t.waitFor(() => true); });
                const r = ok<any>(await bridge.runTest("w0"));
                expect([r.status, r.frames, got]).toEqual(["pass", 0, 0]);
            });

            test("DW-1.1 fails with the label and frame count at maxFrames", async () => {
                ScenarioTest.define("wf", async t => { await t.waitFor(() => false, { maxFrames: 5, label: "door open" }); });
                const r = ok<any>(await bridge.runTest("wf"));
                expect(r.status).toBe("fail");
                expect(r.failure.message).toBe('waitFor "door open" not true after 5 frames');
                expect(r.frames).toBe(5);
            });

            test("DW-1.1 maxFrames 0 checks once and the default label is used", async () => {
                ScenarioTest.define("wz", async t => { await t.waitFor(() => false, { maxFrames: 0 }); });
                const r = ok<any>(await bridge.runTest("wz"));
                expect(r.failure.message).toBe('waitFor "condition" not true after 0 frames');
            });

            test("DW-1.4 the run budget wins over a larger maxFrames: timeout", async () => {
                ScenarioTest.define("wt", async t => { await t.waitFor(() => false, { maxFrames: 100 }); });
                const r = ok<any>(await bridge.runTest("wt", { maxFrames: 7 }));
                expect(r.status).toBe("timeout");
                expect(r.frames).toBe(7);
            });

            test("DW-1.4 a throwing predicate is error", async () => {
                ScenarioTest.define("wb", async t => { await t.waitFor(() => { throw new RangeError("bad"); }); });
                const r = ok<any>(await bridge.runTest("wb"));
                expect(r.status).toBe("error");
                expect(r.failure.message).toBe("RangeError: bad");
            });

            test("DW-1.4 a non-function predicate is fail", async () => {
                ScenarioTest.define("wn", async t => { await t.waitFor(5 as any); });
                const r = ok<any>(await bridge.runTest("wn"));
                expect(r.status).toBe("fail");
                expect(r.failure.message).toContain("predicate must be a function");
            });

            test("a bad maxFrames is error", async () => {
                ScenarioTest.define("wm", async t => { await t.waitFor(() => true, { maxFrames: -1 }); });
                ScenarioTest.define("wm2", async t => { await t.waitFor(() => true, { maxFrames: 1.5 }); });
                expect(ok<any>(await bridge.runTest("wm")).status).toBe("error");
                expect(ok<any>(await bridge.runTest("wm2")).status).toBe("error");
            });
        });

        test("DW-3.1 the frame cap is status timeout, with the frames used", async () => {
            ScenarioTest.define("forever", async t => { for (;;) await t.frames(10); });
            const r = ok<any>(await bridge.runTest("forever", { maxFrames: 25 }));
            expect(r.status).toBe("timeout");
            expect(r.frames).toBe(25);
            expect(r.failure.message).toContain("25");
        });

        test("a frame that throws is status error naming the frame error", async () => {
            vi.spyOn(app, "_hostStep").mockReturnValue({ ran: 1, error: { frame: 7, message: "TypeError: x", stack: "at tests/A.js:1:1" } });
            ScenarioTest.define("framebreak", async t => { await t.frames(2); });
            const r = ok<any>(await bridge.runTest("framebreak"));
            expect(r).toMatchObject({ status: "error", failure: { message: "FrameError: TypeError: x", stack: "at tests/A.js:1:1" } });
        });

        test("a refused click and a missing object fail the test", async () => {
            button("Off", 0, 0).gameObject.setActive(false);
            ScenarioTest.define("refused", async t => { await t.click("Off"); });
            ScenarioTest.define("missing", async t => { t.find("Nope"); });
            expect(ok<any>(await bridge.runTest("refused"))).toMatchObject({ status: "fail", failure: { actual: "inactive" } });
            expect(ok<any>(await bridge.runTest("missing"))).toMatchObject({ status: "fail" });
        });

        test("the matchers fail with expected and actual", async () => {
            ScenarioTest.define("close", async t => { t.expect(1).toBeCloseTo(2); });
            ScenarioTest.define("truthy", async t => { t.expect(0).toBeTruthy(); });
            ScenarioTest.define("notnum", async t => { t.expect("a" as any).toBeCloseTo(1); });
            expect(ok<any>(await bridge.runTest("close"))).toMatchObject({ status: "fail", failure: { expected: 2, actual: 1 } });
            expect(ok<any>(await bridge.runTest("truthy"))).toMatchObject({ status: "fail", failure: { actual: 0 } });
            expect(ok<any>(await bridge.runTest("notnum")).status).toBe("fail");
        });

        test("bad arguments to frames and press are errors", async () => {
            ScenarioTest.define("f", async t => { await t.frames(-1); });
            ScenarioTest.define("p", async t => { await t.press("Space", 0); });
            expect(ok<any>(await bridge.runTest("f")).status).toBe("error");
            expect(ok<any>(await bridge.runTest("p")).status).toBe("error");
        });

        test("an unknown key in press is an error from the input check", async () => {
            ScenarioTest.define("k", async t => { await t.press("NotAKey"); });
            expect(ok<any>(await bridge.runTest("k")).status).toBe("error");
        });

        test("a test that never settles is a timeout after the wall-clock limit", async () => {
            ScenarioTest.define("hang", () => new Promise<void>(() => undefined));
            const out = await ScenarioTest._run("hang", { step() {}, inject() {}, click: () => ({ clicked: true }), find: () => null }, 10, 20);
            expect(out.status).toBe("timeout");
        });

        test("DW-3.1 click and press count against the frame cap and end as timeout", async () => {
            button("Go", 0, 0);
            ScenarioTest.define("clk", async t => { for (let i = 0; i < 10; i++) await t.click("Go"); });
            ScenarioTest.define("prs", async t => { for (let i = 0; i < 10; i++) await t.press("Space"); });
            const c = ok<any>(await bridge.runTest("clk", { maxFrames: 4 }));
            expect(c).toMatchObject({ status: "timeout", frames: 4 });
            const p = ok<any>(await bridge.runTest("prs", { maxFrames: 5 }));
            expect(p).toMatchObject({ status: "timeout", frames: 5 });
        });

        test("DW-3.1 the wall-clock timeout fires on a loop that never awaits real time", async () => {
            let calls = 0;
            const driver = { step() {}, inject() {}, click: () => ({ clicked: true }), find: () => null };
            ScenarioTest.define("spin", async t => { for (;;) { calls++; await t.frames(0); } });
            ScenarioTest.define("spinclick", async t => { for (;;) { calls++; await t.click("x"); } });
            const frames = await ScenarioTest._run("spin", driver, 1_000_000, 50);
            expect(frames.status).toBe("timeout");
            const clicks = await ScenarioTest._run("spinclick", driver, 1_000_000_000, 50);
            expect(clicks.status).toBe("timeout");
            const seen = calls;
            await new Promise(r => setTimeout(r, 30));
            expect(calls - seen).toBeLessThanOrEqual(1);
        });

        test("a context is dead after its test ended", async () => {
            let saved: any;
            ScenarioTest.define("leak", async t => { saved = t; });
            await bridge.runTest("leak");
            await expect(saved.frames(1)).rejects.toThrow("already ended");
            await expect(saved.click("x")).rejects.toThrow("already ended");
        });

        test("runTest restores the earlier pause state, running or paused", async () => {
            ScenarioTest.define("noop", async t => { await t.frames(1); });
            expect(app._isHostPaused).toBe(false);
            ok(await bridge.runTest("noop"));
            expect(app._isHostPaused).toBe(false);
            ok(bridge.pause());
            ok(await bridge.runTest("noop"));
            expect(app._isHostPaused).toBe(true);
        });

        test("runTest argument errors: unknown name, bad maxFrames, capped, concurrent", async () => {
            ScenarioTest.define("slow", async t => { await t.frames(1); });
            expect(await bridge.runTest("nope")).toMatchObject({ ok: false, code: "not-found" });
            expect(await bridge.runTest(5 as any)).toMatchObject({ ok: false, code: "not-found" });
            expect(await bridge.runTest("slow", { maxFrames: 0 })).toMatchObject({ ok: false, code: "bad-args" });
            expect(await bridge.runTest("slow", { maxFrames: 10_001 })).toMatchObject({ ok: false, code: "capped" });
            const first = bridge.runTest("slow");
            expect(await bridge.runTest("slow")).toMatchObject({ ok: false, code: "not-supported" });
            ok(await first);
        });

        test("runTest refuses when the loop is not running", async () => {
            ScenarioTest.define("x", async () => undefined);
            app.isPlaying = false;
            expect(await bridge.runTest("x")).toMatchObject({ ok: false, code: "not-supported" });
        });

        test("define validates its arguments and a later define replaces an earlier one", () => {
            expect(() => ScenarioTest.define("", () => undefined)).toThrow();
            expect(() => ScenarioTest.define("a", 1 as any)).toThrow();
            ScenarioTest.define("same", async () => undefined);
            ScenarioTest.define("same", async () => undefined);
            expect(ok<any[]>(bridge.tests())).toHaveLength(1);
        });

        test("a module's tests carry its file, and its url in a stack is renamed to the path", async () => {
            ScenarioTest._beginModule("tests/Foo.js", "blob:x/1");
            ScenarioTest.define("inFile", async () => { throw new Error("at blob:x/1:3:4"); });
            ScenarioTest._endModule();
            expect(ok<any[]>(bridge.tests())).toEqual([{ name: "inFile", file: "tests/Foo.js" }]);
            const r = ok<any>(await bridge.runTest("inFile"));
            expect(r.failure.stack).toContain("tests/Foo.js:3:4");
            expect(r.failure.stack).not.toContain("blob:x/1");
        });
    });

    describe("DW-3.2 profile", () => {
        test("DW-3.2 profile(60) on 300 objects is under 4 KB with top samples and draw calls", async () => {
            for (let i = 0; i < 299; i++) new GameObject(`Obj${i}`);
            hero();
            const r = ok<any>(await bridge.profile(60));
            const json = JSON.stringify(r);
            expect(json.length).toBeLessThan(4096);
            expect(r.frames).toBe(60);
            expect(r.frameMs).toEqual({ mean: expect.any(Number), p95: expect.any(Number) });
            expect(Object.keys(r.phases).sort()).toEqual(["fixedUpdate", "lateUpdate", "render", "update"]);
            expect(r.top.map((t: any) => t.name)).toContain("P3.Hero.update");
            const heroTop = r.top.find((t: any) => t.name === "P3.Hero.update");
            expect(heroTop.calls).toBe(60);
            expect(typeof r.drawCalls).toBe("number");
            expect(typeof r.triangles).toBe("number");
            expect(r.heapMb === null || typeof r.heapMb === "number").toBe(true);
        });

        test("profile restores the pause state, Profiler.enabled and the script callbacks", async () => {
            const { Profiler } = await import("../src/engine/core/diagnostics/Profiler");
            const h = hero();
            expect(Profiler.enabled).toBe(false);
            ok(await bridge.profile(2));
            expect(Profiler.enabled).toBe(false);
            expect(app._isHostPaused).toBe(false);
            expect(Object.prototype.hasOwnProperty.call(h, "update")).toBe(false);
        });

        test("profile argument errors and a not-running loop", async () => {
            expect(await bridge.profile(0)).toMatchObject({ ok: false, code: "bad-args" });
            expect(await bridge.profile(1.5)).toMatchObject({ ok: false, code: "bad-args" });
            expect(await bridge.profile(10_001)).toMatchObject({ ok: false, code: "capped" });
            app.isPlaying = false;
            expect(await bridge.profile(1)).toMatchObject({ ok: false, code: "not-supported" });
        });

        test("a frame that throws ends the profile with an error and still restores state", async () => {
            const { Profiler } = await import("../src/engine/core/diagnostics/Profiler");
            vi.spyOn(app, "_hostStep").mockReturnValue({ ran: 1, error: { frame: 1, message: "TypeError: x" } });
            expect(await bridge.profile(3)).toMatchObject({ ok: false, code: "error" });
            expect(Profiler.enabled).toBe(false);
            expect(app._isHostPaused).toBe(false);
        });
    });

    describe("DW-3.3 writes", () => {
        test("DW-3.3 with writes disabled every write method returns locked", () => {
            open(false);
            hero();
            const calls = [
                bridge.set("Hero/P3.Hero.speed", 1),
                bridge.call("Hero", "P3.Hero", "bump", [1]),
                bridge.addComponent("Hero", "P3.Plain"),
                bridge.removeComponent("Hero", "P3.Hero"),
            ];
            for (const r of calls) expect(r).toMatchObject({ ok: false, code: "locked" });
            expect(ok<any>(bridge.get("Hero")).components.some((c: any) => c.type === "P3.Hero")).toBe(true);
        });

        test("DW-3.3 set changes number, bool, string, enum and Vector3 fields and returns before and after", () => {
            hero();
            new GameObject("Cam").addComponent(Camera);
            expect(ok<any>(bridge.set("Hero/P3.Hero.speed", 9.5)).diff).toEqual({ path: "Hero/P3.Hero.speed", before: 3, after: 9.5 });
            expect(ok<any>(bridge.set("Hero/P3.Hero.alive", false)).diff).toMatchObject({ before: true, after: false });
            expect(ok<any>(bridge.set("Hero/P3.Hero.label", "boss")).diff).toMatchObject({ before: "hero", after: "boss" });
            const v = ok<any>(bridge.set("Hero/P3.Hero.target", { x: 4, y: 5, z: 6 })).diff;
            expect(v.before).toMatchObject({ x: 1, y: 2, z: 3 });
            expect(v.after).toMatchObject({ x: 4, y: 5, z: 6 });
            const e = ok<any>(bridge.set("Cam/Camera.clearFlags", "Depth")).diff;
            expect(e).toMatchObject({ before: 0, after: 1 });
            const heroComp = SceneManager.activeScene.getRootGameObjects().find(o => o.name === "Hero")!.getComponent(Hero)!;
            expect([heroComp.speed, heroComp.alive, heroComp.label]).toEqual([9.5, false, "boss"]);
            expect(heroComp.target.x).toBe(4);
        });

        test("set accepts an array for a vector, a sub field, and reaches Transform.position through its setter", () => {
            const h = hero();
            ok(bridge.set("Hero/P3.Hero.target", [7, 8, 9]));
            expect(h.target.z).toBe(9);
            expect(ok<any>(bridge.set("Hero/P3.Hero.target.y", 20)).diff).toMatchObject({ before: { y: 8 }, after: { y: 20 } });
            expect(h.target.y).toBe(20);
            expect(ok<any>(bridge.set("Hero/Transform.position", [1, 2, 3])).diff.after).toMatchObject({ x: 1, y: 2, z: 3 });
            ok(bridge.set("Hero/Transform.position.x", 5));
            expect(h.transform.position.x).toBe(5);
        });

        test("set works through a ref and a plain engine field (PointLight intensity)", () => {
            const go = new GameObject("Lamp");
            go.addComponent(PointLight);
            const d = ok<any>(bridge.set(`n${go.getInstanceID()}/PointLight.intensity`, 2.5)).diff;
            expect(d.after).toBe(2.5);
        });

        test("DW-3.3 a wrong type returns an error that carries an example", () => {
            hero();
            new GameObject("Cam").addComponent(Camera);
            const num = bridge.set("Hero/P3.Hero.speed", "fast");
            expect(num).toMatchObject({ ok: false, code: "bad-args" });
            expect((num as any).message).toContain("an example: 1.5");
            expect((bridge.set("Hero/P3.Hero.target", { x: 1 }) as any).message).toContain('{"x":0,"y":0,"z":0}');
            expect((bridge.set("Hero/P3.Hero.alive", 1) as any).message).toContain("true");
            expect((bridge.set("Hero/P3.Hero.label", 5) as any).message).toContain('"text"');
            const en = bridge.set("Cam/Camera.clearFlags", "Sideways");
            expect((en as any).message).toContain("SolidColor");
            expect((bridge.set("Hero/P3.Hero.speed", NaN) as any).code).toBe("bad-args");
        });

        test("set path and field errors", () => {
            hero();
            const code = (p: string): string => (bridge.set(p, 1) as any).code;
            expect(code("nonsense")).toBe("bad-args");
            expect(code("Hero/OnlyComponent")).toBe("bad-args");
            expect(code("Nobody/P3.Hero.speed")).toBe("not-found");
            expect(code("Hero/Missing.speed")).toBe("not-found");
            expect(code("Hero/P3.Hero.nothing")).toBe("not-found");
            expect(code("Hero/P3.Hero._secret")).toBe("bad-args");
            expect(code("Hero/P3.Hero.__proto__")).toBe("bad-args");
            expect(code("Hero/P3.Hero.speed.x")).toBe("not-found");
            expect(code("Hero/P3.Hero.target.nope")).toBe("not-found");
            expect(bridge.set(5 as any, 1)).toMatchObject({ ok: false, code: "bad-args" });
        });

        test("set refuses a reference-typed field and a MissingComponent", () => {
            const go = new GameObject("Holder");
            go.addComponent(Hero);
            expect((bridge.set("Holder/P3.Hero.count", "x") as any).code).toBe("bad-args");
            const w = bridge.set("Holder/Transform.parent", 1);
            expect((w as any).ok).toBe(false);
        });

        test("writes need an application", () => {
            app.dispose();
            expect(bridge.set("A/B.c", 1)).toMatchObject({ ok: false, code: "no-app" });
        });
    });

    describe("DW-3.4 call, addComponent, removeComponent", () => {
        test("DW-3.4 call runs a public method of a user script and returns the value", () => {
            const h = hero();
            expect(ok<any>(bridge.call("Hero", "P3.Hero", "bump", [2])).returned).toBe(2);
            expect(ok<any>(bridge.call("Hero", "P3.Hero", "bump", [3])).returned).toBe(5);
            expect(h.count).toBe(5);
        });

        test("call returns [Promise] for an async method and reports a throwing one", () => {
            hero();
            expect(ok<any>(bridge.call("Hero", "P3.Hero", "later")).returned).toBe("[Promise]");
            expect(bridge.call("Hero", "P3.Hero", "explode")).toMatchObject({ ok: false, code: "error" });
        });

        test("DW-3.4 call refuses an engine component method, an inherited one and a _-prefixed one", () => {
            hero();
            new GameObject("Cam").addComponent(Camera);
            expect(bridge.call("Cam", "Camera", "getComponent", [])).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.call("Hero", "P3.Hero", "destroy")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.call("Hero", "P3.Hero", "startCoroutine")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.call("Hero", "P3.Hero", "_secret")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.call("Hero", "P3.Hero", "")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.call("Hero", "P3.Hero", "constructor")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.call("Hero", "P3.Hero", "speed")).toMatchObject({ ok: false, code: "not-found" });
        });

        test("call argument errors", () => {
            hero();
            expect(bridge.call("Hero", 1 as any, "bump")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.call("Hero", "P3.Hero", "bump", "x" as any)).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.call("Hero", "P3.Hero", "bump", new Array(21).fill(0))).toMatchObject({ ok: false, code: "capped" });
            expect(bridge.call("Nobody", "P3.Hero", "bump")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.call("Hero", "P3.Nope", "bump")).toMatchObject({ ok: false, code: "not-found" });
        });

        test("a method inherited from a user base class is callable, one from the engine is not", () => {
            @Serializable({ typeName: "P3.Child" })
            class Child extends Hero { public own(): string { return "own"; } }
            new GameObject("Kid").addComponent(Child);
            expect(ok<any>(bridge.call("Kid", "P3.Child", "own")).returned).toBe("own");
            expect(ok<any>(bridge.call("Kid", "P3.Child", "bump", [4])).returned).toBe(4);
            expect(bridge.call("Kid", "P3.Child", "destroy")).toMatchObject({ ok: false, code: "not-found" });
        });

        test("DW-3.4 addComponent and removeComponent round-trip with a diff", () => {
            new GameObject("Host");
            const added = ok<any>(bridge.addComponent("Host", "P3.Plain")).diff;
            expect(added).toMatchObject({ path: "Host/P3.Plain", before: null, after: { type: "P3.Plain" } });
            const host = SceneManager.activeScene.getRootGameObjects().find(o => o.name === "Host")!;
            expect(host.getComponent(Plain)).not.toBeNull();
            const removed = ok<any>(bridge.removeComponent("Host", "P3.Plain")).diff;
            expect(removed).toMatchObject({ before: { type: "P3.Plain" }, after: null });
            expect(host.getComponent(Plain)).toBeNull();
            expect(bridge.removeComponent("Host", "P3.Plain")).toMatchObject({ ok: false, code: "not-found" });
        });

        test("addComponent returns the serialized fields, so removal info is enough to undo by hand", () => {
            new GameObject("Host");
            const d = ok<any>(bridge.addComponent("Host", "P3.Hero")).diff;
            expect(d.after.fields).toMatchObject({ speed: 3, alive: true, label: "hero" });
            ok(bridge.set("Host/P3.Hero.speed", 8));
            expect(ok<any>(bridge.removeComponent("Host", "P3.Hero")).diff.before.fields.speed).toBe(8);
        });

        test("add and remove refusals: unknown type, non-component, Transform, missing object", () => {
            new GameObject("Host");
            expect(bridge.addComponent("Host", "No.Such")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.addComponent("Host", "Transform")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.addComponent("Host", 5 as any)).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.addComponent("Nobody", "P3.Plain")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.removeComponent("Nobody", "P3.Plain")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.removeComponent("Host", "Transform")).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.removeComponent("Host", 5 as any)).toMatchObject({ ok: false, code: "not-found" });
        });

        test("a second add of a single-instance type is refused, not silently reported", () => {
            new GameObject("Host");
            ok(bridge.addComponent("Host", "RectTransform"));
            expect(bridge.addComponent("Host", "RectTransform")).toMatchObject({ ok: false, code: "bad-args" });
        });

        test("component [k] selects the k-th of a type", () => {
            const go = new GameObject("Twin");
            go.addComponent(Plain);
            go.addComponent(Plain);
            expect(ok<any>(bridge.removeComponent("Twin", "P3.Plain[1]")).diff.path).toBe("Twin/P3.Plain");
            expect(go.getAllComponents().filter(c => c instanceof Plain)).toHaveLength(1);
            expect(bridge.removeComponent("Twin", "P3.Plain[3]")).toMatchObject({ ok: false, code: "not-found" });
        });

        test("DW-3.4 every new method returns locked while HostLock is closed", async () => {
            hero();
            HostLock._resetForTests();
            expect(bridge.tests()).toMatchObject({ ok: false, code: "locked" });
            expect(await bridge.runTest("x")).toMatchObject({ ok: false, code: "locked" });
            expect(await bridge.profile(1)).toMatchObject({ ok: false, code: "locked" });
            expect(bridge.set("Hero/P3.Hero.speed", 1)).toMatchObject({ ok: false, code: "locked" });
            expect(bridge.call("Hero", "P3.Hero", "bump")).toMatchObject({ ok: false, code: "locked" });
            expect(bridge.addComponent("Hero", "P3.Plain")).toMatchObject({ ok: false, code: "locked" });
            expect(bridge.removeComponent("Hero", "P3.Hero")).toMatchObject({ ok: false, code: "locked" });
        });
    });

    test("a type the engine registered before the bridge opened is never callable (fails closed)", () => {
        hero();
        RuntimeBridge._setEngineTypes([...TypeRegistry.all]);
        expect(bridge.call("Hero", "P3.Hero", "bump", [1])).toMatchObject({ ok: false, code: "bad-args" });
    });

    describe("write permission is host-only", () => {
        test("a frozen lock cannot be opened for writes", () => {
            HostLock._resetForTests();
            RuntimeBridge.lockHost();
            expect(RuntimeBridge.enable({ write: true })).toBe(false);
            expect(HostLock.writeOpen).toBe(false);
        });

        test("a plain enable leaves writes closed, and openWrite opens both", () => {
            HostLock._resetForTests();
            expect(RuntimeBridge.enable()).toBe(true);
            expect(HostLock.writeOpen).toBe(false);
            expect(HostLock.openWrite()).toBe(true);
            expect(HostLock.writeOpen).toBe(true);
        });
    });
});
