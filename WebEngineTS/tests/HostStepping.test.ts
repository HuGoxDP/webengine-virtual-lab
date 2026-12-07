import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { GraphicsAPI, GraphicsPowerPreference } from "../src/engine/core/rendering/RenderBackend";
import type { RenderBackend, RenderBackendOptions, RenderBackendStats } from "../src/engine/core/rendering/RenderBackend";
import { Time } from "../src/engine/core/Time";
import { Input } from "../src/engine/core/Input";
import { SceneManager } from "../src/engine/core/SceneManager";
import { GameObject } from "../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../src/engine/core/ScriptableBehaviour";
import { Physics } from "../src/engine/physics/Physics";
import { Random } from "../src/engine/core/math/Random";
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
    const listeners = { addEventListener() {}, removeEventListener() {} };
    const saved = { window: g.window, document: g.document, raf: g.requestAnimationFrame };
    g.window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 };
    g.document = { ...listeners, pointerLockElement: null };
    g.requestAnimationFrame = vi.fn(() => 0);
    return () => { g.window = saved.window; g.document = saved.document; g.requestAnimationFrame = saved.raf; };
}

const stubCanvas = (): HTMLCanvasElement => ({
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
} as unknown as HTMLCanvasElement);

const counts = { fixed: 0, update: 0 };

/** Moves by a seeded random step each update, so a run's end position encodes the whole sequence. */
class Walker extends ScriptableBehaviour {
    public override update(): void {
        counts.update++;
        const p = this.transform.position;
        p.x += Random.value;
        p.y += Random.range(0, 1);
        this.transform.position = p;
    }
    public override fixedUpdate(): void { counts.fixed++; }
}

describe("Host stepping, seeded Random, axes", () => {
    let restoreDom: () => void;
    let app: any;
    let clock = 10_000;
    let bridge: WebEngineBridgeV1;

    const frames = () => Time.frameCount;
    const keys = () => (Input as any)._currentKeys as Set<string>;

    beforeEach(async () => {
        restoreDom = installDomStubs();
        clock = 10_000;
        vi.spyOn(performance, "now").mockImplementation(() => clock);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "log").mockImplementation(() => undefined);
        counts.fixed = 0;
        counts.update = 0;
        HostLock._resetForTests();
        const { Application } = await import("../src/engine/core/Application");
        Application.backendFactory = o => new FakeBackend(o);
        app = new Application(stubCanvas());
        app.isPlaying = true;
        app._lastFrameTime = clock;
        app._fixedUpdateAccumulator = 0;
        for (const root of [...SceneManager.activeScene.getRootGameObjects()]) root.destroyImmediate();
        expect(RuntimeBridge.enable()).toBe(true);
        bridge = g.__webengine_bridge__;
    });

    afterEach(async () => {
        Time.timeScale = 1;
        Time.fixedDeltaTime = 0.02;
        Time.maximumDeltaTime = 0.1;
        keys().clear();
        vi.restoreAllMocks();
        const { Application } = await import("../src/engine/core/Application");
        Application.current?.dispose();
        Application.backendFactory = null;
        Application.powerPreference = GraphicsPowerPreference.HighPerformance;
        HostLock._resetForTests();
        restoreDom();
    });

    function walkerRun(seed: number): [number, number] {
        for (const root of [...SceneManager.activeScene.getRootGameObjects()]) root.destroyImmediate();
        const go = new GameObject("Walker");
        go.addComponent(Walker);
        bridge.seed(seed);
        expect(bridge.step(10, 1 / 60).ok).toBe(true);
        const p = go.transform.position;
        return [p.x, p.y];
    }

    describe("DW-1.1 step", () => {
        test("DW-1.1 paused step(10, 1/60) advances exactly 10 frames, updates 10x, fixed steps per Time, renders each", () => {
            new GameObject("W").addComponent(Walker);
            const render = vi.spyOn(app, "_render");
            const physics = vi.spyOn(Physics, "_step");
            expect(bridge.pause().ok).toBe(true);
            const before = frames();
            const r = bridge.step(10, 1 / 60);
            expect(r).toEqual({ ok: true, value: { frame: before + 10, ran: 10 } });
            expect(frames()).toBe(before + 10);
            expect(counts.update).toBe(10);
            expect(counts.fixed).toBe(8);
            expect(physics).toHaveBeenCalledTimes(8);
            expect(render).toHaveBeenCalledTimes(10);
            expect(Time.deltaTime).toBeCloseTo(1 / 60, 9);
        });

        test("DW-1.1 default dt is Time.fixedDeltaTime: one frame, one fixed step", () => {
            const physics = vi.spyOn(Physics, "_step");
            bridge.pause();
            bridge.step(3);
            expect(physics).toHaveBeenCalledTimes(3);
            expect(Time.unscaledDeltaTime).toBeCloseTo(0.02, 9);
        });

        test("DW-1.1 same seed gives identical object positions, another seed does not", () => {
            bridge.pause();
            const a = walkerRun(7);
            const b = walkerRun(7);
            const c = walkerRun(8);
            expect(b).toEqual(a);
            expect(c).not.toEqual(a);
        });

        test("DW-1.1 pause stops the wall-clock loop and does not reschedule it", () => {
            bridge.pause();
            const raf = g.requestAnimationFrame as ReturnType<typeof vi.fn>;
            raf.mockClear();
            const before = frames();
            clock += 500;
            app._loop();
            expect(frames()).toBe(before);
            expect(raf).not.toHaveBeenCalled();
        });

        test("DW-1.1 timeScale applies to stepped frames (scaled delta, unscaled counted)", () => {
            bridge.pause();
            expect(bridge.timeScale(0.5)).toEqual({ ok: true, value: { timeScale: 0.5 } });
            bridge.step(1, 0.05);
            expect(Time.deltaTime).toBeCloseTo(0.025, 9);
            expect(Time.unscaledDeltaTime).toBeCloseTo(0.05, 9);
        });
    });

    describe("DW-1.2 Random", () => {
        const seq = (n: number) => Array.from({ length: n }, () => Random.value);

        test("DW-1.2 Random.seed(42) gives the same sequence twice", () => {
            Random.seed(42);
            const a = seq(20);
            Random.seed(42);
            expect(seq(20)).toEqual(a);
            Random.seed(43);
            expect(seq(20)).not.toEqual(a);
        });

        test("value stays in [0, 1) and range follows Unity (float [a,b], int [a,b))", () => {
            Random.seed(1);
            for (let i = 0; i < 2000; i++) {
                const v = Random.value;
                expect(v >= 0 && v < 1).toBe(true);
                const f = Random.range(-2.5, 4);
                expect(f >= -2.5 && f <= 4).toBe(true);
                const n = Random.range(3, 7);
                expect(Number.isInteger(n) && n >= 3 && n < 7).toBe(true);
            }
            const seen = new Set(Array.from({ length: 500 }, () => Random.range(0, 3)));
            expect([...seen].sort()).toEqual([0, 1, 2]);
            expect(Random.range(5, 5)).toBe(5);
            expect(Random.range(2, 2.5)).toBeGreaterThanOrEqual(2);
        });

        test("seed truncates fractions and wraps modulo 2^32 deterministically", () => {
            Random.seed(2 ** 32 + 5);
            const a = Random.value;
            Random.seed(5.9);
            expect(Random.value).toBe(a);
        });
    });

    describe("DW-1.3 Input.getAxis", () => {
        test("DW-1.3 getAxis follows held keys with smoothing, then decays", () => {
            bridge.pause();
            keys().add("KeyD");
            bridge.step(1, 0.1);
            const first = Input.getAxis("Horizontal");
            expect(first).toBeGreaterThan(0);
            expect(first).toBeLessThan(1);
            bridge.step(30, 0.1);
            expect(Input.getAxis("Horizontal")).toBe(1);
            expect(Input.getAxis("Vertical")).toBe(0);

            keys().delete("KeyD");
            keys().add("KeyS");
            bridge.step(1, 0.1);
            expect(Input.getAxis("Horizontal")).toBeLessThan(1);
            expect(Input.getAxis("Vertical")).toBeLessThan(0);
            bridge.step(60, 0.1);
            expect(Input.getAxis("Horizontal")).toBe(0);
            expect(Input.getAxis("Vertical")).toBe(-1);
        });

        test("DW-1.3 the wall-clock loop also drives the axes", () => {
            keys().add("KeyW");
            clock += 16;
            app._loop();
            expect(Input.getAxis("Vertical")).toBeGreaterThan(0);
        });

        test("dispose zeroes the axes", () => {
            keys().add("KeyD");
            clock += 16;
            app._loop();
            expect(Input.getAxis("Horizontal")).toBeGreaterThan(0);
            app.dispose();
            expect(Input.getAxis("Horizontal")).toBe(0);
        });

        test("DW-1.3 G10 is gone from known-issues.json", () => {
            const doc = JSON.parse(readFileSync(new URL("../docs/ai/known-issues.json", import.meta.url), "utf8"));
            expect(doc.issues.some((i: { gap: string }) => i.gap === "G10")).toBe(false);
        });
    });

    describe("DW-1.4 edge cases", () => {
        test("DW-1.4 features advertise time and random", () => {
            expect(bridge.features).toEqual(expect.arrayContaining(["time", "random"]));
        });

        test("DW-1.4 step(0) runs nothing", () => {
            bridge.pause();
            const before = frames();
            expect(bridge.step(0)).toEqual({ ok: true, value: { frame: before, ran: 0 } });
            expect(frames()).toBe(before);
        });

        test("DW-1.4 step(10001) is capped and runs nothing", () => {
            bridge.pause();
            const before = frames();
            const r = bridge.step(10_001);
            expect(r.ok === false && r.code).toBe("capped");
            expect(frames()).toBe(before);
        });

        test.each([
            ["negative n", -1, 0.01],
            ["fractional n", 1.5, 0.01],
            ["NaN n", NaN, 0.01],
            ["negative dt", 1, -0.01],
            ["NaN dt", 1, NaN],
            ["Infinity dt", 1, Infinity],
            ["dt above maximumDeltaTime", 1, 0.5],
            ["string dt", 1, "0.01" as unknown as number],
        ])("DW-1.4 bad args: %s", (_name, n, dt) => {
            bridge.pause();
            const before = frames();
            const r = bridge.step(n, dt);
            expect(r.ok === false && r.code).toBe("bad-args");
            expect(frames()).toBe(before);
        });

        test("DW-1.4 dt 0 is allowed", () => {
            bridge.pause();
            expect(bridge.step(2, 0)).toMatchObject({ ok: true, value: { ran: 2 } });
            expect(Time.deltaTime).toBe(0);
        });

        test("DW-1.4 step while not paused is not-supported and runs nothing", () => {
            const before = frames();
            const r = bridge.step(5);
            expect(r.ok === false && r.code).toBe("not-supported");
            expect(frames()).toBe(before);
            bridge.pause();
            bridge.resume();
            expect(bridge.step(1).ok).toBe(false);
        });

        test("DW-1.4 a throwing frame ends the batch and reports its frame", () => {
            bridge.pause();
            let calls = 0;
            vi.spyOn(app, "_render").mockImplementation(() => {
                if (++calls === 3) throw new Error("boom");
            });
            const start = frames();
            const r = bridge.step(10, 0.01);
            expect(r.ok).toBe(true);
            if (!r.ok) return;
            expect(r.value.ran).toBe(3);
            expect(r.value.frame).toBe(start + 3);
            expect(r.value.error).toMatchObject({ frame: start + 3, message: "Error: boom" });
            expect(r.value.error!.stack).toContain("boom");
            expect(calls).toBe(3);
            expect(bridge.step(1, 0.01)).toMatchObject({ ok: true, value: { ran: 1 } });
        });

        test("DW-1.4 a thrown frame still resets per-frame input", () => {
            bridge.pause();
            vi.spyOn(app, "_render").mockImplementation(() => { throw new Error("x"); });
            (Input as any)._downKeys.add("Space");
            bridge.step(1, 0.01);
            expect(Input.getKeyDown("Space")).toBe(false);
        });

        test("DW-1.4 resume restores the wall clock without a huge first delta", () => {
            bridge.pause();
            bridge.step(2, 0.01);
            const raf = g.requestAnimationFrame as ReturnType<typeof vi.fn>;
            raf.mockClear();
            clock += 60_000;
            expect(bridge.resume().ok).toBe(true);
            expect(raf).toHaveBeenCalledTimes(1);
            clock += 16;
            app._loop();
            expect(Time.unscaledDeltaTime).toBeCloseTo(0.016, 6);
            expect(app._isHostPaused).toBe(false);
        });

        test("DW-1.4 pause and resume are idempotent and never double-schedule", () => {
            const raf = g.requestAnimationFrame as ReturnType<typeof vi.fn>;
            app._loop();
            raf.mockClear();
            expect(bridge.pause().ok && bridge.pause().ok).toBe(true);
            expect(bridge.resume().ok && bridge.resume().ok).toBe(true);
            expect(raf.mock.calls.length).toBeLessThanOrEqual(1);
        });

        test("DW-1.4 pause with the loop stopped is not-supported", () => {
            app.isPlaying = false;
            const r = bridge.pause();
            expect(r.ok === false && r.code).toBe("not-supported");
        });

        test("run() clears a leftover pause", () => {
            bridge.pause();
            app.stop();
            app.run();
            expect(app._isHostPaused).toBe(false);
        });

        test("DW-1.4 timeScale and seed validate and report", () => {
            expect(bridge.timeScale()).toEqual({ ok: true, value: { timeScale: 1 } });
            for (const bad of [-1, NaN, Infinity, "2" as unknown as number]) {
                const r = bridge.timeScale(bad);
                expect(r.ok === false && r.code).toBe("bad-args");
            }
            expect(Time.timeScale).toBe(1);
            expect(bridge.timeScale(0)).toEqual({ ok: true, value: { timeScale: 0 } });
            for (const bad of [NaN, Infinity, "1" as unknown as number]) {
                const r = bridge.seed(bad);
                expect(r.ok === false && r.code).toBe("bad-args");
            }
            expect(bridge.seed(42)).toEqual({ ok: true, value: { seed: 42 } });
            const a = Random.value;
            bridge.seed(42);
            expect(Random.value).toBe(a);
        });

        test("DW-1.4 no application gives no-app", () => {
            const saved = g.__webengine_application__;
            g.__webengine_application__ = null;
            for (const r of [bridge.pause(), bridge.resume(), bridge.step(1)]) expect(r.ok === false && r.code).toBe("no-app");
            g.__webengine_application__ = saved;
        });

        test("DW-1.4 a closed HostLock refuses every control method and changes nothing", () => {
            bridge.pause();
            const before = frames();
            HostLock._resetForTests();
            const results = [bridge.pause(), bridge.resume(), bridge.step(1), bridge.timeScale(3), bridge.seed(9)];
            for (const r of results) expect(r.ok === false && r.code).toBe("locked");
            expect(frames()).toBe(before);
            expect(Time.timeScale).toBe(1);
            expect(app._isHostPaused).toBe(true);
        });
    });
});
