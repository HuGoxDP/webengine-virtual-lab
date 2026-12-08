// The host page: opens log capture and the bridge BEFORE any scenario loads, then exposes a small driver API.
export const BRIDGE_METHODS = ["tree", "get", "logs", "capture", "memory", "types", "build", "query", "scenario", "features", "pause", "resume", "step", "timeScale", "seed", "input", "click", "visible", "tests", "runTest", "profile", "set", "call", "addComponent", "removeComponent"];
export const VIEWPORT = { width: 960, height: 540 };

/** @param {{ write?: boolean }} [options]  `write` opens the bridge for scene writes (the mutate group); the lock is fixed once the scenario runs */
export function hostHtml({ write = false } = {}) {
    return `<!doctype html>
<meta charset="utf-8"><title>webengine-agent host</title>
<style>html,body{margin:0;background:#000}canvas{display:block}</style>
<script type="importmap">{"imports":{"WebEngineTS":"/engine.js"}}</script>
<canvas id="c" width="${VIEWPORT.width}" height="${VIEWPORT.height}"></canvas>
<script type="module">
import { Application, RuntimeBridge, Debug, Time, Random } from "/engine.js";

const raf = () => new Promise(r => requestAnimationFrame(r));
const message = e => String((e && e.message) || e);
try {
    RuntimeBridge.enable(${write ? "{ write: true }" : ""});
    Debug.capture.start();
    const app = new Application(document.getElementById("c"));
    let scenario = null;
    let t0 = 0;
    window.__agent = {
        // seed is applied before the scenario loads; paused holds the loop before its first frame (the loop is then never started).
        async load({ seed, paused } = {}) {
            t0 = performance.now();
            try {
                const buffer = await (await fetch("/scenario.zip")).arrayBuffer();
                if (seed !== undefined) Random.seed(seed);
                if (paused) { app.isPlaying = true; app._hostPause(); }
                scenario = await app.loadScenarioFromBuffer(buffer);
                const m = scenario.manifest || {};
                return { ok: true, name: m.name || "", scripts: ((m.metadata || {}).scripts || []).length, loadMs: performance.now() - t0, fixedDt: Time.fixedDeltaTime };
            } catch (e) {
                return { ok: false, message: message(e), stack: (e && e.stack) || "" };
            }
        },
        async firstFrame() {
            while (!scenario || scenario.timeToFirstFrame < 0) await raf();
            return performance.now() - t0;
        },
        // Answers only while the main thread is free; the driver reads it to tell a hang from a slow run.
        async pulse(since) {
            let logs = null;
            try {
                const a = await globalThis.__webengine_bridge__.logs(since);
                if (a && a.ok) logs = a.value;
            } catch {}
            return { frame: Time.frameCount, logs };
        },
        async frames(n) {
            const end = Time.frameCount + n;
            while (Time.frameCount < end) await raf();
        },
    };
    window.__agentReady = true;
} catch (e) {
    window.__agentInitError = message(e);
}
</script>`;
}
