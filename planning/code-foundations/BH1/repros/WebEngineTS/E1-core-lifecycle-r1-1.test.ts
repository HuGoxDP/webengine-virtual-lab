import { test, expect, vi } from "vitest";
import { GraphicsAPI } from "../../src/engine/core/rendering/RenderBackend";
import { Time } from "../../src/engine/core/Time";
import { SceneManager } from "../../src/engine/core/SceneManager";

class FakeBackend {
    api = GraphicsAPI.WebGPU; pixelRatio = 1; exposure = 1; shadowsEnabled = true; stats = null;
    setSize() {} setClearColor() {} clear() {} renderScene() {} readPixels() { return false; } warmup() {} dispose() {}
}

test("Time.fixedDeltaTime is honoured by the loop", async () => {
    const { Application } = await import("../../src/engine/core/Application");
    const g = globalThis as any;
    const noop = () => {};
    g.window = { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 };
    g.document = { addEventListener: noop, removeEventListener: noop, pointerLockElement: null };
    g.requestAnimationFrame = () => 0;
    const canvas: any = { addEventListener: noop, removeEventListener: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
    Application.backendFactory = (o: any) => new FakeBackend() as any;
    const app: any = new Application(canvas);
    let calls = 0, sum = 0;
    const scene: any = new Proxy({ _fixedUpdate() { calls++; sum += Time.deltaTime; } }, {
        get: (t: any, k) => (k in t ? t[k] : k === '_internalThreeScene' ? { updateMatrixWorld() {}, children: [] } : () => {}),
    });
    vi.spyOn(SceneManager, "activeScene", "get").mockReturnValue(scene);
    let t = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => t);
    app.isPlaying = true; app._lastFrameTime = t; app._fixedUpdateAccumulator = 0;
    Time.fixedDeltaTime = 0.01;
    for (let i = 0; i < 60; i++) { t += 1000 / 60; try { app._loop(); } catch (e) { console.log("loop err", String(e).slice(0, 200)); break; } }
    console.log("calls", calls, "sum", sum);
    expect(calls).toBeGreaterThan(90);
    expect(sum).toBeCloseTo(1, 1);
});
