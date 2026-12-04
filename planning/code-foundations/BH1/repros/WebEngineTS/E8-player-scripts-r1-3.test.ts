// tests/PlayerRuntime.test.ts
// ============================================================
// The player side (src/player/player/PlayerRuntime.ts): what it refuses to start under, whose port it accepts, what
// it does with a malformed `load`, and that it drives the engine in the order the design needs (diagnostics lock and
// engine URL before any scenario code runs). The window, the document and the engine are doubles; the port is a real
// MessageChannel. Phase 3 of the player-isolation plan, DW-3.2 (player half).
// ============================================================

import { afterEach, describe, expect, test, vi } from "vitest";
import { PLAYER_EXPECTED_ORIGIN, bootPlayer, type PlayerEngine } from "../../src/player/player/PlayerRuntime";
import { FakeEventTarget, FakeWindow, messageEvent } from "../_playerFakes";

const ENGINE_URL = "https://platform.test/engine/WebEngineTS.standalone.js";
const BASIS_URL = "https://platform.test/basis/";

interface Timer { fn: () => void; ms: number }

function makeWindow(over: { origin?: string; topLevel?: boolean } = {}) {
    const parent = new FakeWindow();
    const win: any = new FakeEventTarget();
    win.parent = over.topLevel ? win : parent;
    win.opener = new FakeWindow();
    win.origin = over.origin ?? "null";
    win.postMessage = vi.fn();
    const consoleError = vi.fn();
    win.console = { error: consoleError };
    const timers = { intervals: [] as Timer[], timeouts: [] as Timer[] };
    win.setInterval = (fn: () => void, ms: number) => timers.intervals.push({ fn, ms });
    win.setTimeout = (fn: () => void, ms: number) => timers.timeouts.push({ fn, ms });

    const document: any = new FakeEventTarget();
    const canvases: any[] = [];
    document.body = { style: { cssText: "" }, children: [] as any[], append(el: any) { this.children.push(el); } };
    document.createElement = () => {
        const canvas: any = new FakeEventTarget();
        canvas.style = { cssText: "" };
        canvases.push(canvas);
        return canvas;
    };
    win.document = document;
    return { win, parent, timers, canvases, document, consoleError };
}

const PNG_HEAD = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeEngine(options: { frameCount?: number } = {}) {
    const log: string[] = [];
    const state = { frameCount: options.frameCount ?? 0, timeScale: 1 };
    const profiler = {
        set diagnosticsAllowed(value: boolean) { log.push(`allowed=${value}`); },
        enableToggle: vi.fn(() => log.push("enableToggle")),
        showOverlay: vi.fn(() => log.push("showOverlay")),
        toggleOverlay: vi.fn(),
        snapshot: () => ({ renderer: { estimatedTextureVramBytes: 100, estimatedGeometryVramBytes: 20, estimatedRenderTargetVramBytes: 3 } }),
    };
    const scenario: { onResult: ((r: { score: number; completed: boolean }) => void) | null; engineModuleUrl: string | null } = { onResult: null, set engineModuleUrl(url: string | null) { log.push(`engineModuleUrl=${url}`); } };
    const texture = { set ktx2TranscoderPath(path: string) { log.push(`ktx2=${path}`); } };
    const load = vi.fn(async (_input: unknown, onProgress: (p: { progress: number; currentOperation: string }) => void) => {
        log.push("scenario-loading");
        onProgress({ progress: 0.5, currentOperation: "halfway" });
    });
    const captureFrame = vi.fn(async (_options: unknown) => new Blob([PNG_HEAD, "pixels"], { type: "image/png" }));
    class Application {
        constructor(public canvas: unknown) { log.push("app"); }
        captureFrame = captureFrame;
        loadScenarioFromBuffer = load;
        loadScenarioFromManifest = load;
    }
    const engine = {
        Application, MemoryProfiler: profiler, Scenario: scenario, Texture2D: texture,
        AudioManager: { resume: vi.fn(async () => undefined) },
        BuildInfo: { version: "0.1.0-test", builtAt: "2026-10-25T00:00:00.000Z" },
        Time: {
            get frameCount() { return state.frameCount; },
            get timeScale() { return state.timeScale; },
            set timeScale(value: number) { state.timeScale = value; },
        },
    };
    return { engine: engine as unknown as PlayerEngine, log, state, profiler, load, scenario, captureFrame };
}

let openPorts: MessagePort[] = [];
afterEach(() => { openPorts.forEach(p => p.close()); openPorts = []; vi.restoreAllMocks(); });

const flush = () => new Promise(resolve => setTimeout(resolve, 25));

/** Boots a player and hands it a port, as the host does. `fromPlayer` collects what the player sends back. */
function startPlayer(options: { engine?: ReturnType<typeof makeEngine>; now?: () => number; importEngine?: (url: string) => Promise<PlayerEngine> } = {}) {
    const w = makeWindow();
    const e = options.engine ?? makeEngine();
    const importEngine = vi.fn(options.importEngine ?? (async () => e.engine));
    const result = bootPlayer({ window: w.win, importEngine, now: options.now });
    const channel = new MessageChannel();
    openPorts.push(channel.port1, channel.port2);
    const fromPlayer: any[] = [];
    channel.port1.onmessage = event => fromPlayer.push(event.data);
    const offerPort = (source: unknown = w.parent, data: unknown = { v: 1, type: "port" }, ports: unknown[] = [channel.port2]) =>
        w.win.dispatch("message", messageEvent(source, data, "null", ports));
    return { ...w, e, importEngine, result, channel, fromPlayer, offerPort };
}

const loadMessage = (over: Record<string, unknown> = {}) => ({
    v: 1, type: "load", source: { kind: "blob", blob: new Blob(["zip"]) }, engineUrl: ENGINE_URL, transcoderPath: BASIS_URL, diag: false, ...over,
});

async function runningPlayer(options: Parameters<typeof startPlayer>[0] & { diag?: boolean } = {}) {
    const p = startPlayer(options);
    p.offerPort();
    p.channel.port1.postMessage(loadMessage({ diag: options.diag ?? false }));
    await vi.waitFor(() => expect(p.fromPlayer.some(m => m.type === "running")).toBe(true));
    return p;
}


test("first frame rendered 10 ms after running is reported near that time, not a poll later", async () => {
    let now = 0;
    const p = await runningPlayer({ now: () => now });
    // runningPlayer resolved at 'running'; simulate load having taken 2000 ms, frame rendered at 2010.
    now = 2010;
    p.e.state.frameCount += 1; // real first frame
    // poll fires only 500 ms after 'running' (setInterval 500)
    now = 2500;
    p.timers.intervals[0].fn();
    p.fromPlayer.length = 0;
    p.channel.port1.postMessage({ v: 1, type: "measure", seconds: 1 });
    await vi.waitFor(() => expect(p.timers.timeouts).toHaveLength(1));
    p.timers.timeouts[0].fn();
    await vi.waitFor(() => expect(p.fromPlayer.some(m => m.type === "metrics")).toBe(true));
    const { metrics } = p.fromPlayer.find(m => m.type === "metrics");
    expect(metrics.timeToFirstFrameMs).toBeLessThan(2100);
});
