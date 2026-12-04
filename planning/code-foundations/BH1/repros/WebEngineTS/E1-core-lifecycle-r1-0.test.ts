import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../../src/engine/core/ScriptableBehaviour";
import { Time } from "../../src/engine/core/Time";
import { Input } from "../../src/engine/core/Input";
import { KeyCode } from "../../src/engine/core/KeyCode";
import { GraphicsAPI, GraphicsPowerPreference } from "../../src/engine/core/rendering/RenderBackend";
import type {
    RenderBackend, RenderBackendOptions, RenderBackendStats,
} from "../../src/engine/core/rendering/RenderBackend";

/**
 * Scenario and component callbacks are user code and can throw. The next frame
 * is already scheduled by then, so the loop runs on — and used to run on with
 * `Time` stuck inside the fixed phase and `Input` never reset, for the rest of
 * the session. Audit part 4, F21.
 *
 * These tests turn `ScriptableBehaviour.isolateCallbackErrors` off, because a
 * frame cut short is exactly what isolation prevents (F22). Without that line
 * the saboteur's throw never leaves the script, the frame completes normally,
 * and every assertion below passes for the wrong reason.
 */

class FakeBackend implements RenderBackend {
    public readonly api = GraphicsAPI.WebGPU;
    public pixelRatio: number;
    public exposure: number = 1;
    public shadowsEnabled: boolean = true;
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

/** Window listeners the engine installed, so a test can deliver a real event. */
const windowListeners = new Map<string, (event: unknown) => void>();

/** The smallest DOM the Application constructor and input plumbing touch. */
function installDomStubs(): () => void {
    const listeners = { addEventListener() {}, removeEventListener() {} };
    const g = globalThis as Record<string, unknown>;
    const saved = { window: g.window, document: g.document, raf: g.requestAnimationFrame };

    windowListeners.clear();
    g.window = {
        addEventListener(type: string, handler: (event: unknown) => void) {
            windowListeners.set(type, handler);
        },
        removeEventListener(type: string) { windowListeners.delete(type); },
        devicePixelRatio: 1, innerWidth: 800, innerHeight: 600,
    };
    g.document = { ...listeners, pointerLockElement: null };
    // The loop schedules the next frame before running anything, which is the
    // reason a throw does not stop it. Here it must schedule nothing.
    g.requestAnimationFrame = () => 0;

    return () => {
        g.window = saved.window;
        g.document = saved.document;
        g.requestAnimationFrame = saved.raf;
    };
}

function stubCanvas(): HTMLCanvasElement {
    return {
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement;
}

async function loadApplication() {
    return (await import("../../src/engine/core/Application")).Application;
}


let fixedCalls = 0;
class Counter extends ScriptableBehaviour {
    public override fixedUpdate(): void { fixedCalls++; }
}
describe("timeScale and fixed update", () => {
    let restoreDom: () => void;
    let app: any;
    beforeEach(async () => {
        restoreDom = installDomStubs();
        const Application = await loadApplication();
        Application.backendFactory = options => new FakeBackend(options);
        app = new Application(stubCanvas());
        app.isPlaying = true;
        new GameObject("C").addComponent(Counter);
        app._lastFrameTime = performance.now() - 100; app._loop(); // settle start
    });
    afterEach(async () => {
        Time.timeScale = 1;
        const Application = await loadApplication();
        Application.current?.dispose();
        Application.backendFactory = null;
        restoreDom();
    });
    test("timeScale 0 -> no fixedUpdate", () => {
        Time.timeScale = 0;
        fixedCalls = 0;
        for (let i = 0; i < 10; i++) { app._lastFrameTime = performance.now() - 100; app._loop(); }
        expect(fixedCalls).toBe(0);
    });
});
