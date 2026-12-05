// One browser, one host page, one scenario at a time. The bridge is reached only through page.evaluate.
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BRIDGE_METHODS, VIEWPORT } from "./host.mjs";
import { loadPlaywright } from "./playwright.mjs";
import { startServer } from "./server.mjs";
import { AgentError, asAgentError, readSource } from "./source.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOFTWARE_GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const GPU = ["--ignore-gpu-blocklist"];
const TIMED_OUT = Symbol("timed out");
const LAUNCH_TIMEOUT_MS = 30_000;
/** Once a wait has timed out the page is probably stuck: later reads (logs, screenshot) give it this long. */
const STUCK_READ_MS = 1500;

/** Resolves with the promise's value, or TIMED_OUT after `ms`. The promise is left running; its rejection is swallowed. */
async function within(promise, ms) {
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(TIMED_OUT), Math.max(0, ms)); });
    promise.catch(() => {});
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

const fail = (code, message, stack) => ({ ok: false, code, message, ...(stack ? { stack } : {}) });
const errorText = e => (e && e.message) || String(e);

/**
 * @param {{ gpu?: boolean, timeoutMs?: number, enginePath?: string, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {Promise<import("./types").Session>}
 * @throws {AgentError} code "launch-failed" when the engine bundle, Playwright or the browser is missing
 */
export async function createSession({ gpu = false, timeoutMs = 60000, enginePath = join(ROOT, "engine", "WebEngineTS.standalone.js"), env = process.env } = {}) {
    if (!existsSync(enginePath)) {
        throw new AgentError("launch-failed", `engine bundle not found at ${enginePath}. Run \`npm run release:local\` in WebEngineTS.`);
    }
    let playwright;
    try {
        playwright = loadPlaywright(ROOT, env);
    } catch (e) {
        throw new AgentError("launch-failed", e.message);
    }

    const server = await startServer({ engineFile: enginePath });
    const timings = { launchMs: -1, loadMs: -1, firstFrameMs: -1 };
    let browser;
    let page;
    try {
        const started = Date.now();
        browser = await playwright.chromium.launch({
            ...(env.WETOOLS_BROWSER_PATH ? { executablePath: env.WETOOLS_BROWSER_PATH } : { channel: "msedge" }),
            headless: !gpu,
            args: gpu ? GPU : SOFTWARE_GL,
        });
        page = await browser.newPage({ viewport: VIEWPORT });
        await page.goto(server.origin, { timeout: LAUNCH_TIMEOUT_MS });
        await page.waitForFunction(() => window.__agentReady || window.__agentInitError, null, { timeout: LAUNCH_TIMEOUT_MS, polling: 50 });
        const initError = await page.evaluate(() => window.__agentInitError);
        if (initError) throw new Error(`host page failed to start: ${initError}`);
        timings.launchMs = Date.now() - started;
    } catch (e) {
        await browser?.close().catch(() => {});
        await server.close();
        const mapped = asAgentError(e);
        if (mapped.code === "timeout") throw mapped;
        throw new AgentError("launch-failed", `cannot start the browser: ${errorText(e)}\nInstall Microsoft Edge, or set WETOOLS_BROWSER_PATH=<path to a Chromium-based browser>.`);
    }

    let closed = false;
    let stuck = false;
    let lost = false;
    browser.on("disconnected", () => { lost = true; });
    const limit = () => (stuck ? Math.min(timeoutMs, STUCK_READ_MS) : timeoutMs);
    const wait = async (promise, ms) => {
        const result = await within(promise, ms);
        if (result === TIMED_OUT) stuck = true;
        return result;
    };

    return {
        timings,
        get lost() { return lost; },

        async load(src) {
            let source;
            try {
                source = await readSource(src, { timeoutMs, env });
            } catch (e) {
                return fail(e.code ?? "load-error", errorText(e));
            }
            server.setZip(source.zip);
            const started = Date.now();
            const left = () => timeoutMs - (Date.now() - started);
            try {
                const loaded = await wait(page.evaluate(() => window.__agent.load()), timeoutMs);
                if (loaded === TIMED_OUT) return fail("timeout", `the scenario did not finish loading within ${timeoutMs} ms`);
                if (!loaded.ok) return fail(/manifest\.json not found/.test(loaded.message) ? "no-manifest" : "load-error", loaded.message, loaded.stack);
                timings.loadMs = Date.now() - started;

                const frame = await wait(page.evaluate(() => window.__agent.firstFrame()), left());
                if (frame === TIMED_OUT) return fail("timeout", `the scenario rendered no frame within ${timeoutMs} ms`);
                timings.firstFrameMs = Math.round(frame);
                return { ok: true, value: { name: loaded.name, source: source.kind, scripts: loaded.scripts, loadMs: Math.round(loaded.loadMs) } };
            } catch (e) {
                return fail("load-error", `the page stopped answering: ${errorText(e)}`);
            }
        },

        async frames(n) {
            if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw new RangeError(`frames: n must be an integer 0..1000000, got ${n}`);
            const done = await wait(page.evaluate(count => window.__agent.frames(count), n), timeoutMs);
            if (done === TIMED_OUT) throw new AgentError("timeout", `${n} frames did not pass within ${timeoutMs} ms`);
        },

        async bridge(method, ...args) {
            if (!BRIDGE_METHODS.includes(method)) throw new TypeError(`bridge: unknown method "${String(method)}"`);
            try {
                const answer = await wait(page.evaluate(([m, a]) => globalThis.__webengine_bridge__[m](...a), [method, args]), limit());
                return answer === TIMED_OUT ? fail("error", `bridge.${method} did not answer within ${limit()} ms`) : answer;
            } catch (e) {
                return fail("error", `bridge.${method} failed: ${errorText(e)}`);
            }
        },

        async screenshot(type = "png") {
            try {
                return await page.screenshot({ type, timeout: limit() });
            } catch (e) {
                stuck = true;
                throw asAgentError(e);
            }
        },

        async close() {
            if (closed) return;
            closed = true;
            await within(page.context().close(), 3000);
            await within(browser.close(), 5000);
            await server.close();
        },
    };
}
