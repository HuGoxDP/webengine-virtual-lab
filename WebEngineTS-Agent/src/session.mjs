// One browser, one host page, one scenario at a time. The bridge is reached only through page.evaluate.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BRIDGE_METHODS, VIEWPORT } from "./host.mjs";
import { launchContext } from "./launch.mjs";
import { PAGE_DIFF } from "./pixeldiff.mjs";
import { loadPlaywright } from "./playwright.mjs";
import { timeoutHint } from "./report.mjs";
import { startServer } from "./server.mjs";
import { createStackMapper } from "./sourcemap.mjs";
import { AgentError, asAgentError, readSource } from "./source.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOFTWARE_GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const GPU = ["--ignore-gpu-blocklist"];
// No crash handler: it outlives the browser and keeps the profile dir locked.
const NO_CRASH_REPORTER = ["--disable-breakpad", "--disable-crash-reporter"];
const TIMED_OUT = Symbol("timed out");
const SLOW = Symbol("too slow");
const STALL = Symbol("stalled");
const LOST = Symbol("lost");
const LAUNCH_TIMEOUT_MS = 30_000;
/** Once a wait has timed out the page is probably stuck: later reads (logs, screenshot) give it this long. */
const STUCK_READ_MS = 1500;
const DEFAULT_STALL_MS = 15_000;
const POLL_MS = 250;
/** A wait for n frames may take `timeout x n/60`, but never more than this many timeouts. */
const MAX_SCALE = 10;
const LOG_BUFFER = 1000;
const CONSOLE_LEVELS = { warning: "warn", error: "error", debug: "debug" };
const PROFILE_PREFIX = "wetools-profile-";
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const PID_FILE = "wetools-browser.pid";
const BROWSER_IMAGE = /msedge|chrome|chromium/i;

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

const run = (file, args) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: 20_000 });

/** True when `pid` is a running browser (a stale pid file must never point the kill at a reused pid). */
function isBrowserPid(pid) {
    try {
        const image = process.platform === "win32" ? run("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]) : run("ps", ["-p", String(pid), "-o", "comm="]);
        return BROWSER_IMAGE.test(image);
    } catch {
        return false;
    }
}

/** True while a process with this pid exists. */
function pidAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === "EPERM";
    }
}

/** Kills a browser and its children, synchronously: it runs from exit handlers. */
export function killBrowser(pid, profileName, isBrowser = isBrowserPid) {
    try {
        // A dead pid is the common case for a stale dir: no process spawn for it.
        if (pid && pidAlive(pid) && isBrowser(pid)) {
            if (process.platform === "win32") run("taskkill", ["/PID", String(pid), "/T", "/F"]);
            else process.kill(pid, "SIGKILL");
            // A dying browser still writes into its profile: wait, or the delete leaves files behind.
            for (let waited = 0; pidAlive(pid) && waited < 3000; waited += 50) sleepSync(50);
        }
        // Chromium's command line is readable on Linux/macOS (not on Windows): catch the children there.
        if (process.platform !== "win32") run("pkill", ["-9", "-f", "--", profileName]);
    } catch {
        // already gone, or pkill found nothing
    }
}

const pidOf = dir => {
    try {
        return Number(readFileSync(join(dir, PID_FILE), "utf8")) || 0;
    } catch {
        return 0;
    }
};

/** Deletes the dir, retrying while a dying browser still holds or recreates files in it. */
function removeDir(dir, attempts = 15) {
    for (let attempt = 0; attempt < attempts && existsSync(dir); attempt++) {
        try {
            rmSync(dir, { recursive: true, force: true });
        } catch {
            if (attempt + 1 < attempts) sleepSync(200); // no pause after the last try
        }
    }
}

const undeletable = new Set();

/** Removes profile dirs (and their browsers) that no live session of this process owns and whose process is gone. */
export function sweepStaleProfiles(dir = tmpdir(), isBrowser = isBrowserPid) {
    let names;
    try {
        names = readdirSync(dir).filter(n => n.startsWith(PROFILE_PREFIX));
    } catch {
        return;
    }
    for (const name of names) {
        const path = join(dir, name);
        if (undeletable.has(path)) continue; // locked by a dead browser: retrying costs time on every launch
        const pid = Number(name.slice(PROFILE_PREFIX.length).split("-")[0]);
        if (pidAlive(pid) && (pid !== process.pid || [...live].some(s => s.profileName === name))) continue;
        killBrowser(pidOf(path), name, isBrowser);
        removeDir(path, 1);
        if (existsSync(path)) undeletable.add(path);
    }
}

const live = new Set();
let exitHooked = false;

/** Hard-kills every browser of this process (synchronous). */
export function killAllSessions() {
    for (const session of [...live]) session.killSync();
}

/** SIGINT/SIGTERM/SIGHUP kill the browsers, then exit. Returns a function that removes the handlers. */
export function exitOnSignals(proc = process) {
    const handlers = Object.entries({ SIGINT: 130, SIGTERM: 143, SIGHUP: 129 }).map(([signal, code]) => {
        const handler = () => { killAllSessions(); proc.exit(code); };
        proc.on(signal, handler);
        return [signal, handler];
    });
    return () => handlers.forEach(([signal, handler]) => proc.off(signal, handler));
}

const fail = (code, message, stack) => ({ ok: false, code, message, ...(stack ? { stack } : {}) });
const errorText = e => (e && e.message) || String(e);

/**
 * @param {{ gpu?: boolean, timeoutMs?: number, stallMs?: number, enginePath?: string, env?: NodeJS.ProcessEnv, write?: boolean }} [opts]
 *   `write`: open the bridge for scene writes (`set`, `call`, `addComponent`, `removeComponent`); off by default
 *   `stallMs`: a page that does not answer this long is hung and its browser is killed (default 15 s, `WETOOLS_STALL_MS`)
 * @returns {Promise<import("./types").Session>}
 * @throws {AgentError} code "launch-failed" when the engine bundle, Playwright or the browser is missing
 */
export async function createSession({ gpu = false, timeoutMs = 60000, stallMs, enginePath = join(ROOT, "engine", "WebEngineTS.standalone.js"), env = process.env, write = false } = {}) {
    stallMs ??= Number(env.WETOOLS_STALL_MS) || DEFAULT_STALL_MS;
    if (!existsSync(enginePath)) {
        throw new AgentError("launch-failed", `engine bundle not found at ${enginePath}. Run \`npm run release:local\` in WebEngineTS.`);
    }
    let playwright;
    try {
        playwright = loadPlaywright(ROOT, env);
    } catch (e) {
        throw new AgentError("launch-failed", e.message);
    }

    sweepStaleProfiles();
    const server = await startServer({ engineFile: enginePath, write });
    const timings = { launchMs: -1, loadMs: -1, firstFrameMs: -1 };
    const profileDir = mkdtempSync(join(tmpdir(), `${PROFILE_PREFIX}${process.pid}-`));
    const profileName = basename(profileDir);
    let context;
    let browser = "";
    let page;
    let browserPid = 0;
    let closed = false;
    let stuck = false;
    let lost = false;
    let killed = false;
    const self = {
        profileName,
        killSync() {
            lost = killed = closed = true;
            live.delete(self);
            killBrowser(browserPid, profileName);
            removeDir(profileDir);
            server.close();
        },
    };
    live.add(self);
    if (!exitHooked) {
        exitHooked = true;
        process.on("exit", killAllSessions);
    }

    /** Opens the host page and waits until its driver API is ready. */
    const openHost = async target => {
        await target.goto(server.origin, { timeout: LAUNCH_TIMEOUT_MS });
        await target.waitForFunction(() => window.__agentReady || window.__agentInitError, null, { timeout: LAUNCH_TIMEOUT_MS, polling: 50 });
        const initError = await target.evaluate(() => window.__agentInitError);
        if (initError) throw new Error(`host page failed to start: ${initError}`);
    };
    try {
        const started = Date.now();
        ({ context, browser } = await launchContext(playwright.chromium, profileDir, {
            headless: !gpu,
            args: [...(gpu ? GPU : SOFTWARE_GL), ...NO_CRASH_REPORTER],
            viewport: VIEWPORT,
        }, env));
        page = context.pages()[0] ?? await context.newPage();
        // The browser's pid: kill target now, and for the next launch's sweep if this process dies hard.
        try {
            const info = await (await context.browser().newBrowserCDPSession()).send("SystemInfo.getProcessInfo");
            browserPid = info.processInfo.find(p => p.type === "browser")?.id ?? 0;
            writeFileSync(join(profileDir, PID_FILE), String(browserPid));
        } catch {
            // a Playwright without browser-level CDP: the kill falls back to the profile name (Linux/macOS only)
        }
        await openHost(page);
        timings.launchMs = Date.now() - started;
    } catch (e) {
        await within(context?.close() ?? Promise.resolve(), 3000);
        live.delete(self);
        killBrowser(browserPid, profileName);
        removeDir(profileDir);
        await server.close();
        const mapped = asAgentError(e);
        if (mapped.code === "timeout") throw new AgentError("timeout", mapped.message, { details: { phase: "launch", framesRun: 0, reason: "too-slow", hint: timeoutHint("too-slow") } });
        throw new AgentError("launch-failed", `cannot start the browser: ${errorText(e)}\nInstall Microsoft Edge, or set WETOOLS_BROWSER_PATH=<path to a Chromium-based browser>.`);
    }

    let pageUsed = false;
    let frame = 0;
    let logNext = 0;
    let logBuf = [];
    let consoleBuf = [];
    let pageErrors = [];
    let mapper = createStackMapper(Buffer.alloc(0));
    /** Console lines reach Node even while the page's main thread is blocked: the fallback log of a hung page. */
    const trackConsole = target => {
        target.on("console", msg => {
            consoleBuf = consoleBuf.concat({ seq: 0, frame: 0, time: 0, level: CONSOLE_LEVELS[msg.type()] ?? "log", message: msg.text() }).slice(-LOG_BUFFER);
        });
        target.on("pageerror", e => {
            pageErrors = pageErrors.concat({ message: errorText(e), ...(e?.stack ? { stack: e.stack } : {}) }).slice(-LOG_BUFFER);
        });
    };
    trackConsole(page);
    const contextClosed = new Promise(resolve => context.once("close", () => { lost = true; resolve(LOST); }));
    const limit = () => (stuck ? Math.min(timeoutMs, STUCK_READ_MS) : timeoutMs);

    /** Polls the page while a call waits; the answers carry the frame count and new log entries. No answer for `stallMs` = STALL. */
    function watch(target) {
        let inflight = false;
        let at = Date.now();
        let timer;
        const stalled = new Promise(resolve => {
            timer = setInterval(() => {
                if (Date.now() - at > stallMs) resolve(STALL);
                if (inflight) return;
                inflight = true;
                target.evaluate(since => window.__agent.pulse(since), logNext).then(answer => {
                    at = Date.now();
                    frame = answer.frame;
                    if (answer.logs) {
                        logBuf = logBuf.concat(answer.logs.entries).slice(-LOG_BUFFER);
                        logNext = answer.logs.nextSeq;
                    }
                }).catch(() => {}).finally(() => { inflight = false; });
            }, POLL_MS);
        });
        return { stalled, stop: () => clearInterval(timer) };
    }

    /** Resolves with the promise's value, SLOW past `ms`, or STALL (the browser is then killed and the session is lost). */
    async function guard(promise, ms) {
        promise.catch(() => {});
        const watcher = watch(page);
        let timer;
        const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(SLOW), Math.max(0, ms)); });
        try {
            const out = await Promise.race([promise, deadline, watcher.stalled, contextClosed]);
            if (out === STALL) self.killSync();
            if (out === LOST) throw new Error("the browser has been closed");
            if (out === SLOW) stuck = true;
            return out;
        } finally {
            clearTimeout(timer);
            watcher.stop();
        }
    }

    const details = (phase, outcome) => {
        const reason = outcome === STALL ? "stalled" : "too-slow";
        return { phase, framesRun: frame, reason, hint: timeoutHint(reason) };
    };
    const timeoutText = (what, outcome, ms) => (outcome === STALL
        ? `${what}: the page stopped answering for ${stallMs} ms (an update that never returns?); the browser was killed and the session is lost`
        : `${what} did not finish within ${Math.round(ms)} ms (${frame} frames run)`);
    const timeoutFail = (phase, what, outcome, ms) => ({ ok: false, code: "timeout", message: timeoutText(what, outcome, ms), ...details(phase, outcome) });

    /** Every load after the first gets a new page: the old scenario's timers, Time and globals go with the old one. */
    async function freshPage() {
        const old = page;
        page = await context.newPage();
        trackConsole(page);
        frame = 0;
        await openHost(page);
        if (await within(old.close(), 3000) === TIMED_OUT) {
            self.killSync();
            throw new AgentError("session-lost", "the previous page would not close; the browser was killed. Call scenario_open to start a new session.");
        }
    }

    return {
        timings,
        browser,
        get lost() { return lost; },

        async load(src, { withTests = false, seed, paused = false } = {}) {
            let source;
            try {
                source = await readSource(src, { timeoutMs, env, withTests });
            } catch (e) {
                return { ...fail(e.code ?? "load-error", errorText(e)), ...(e.details?.diagnostics ? { diagnostics: e.details.diagnostics } : {}) };
            }
            try {
                if (pageUsed) await freshPage();
                pageUsed = true;
                stuck = false;
                logBuf = [];
                consoleBuf = [];
                pageErrors = [];
                logNext = 0;
            } catch (e) {
                return fail(e.code === "session-lost" ? "session-lost" : "load-error", `the page could not be replaced: ${errorText(e)}`);
            }
            server.setZip(source.zip);
            mapper = createStackMapper(source.zip);
            const started = Date.now();
            const left = () => timeoutMs - (Date.now() - started);
            try {
                const loaded = await guard(page.evaluate(opts => window.__agent.load(opts), { seed, paused }), timeoutMs);
                if (loaded === SLOW || loaded === STALL) return timeoutFail("load", "the scenario did not finish loading", loaded, timeoutMs);
                if (!loaded.ok) {
                    const { stack, source: at } = mapper.map(loaded.stack);
                    return { ...fail(/manifest\.json not found/.test(loaded.message) ? "no-manifest" : "load-error", loaded.message, stack), ...(at ? { source: at } : {}) };
                }
                timings.loadMs = Date.now() - started;

                const info = { name: loaded.name, source: source.kind, scripts: loaded.scripts, loadMs: Math.round(loaded.loadMs) };
                // A paused loop renders no frame until the first step.
                if (paused) return { ok: true, value: info, fixedDt: loaded.fixedDt };
                const frameMs = await guard(page.evaluate(() => window.__agent.firstFrame()), left());
                if (frameMs === SLOW || frameMs === STALL) return timeoutFail("first-frame", "the scenario rendered no frame", frameMs, timeoutMs);
                timings.firstFrameMs = Math.round(frameMs);
                return { ok: true, value: info, fixedDt: loaded.fixedDt };
            } catch (e) {
                return fail("load-error", `the page stopped answering: ${errorText(e)}`);
            }
        },

        /** The uncaught page errors seen since the last call (or the load), oldest first. */
        takePageErrors() {
            const taken = pageErrors;
            pageErrors = [];
            return taken;
        },

        async frames(n) {
            if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw new RangeError(`frames: n must be an integer 0..1000000, got ${n}`);
            const ms = timeoutMs * Math.min(MAX_SCALE, Math.max(1, n / 60));
            const done = await guard(page.evaluate(count => window.__agent.frames(count), n), ms);
            if (done === SLOW || done === STALL) {
                throw new AgentError("timeout", timeoutText(`${n} frames`, done, ms), { details: details("frames", done) });
            }
        },

        async bridge(method, ...args) {
            if (!BRIDGE_METHODS.includes(method)) throw new TypeError(`bridge: unknown method "${String(method)}"`);
            // After a hang kill the only thing left to read is what polling or the console delivered.
            if (killed) return method === "logs" ? { ok: true, value: { entries: (logBuf.length ? logBuf : consoleBuf).map(e => mapper.entry(e)), nextSeq: logNext, dropped: 0 } } : fail("error", `bridge.${method}: the browser was killed`);
            try {
                const answer = await guard(page.evaluate(([m, a]) => { const b = globalThis.__webengine_bridge__; return m === "features" ? { ok: true, value: [...(b.features ?? [])] } : b[m](...a); }, [method, args]), limit());
                if (answer === SLOW || answer === STALL) return fail("error", `bridge.${method} did not answer within ${limit()} ms`);
                if (method === "logs" && answer.ok && Array.isArray(answer.value?.entries)) answer.value.entries = answer.value.entries.map(e => mapper.entry(e));
                const failure = method === "runTest" && answer.ok ? answer.value?.failure : null;
                if (failure) Object.assign(failure, mapper.map(failure.stack));
                return answer;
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

        /** Decodes PNGs and compares them in the page; `expected` null only analyses `actual`. Answers {ok, value} like the bridge. */
        async diffImages(expected, actual, { threshold = 0.1 } = {}) {
            if (killed) return fail("error", "diffImages: the browser was killed");
            try {
                const args = { expected: expected === null ? null : expected.toString("base64"), actual: actual.toString("base64"), threshold };
                const answer = await guard(page.evaluate(`(${PAGE_DIFF})(${JSON.stringify(args)})`), limit());
                if (answer === SLOW || answer === STALL) return fail("error", `diffImages did not answer within ${limit()} ms`);
                return { ok: true, value: answer };
            } catch (e) {
                return fail("error", `diffImages failed: ${errorText(e)}`);
            }
        },

        async close() {
            if (closed) return;
            closed = true;
            live.delete(self);
            await within(context.close(), 3000);
            if (await within(contextClosed, 2000) === TIMED_OUT) killBrowser(browserPid, profileName);
            // The browser keeps writing into its profile until the process is gone.
            for (let waited = 0; browserPid && pidAlive(browserPid) && waited < 3000; waited += 50) await new Promise(r => setTimeout(r, 50));
            removeDir(profileDir);
            await server.close();
        },
    };
}
