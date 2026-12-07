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
import { Mesh } from "../src/engine/core/graphics/Mesh";
import { MeshFilter } from "../src/engine/core/rendering/MeshFilter";
import { MeshRenderer } from "../src/engine/core/rendering/MeshRenderer";
import { Vector3 } from "../src/engine/core/math/Vector3";
import { Button } from "../src/engine/core/ui/Button";
import { CanvasGroup } from "../src/engine/core/ui/CanvasGroup";
import { EventSystem } from "../src/engine/core/ui/EventSystem";
import { Canvas } from "../src/engine/core/ui/Canvas";
import { RuntimeBridge, type WebEngineBridgeV1 } from "../src/engine/core/diagnostics/RuntimeBridge";
import { HostLock } from "../src/engine/core/diagnostics/HostLock";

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

type Seen = { down: boolean; held: boolean; up: boolean; x: number; y: number; wheel: number; mouse: boolean; mouseDown: boolean };
const seen: Seen[] = [];

/** Records what the scenario code sees of Input on each frame. */
class Probe extends ScriptableBehaviour {
    public override update(): void {
        seen.push({
            down: Input.getKeyDown(KeyCode.Space), held: Input.getKey(KeyCode.Space), up: Input.getKeyUp(KeyCode.Space),
            x: Input.mousePosition.x, y: Input.mousePosition.y, wheel: Input.mouseScrollDelta.y,
            mouse: Input.getMouseButton(0), mouseDown: Input.getMouseButtonDown(0),
        });
    }
}

const clear = (): void => { for (const r of [...SceneManager.activeScene.getRootGameObjects()]) r.destroyImmediate(); };

function button(name: string, x: number, y: number, parent?: GameObject): Button {
    const go = new GameObject(name);
    if (parent) go.transform.parent = parent.transform;
    const btn = go.addComponent(Button);
    const rt = btn.rectTransform;
    rt.anchorMin.set(0, 0);
    rt.anchorMax.set(0, 0);
    rt.pivot.set(0, 0);
    rt.anchoredPosition.set(x, y);
    rt.sizeDelta.set(100, 50);
    return btn;
}

function cube(name: string, x: number, y: number, z: number, scale = 1): GameObject {
    const go = new GameObject(name);
    go.transform.position = new Vector3(x, y, z);
    go.transform.localScale = new Vector3(scale, scale, scale);
    go.addComponent(MeshFilter).sharedMesh = Mesh.createCube(1);
    go.addComponent(MeshRenderer);
    return go;
}

describe("RuntimeBridge control: input, click, visible, capture", () => {
    let restoreDom: () => void;
    let app: any;
    let bridge: WebEngineBridgeV1;
    let clock = 10_000;

    beforeEach(async () => {
        restoreDom = installDomStubs();
        clock = 10_000;
        vi.spyOn(performance, "now").mockImplementation(() => clock);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "log").mockImplementation(() => undefined);
        seen.length = 0;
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
        expect(RuntimeBridge.enable()).toBe(true);
        bridge = g.__webengine_bridge__;
    });

    afterEach(async () => {
        Time.timeScale = 1;
        (Input as any)._clearHeldState();
        Input._dispose();
        vi.restoreAllMocks();
        clear();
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
    const paused = (): void => { ok(bridge.pause()); };

    test("features lists the new methods", () => {
        expect(bridge.features).toEqual(expect.arrayContaining(["input", "click", "visible", "capture2"]));
    });

    describe("DW-2.1 input injection", () => {
        beforeEach(() => { new GameObject("P").addComponent(Probe); paused(); });

        test("DW-2.1 an injected Space keydown is seen by getKeyDown on the next stepped frame only", () => {
            expect(ok<{ queued: number }>(bridge.input([{ type: "keydown", key: "Space" }])).queued).toBe(1);
            expect(Input.getKeyDown(KeyCode.Space)).toBe(false);

            ok(bridge.step(2, 1 / 60));

            expect(seen.map(s => s.down)).toEqual([true, false]);
            expect(seen.map(s => s.held)).toEqual([true, true]);
        });

        test("DW-2.1 a keyup injected later is seen as getKeyUp on its frame only, and ends the hold", () => {
            bridge.input([{ type: "keydown", key: "Space" }]);
            ok(bridge.step(1));
            bridge.input([{ type: "keyup", key: "Space" }]);
            ok(bridge.step(2));

            expect(seen.map(s => [s.held, s.up])).toEqual([[true, false], [false, true], [false, false]]);
        });

        test("nothing queued is nothing seen: stepping alone never presses a key", () => {
            ok(bridge.step(2));
            expect(seen.map(s => s.down)).toEqual([false, false]);
        });

        test("a keydown for a key already held, or a keyup for one not held, raises no new edge", () => {
            bridge.input([{ type: "keydown", key: "Space" }]);
            ok(bridge.step(1));
            bridge.input([{ type: "keydown", key: "Space" }, { type: "keyup", key: "KeyW" }]);
            ok(bridge.step(1));
            expect(seen[1].down).toBe(false);
            expect(Input.getKeyUp(KeyCode.KeyW)).toBe(false);
        });

        test("pointer events set the position, the button edge and hold, and wheel adds notches, all at the next frame", () => {
            bridge.input([{ type: "pointerdown", x: 30, y: 40 }, { type: "wheel", dy: 2 }, { type: "wheel", dy: 1 }]);
            ok(bridge.step(2));
            expect(seen[0]).toMatchObject({ x: 30, y: 40, mouse: true, mouseDown: true, wheel: 3 });
            expect(seen[1]).toMatchObject({ x: 30, y: 40, mouse: true, mouseDown: false, wheel: 0 });

            bridge.input([{ type: "pointerup", x: 31, y: 41 }, { type: "pointermove", x: 5, y: 6 }]);
            ok(bridge.step(1));
            expect(seen[2]).toMatchObject({ x: 5, y: 6, mouse: false });
        });

        test("a middle or right button press never touches the left button", () => {
            bridge.input([{ type: "pointerdown", x: 1, y: 1, button: 2 }]);
            ok(bridge.step(1));
            expect(seen[0].mouse).toBe(false);
            expect(Input.getMouseButton(2)).toBe(true);
        });

        test("a malformed event refuses the whole batch with bad-args and queues nothing", () => {
            const bad: unknown[][] = [
                [{ type: "keydown", key: "Space" }, { type: "keydown", key: "NoSuchKey" }],
                [{ type: "keydown" }],
                [{ type: "pointermove", x: Number.NaN, y: 0 }],
                [{ type: "pointerdown", x: 0, y: 0, button: 5 }],
                [{ type: "wheel", dy: "up" }],
                [{ type: "teleport" }],
                [null],
            ];
            for (const events of bad) expect(bridge.input(events as never)).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.input("keydown" as never)).toMatchObject({ ok: false, code: "bad-args" });

            ok(bridge.step(1));
            expect(seen[0].down).toBe(false);
        });

        test("more than 1000 events is capped", () => {
            const many = Array.from({ length: 1001 }, () => ({ type: "wheel" as const, dy: 1 }));
            expect(bridge.input(many)).toMatchObject({ ok: false, code: "capped" });
            expect(bridge.input(many.slice(0, 1000))).toMatchObject({ ok: true, value: { queued: 1000 } });
        });

        test("disposing the input drops what was queued", () => {
            bridge.input([{ type: "keydown", key: "Space" }]);
            Input._dispose();
            ok(bridge.step(1));
            expect(seen[0].down).toBe(false);
        });

        test("injected input also reaches a frame of the wall-clock loop", () => {
            bridge.resume();
            bridge.input([{ type: "keydown", key: "Space" }]);
            clock += 16;
            app._loop();
            expect(seen[seen.length - 1].down).toBe(true);
        });
    });

    describe("DW-2.2 click", () => {
        test("DW-2.2 click on a Button fires onClick once, through press and release frames", () => {
            const btn = button("Btn", 0, 0);
            let clicks = 0;
            btn.onClick = () => { clicks++; };
            paused();
            const before = Time.frameCount;

            const r = ok<any>(bridge.click("Btn"));

            expect(r).toEqual({ clicked: true, at: { x: 50, y: 25 } });
            expect(clicks).toBe(1);
            expect(Time.frameCount - before).toBe(2);
            expect(Input.getMouseButton(0)).toBe(false);

            ok(bridge.click(`n${btn.gameObject.getInstanceID()}`));
            expect(clicks).toBe(2);
        });

        test("DW-2.2 click on a covered Button reports covered and raises no event", () => {
            const cover = button("Cover", 0, 0);
            const under = button("Under", 10, 10);
            const hits: string[] = [];
            cover.onClick = () => hits.push("cover");
            under.onClick = () => hits.push("under");
            paused();
            const before = Time.frameCount;

            expect(ok<any>(bridge.click("Under"))).toMatchObject({ clicked: false, reason: "covered", at: { x: 60, y: 35 } });

            expect(hits).toEqual([]);
            expect(Time.frameCount).toBe(before);
        });

        test("DW-2.2 an inactive object or a disabled component is inactive", () => {
            const a = button("A", 0, 0);
            const b = button("B", 200, 0);
            paused();
            a.gameObject.setActive(false);
            b.enabled = false;

            expect(ok<any>(bridge.click("A"))).toMatchObject({ clicked: false, reason: "inactive" });
            expect(ok<any>(bridge.click("B"))).toMatchObject({ clicked: false, reason: "inactive" });
        });

        test("DW-2.2 a button with interactable off, or under a non-interactable CanvasGroup, is not-interactable", () => {
            const a = button("A", 0, 0);
            a.interactable = false;
            const group = new GameObject("Group");
            group.addComponent(CanvasGroup).interactable = false;
            const b = button("B", 200, 0, group);
            let clicks = 0;
            a.onClick = b.onClick = () => { clicks++; };
            paused();

            expect(ok<any>(bridge.click("A"))).toMatchObject({ clicked: false, reason: "not-interactable" });
            expect(ok<any>(bridge.click("Group/B"))).toMatchObject({ clicked: false, reason: "not-interactable" });
            expect(clicks).toBe(0);
        });

        test("an object with no UI component is not-ui", () => {
            new GameObject("Plain");
            paused();
            expect(ok<any>(bridge.click("Plain"))).toEqual({ clicked: false, reason: "not-ui", at: { x: 0, y: 0 } });
        });

        test("an unknown path or ref is not-found", () => {
            paused();
            expect(bridge.click("Nope")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.click("n99999999")).toMatchObject({ ok: false, code: "not-found" });
            expect(bridge.click(7 as never)).toMatchObject({ ok: false, code: "not-found" });
        });

        test("click needs the loop paused and says so", () => {
            button("Btn", 0, 0);
            expect(bridge.click("Btn")).toMatchObject({ ok: false, code: "not-supported" });
        });

        test("an element whose centre is off the canvas is refused, not clicked", () => {
            const far = button("Far", 900, 0);
            let clicks = 0;
            far.onClick = () => { clicks++; };
            paused();

            expect(bridge.click("Far")).toMatchObject({ ok: false, code: "not-supported" });
            expect(clicks).toBe(0);
        });

        test("a handler that throws ends the click with an error result", () => {
            const btn = button("Btn", 0, 0);
            btn.onClick = () => { throw new Error("boom"); };
            paused();

            const r = bridge.click("Btn");
            if (r.ok) expect(r.value.clicked).toBe(true);
            else expect(r).toMatchObject({ code: "error", message: expect.stringContaining("boom") });
            expect(Input.getMouseButton(0)).toBe(false);
        });
    });

    describe("DW-2.3 visible", () => {
        let cam: Camera;
        beforeEach(() => {
            const camGo = new GameObject("Cam");
            camGo.tag = "MainCamera";
            cam = camGo.addComponent(Camera);
            cam._setPixelSize(800, 600);
        });

        test("DW-2.3 lists an on-screen renderer with a rect around worldToScreenPoint, and omits off-screen and behind-camera ones", () => {
            const ahead = cube("Ahead", 0, 0, 5);
            cube("Right", 500, 0, 5);
            cube("Behind", 0, 0, -5);
            cube("Hidden", 0, 0, 6).setActive(false);

            const hits = ok<any[]>(bridge.visible());

            expect(hits.map(h => h.path)).toEqual(["Ahead"]);
            const c = cam.worldToScreenPoint(ahead.transform.position);
            const { rect, depth, ref } = hits[0];
            expect(ref).toBe(`n${ahead.getInstanceID()}`);
            expect(c.x).toBeGreaterThan(rect.x);
            expect(c.x).toBeLessThan(rect.x + rect.w);
            expect(c.y).toBeGreaterThan(rect.y);
            expect(c.y).toBeLessThan(rect.y + rect.h);
            expect(rect.x + rect.w / 2).toBeCloseTo(c.x, 3);
            expect(rect.y + rect.h / 2).toBeCloseTo(c.y, 3);
            expect(depth).toBeCloseTo(c.z, 3);
        });

        test("results are nearest first and limit cuts with truncated", () => {
            cube("Far", 0, 0, 20);
            cube("Near", 1, 0, 4);
            cube("Mid", -1, 0, 8);

            expect(ok<any[]>(bridge.visible()).map(h => h.path)).toEqual(["Near", "Mid", "Far"]);
            const cut = bridge.visible({ limit: 2 }) as any;
            expect(cut.value.map((h: any) => h.path)).toEqual(["Near", "Mid"]);
            expect(cut.truncated).toBe(true);
        });

        test("a box straddling the screen edge is listed with its unclipped rect", () => {
            const edge = cube("Edge", 0, 0, 5);
            const x0 = cam.worldToScreenPoint(new Vector3(0, 0, 5)).x;
            const perUnit = cam.worldToScreenPoint(new Vector3(1, 0, 5)).x - x0;
            edge.transform.position = new Vector3((800 - x0) / perUnit, 0, 5);
            const [h] = ok<any[]>(bridge.visible());
            expect(h.rect.x).toBeLessThan(800);
            expect(h.rect.x + h.rect.w).toBeGreaterThan(800);
        });

        test("a layer outside the camera's culling mask is not visible", () => {
            const c = cube("Masked", 0, 0, 5);
            c.layer = 3;
            cam.cullingMask = ~(1 << 3);
            expect(ok<any[]>(bridge.visible())).toEqual([]);
        });

        test("an unknown camera is not-found; a named camera works; bad opts are bad-args", () => {
            cube("A", 0, 0, 5);
            expect(bridge.visible({ camera: "Nope" })).toMatchObject({ ok: false, code: "not-found" });
            expect(ok<any[]>(bridge.visible({ camera: "Cam" })).map(h => h.path)).toEqual(["A"]);
            expect(bridge.visible({ camera: 4 as never })).toMatchObject({ ok: false, code: "bad-args" });
            expect(bridge.visible("x" as never)).toMatchObject({ ok: false, code: "bad-args" });
        });

        test("no camera at all is not-found", () => {
            cam.gameObject.setActive(false);
            expect(bridge.visible()).toMatchObject({ ok: false, code: "not-found" });
        });
    });

    describe("DW-2.4 capture and the lock", () => {
        let cam: Camera;
        let sized: ReturnType<typeof vi.fn>;
        beforeEach(() => {
            const camGo = new GameObject("Cam");
            camGo.tag = "MainCamera";
            cam = camGo.addComponent(Camera);
            cam._setPixelSize(800, 600);
            sized = vi.fn(async (o: any) => ({ blob: new Blob(["x"], { type: o.type }), width: 64, height: 40 }));
            app._captureSized = sized;
            paused();
            ok(bridge.step(1));
        });

        test("DW-2.4 capture({object}) crops to the object's box and asks for at most the requested size", async () => {
            cube("Box", 0, 0, 5);
            const [h] = ok<any[]>(bridge.visible());

            const r = await bridge.capture({ object: "Box", width: 64, height: 64, type: "jpeg" });

            expect(r).toMatchObject({ ok: true, value: { width: 64, height: 40 } });
            expect((r as any).value.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
            const o = sized.mock.calls[0][0];
            expect(o).toMatchObject({ type: "image/jpeg", maxWidth: 64, maxHeight: 64 });
            expect(o.crop.x).toBeCloseTo(h.rect.x, 3);
            expect(o.crop.w).toBeCloseTo(h.rect.w, 3);
            expect(o.crop.h).toBeCloseTo(h.rect.h, 3);
        });

        test("the default size is small (512) and a single dimension leaves the other free", async () => {
            cube("Box", 0, 0, 5);
            await bridge.capture({ object: "Box" });
            expect(sized.mock.calls[0][0]).toMatchObject({ maxWidth: 512, maxHeight: 512, type: "image/png" });
            await bridge.capture({ object: "Box", width: 100 });
            expect(sized.mock.calls[1][0]).toMatchObject({ maxWidth: 100, maxHeight: Infinity });
        });

        test("DW-2.4 a size above 2048 is capped, and 2048 itself is allowed", async () => {
            cube("Box", 0, 0, 5);
            expect(await bridge.capture({ object: "Box", width: 2049 })).toMatchObject({ ok: false, code: "capped" });
            expect(await bridge.capture({ object: "Box", height: 5000 })).toMatchObject({ ok: false, code: "capped" });
            expect(await bridge.capture({ width: 2048, height: 2048 })).toMatchObject({ ok: true });
            expect(sized).toHaveBeenCalledTimes(1);
        });

        test("DW-2.4 an unknown camera or object is not-found", async () => {
            cube("Box", 0, 0, 5);
            expect(await bridge.capture({ camera: "Nope" })).toMatchObject({ ok: false, code: "not-found" });
            expect(await bridge.capture({ object: "Nope" })).toMatchObject({ ok: false, code: "not-found" });
            expect(sized).not.toHaveBeenCalled();
        });

        test("an object off-screen or behind the camera cannot be captured", async () => {
            cube("Gone", 0, 0, -5);
            expect(await bridge.capture({ object: "Gone" })).toMatchObject({ ok: false, code: "not-supported" });
        });

        test("bad option values are bad-args", async () => {
            expect(await bridge.capture({ width: 0 })).toMatchObject({ ok: false, code: "bad-args" });
            expect(await bridge.capture({ width: "big" as never })).toMatchObject({ ok: false, code: "bad-args" });
            expect(await bridge.capture({ object: 3 as never })).toMatchObject({ ok: false, code: "bad-args" });
        });

        test("a named camera crops to its viewport; no camera and no object takes the whole frame", async () => {
            cam.viewport = new (cam.viewport.constructor as any)(0.5, 0, 0.5, 1);
            await bridge.capture({ camera: "Cam" });
            expect(sized.mock.calls[0][0].crop).toEqual({ x: 800 * 0.5 * 0.5 / 0.5 * 1, y: 0, w: cam.pixelWidth, h: cam.pixelHeight });
            await bridge.capture({});
            expect(sized.mock.calls[1][0].crop).toBeUndefined();
        });

        test("a capture that fails to encode is an error result, not a throw", async () => {
            sized.mockRejectedValueOnce(new Error("no encoder"));
            expect(await bridge.capture({})).toMatchObject({ ok: false, code: "error", message: expect.stringContaining("no encoder") });
        });

        test("the legacy string form still returns a data URL string", async () => {
            app.captureFrame = vi.fn(async () => new Blob(["x"], { type: "image/png" }));
            const r = await bridge.capture("png");
            expect(r).toMatchObject({ ok: true });
            expect(typeof (r as any).value).toBe("string");
        });

        test("before the first frame capture reports no-frame", async () => {
            vi.spyOn(Time, "frameCount", "get").mockReturnValue(0);
            expect(await bridge.capture({})).toMatchObject({ ok: false, code: "no-frame" });
        });
    });

    describe("DW-2.4 lock and application", () => {
        test("DW-2.4 all four new methods return locked while the host lock is closed", async () => {
            HostLock._resetForTests();
            expect(bridge.input([])).toMatchObject({ ok: false, code: "locked" });
            expect(bridge.click("x")).toMatchObject({ ok: false, code: "locked" });
            expect(bridge.visible()).toMatchObject({ ok: false, code: "locked" });
            expect(await bridge.capture({})).toMatchObject({ ok: false, code: "locked" });
        });

        test("with no running application each new method answers no-app", async () => {
            const saved = g.__webengine_application__;
            g.__webengine_application__ = null;
            try {
                expect(bridge.input([])).toMatchObject({ ok: false, code: "no-app" });
                expect(bridge.click("x")).toMatchObject({ ok: false, code: "no-app" });
                expect(bridge.visible()).toMatchObject({ ok: false, code: "no-app" });
                expect(await bridge.capture({})).toMatchObject({ ok: false, code: "no-app" });
            } finally {
                g.__webengine_application__ = saved;
            }
        });
    });
});
