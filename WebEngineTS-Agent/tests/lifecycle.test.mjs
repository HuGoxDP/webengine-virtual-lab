// Session lifecycle: hangs, slow runs, dead clients, fresh pages, idle close.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildReport } from "../src/report.mjs";
import { createSession, exitOnSignals, sweepStaleProfiles } from "../src/session.mjs";
import { AgentError } from "../src/source.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { fakeToolbox, parse } from "./fakes.mjs";
import { NO_BROWSER, alive, browserPids, profileDirs, tempDir, until, watchBrowserPids, writeFixture } from "./helpers.mjs";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const MIN = 60_000;
// Wall-clock bounds are the stated limit plus allowances: a loaded machine launches slower.
const LAUNCH_ALLOWANCE_MS = 30_000;
const CLEANUP_ALLOWANCE_MS = 15_000;

/** A toolbox allowed to read the fixture's folder; returns it with the fixture's file name. */
function realToolbox(fixture, over = {}) {
    const path = writeFixture(fixture);
    return { path, toolbox: createToolbox({ roots: [dirname(path)], timeoutMs: MIN, ...over }) };
}

/**
 * Every browser pid in `pids` is dead and no deletable profile dir of `pid` is left. On this Windows setup Edge
 * profiles that lived past ~15 s become undeletable for everyone (EPERM, also Playwright's own); such a dir is
 * accepted, one the test itself can still delete is a leak.
 */
const noLeftovers = async (pid, pids) => {
    assert.ok(pids.size > 0 || pids.length > 0, "no browser pid was ever seen");
    assert.ok(await until(() => ![...pids].some(alive)), `browser still running: ${[...pids].filter(alive)}`);
    await until(() => profileDirs(pid).length === 0, 4000);
    const leaked = profileDirs(pid).filter(name => {
        try {
            rmSync(join(tmpdir(), name), { recursive: true, force: true });
            return true;
        } catch {
            return false;
        }
    });
    assert.deepEqual(leaked, [], "profile dirs left behind that could be deleted");
};

describe("DW-1.1 a hung scenario", { skip: NO_BROWSER, timeout: 180_000 }, () => {
    test("DW-1.1 an update that never returns: timeout/stalled within 15 s + launch, partial logs, no browser left", async () => {
        const { path, toolbox } = realToolbox("hangsInUpdate");
        const watch = watchBrowserPids(process.pid);
        const started = Date.now();
        const result = await toolbox.call("scenario_run", { src: path, frames: 30 });
        const ms = Date.now() - started;
        watch.stop();
        const report = parse(result);
        assert.equal(report.status, "timeout", JSON.stringify(report).slice(0, 400));
        assert.equal(report.reason, "stalled");
        assert.ok(["load", "first-frame", "frames"].includes(report.phase), report.phase);
        assert.equal(typeof report.framesRun, "number");
        assert.match(report.hint, /hung/);
        assert.ok(report.logs.some(e => e.message.includes("fixture ready")), "logs captured before the hang survive the kill");
        assert.ok(ms < LAUNCH_ALLOWANCE_MS + 15_000 + CLEANUP_ALLOWANCE_MS, `took ${ms} ms`);
        await noLeftovers(process.pid, watch.seen);
        // never half-alive: the next call says the session is lost
        assert.equal(parse(await toolbox.call("logs", {})).code, "session-lost");
        await toolbox.close();
    });

    test("a hung scenario_open is a timeout error carrying phase, framesRun and reason", async () => {
        const { path, toolbox } = realToolbox("hangsInUpdate", { env: { ...process.env, WETOOLS_STALL_MS: "3000" } });
        const watch = watchBrowserPids(process.pid);
        const error = parse(await toolbox.call("scenario_open", { src: path }));
        watch.stop();
        assert.equal(error.code, "timeout", JSON.stringify(error));
        assert.equal(error.reason, "stalled");
        assert.equal(typeof error.framesRun, "number");
        await noLeftovers(process.pid, watch.seen);
        await toolbox.close();
    });
});

describe("DW-1.2 a slow scenario", { skip: NO_BROWSER, timeout: 180_000 }, () => {
    test("DW-1.2 over the limit while frames advance: too-slow, framesRun > 0, the session still answers logs", async () => {
        const { path, toolbox } = realToolbox("slowUpdate", { timeoutMs: 3000 });
        const watch = watchBrowserPids(process.pid);
        const report = parse(await toolbox.call("scenario_run", { src: path, frames: 60 }));
        assert.equal(report.status, "timeout");
        assert.equal(report.reason, "too-slow");
        assert.ok(report.framesRun > 0, `framesRun ${report.framesRun}`);
        assert.match(report.hint, /gpu: true/);
        const logs = parse(await toolbox.call("logs", {}));
        assert.ok(logs.entries.some(e => e.message.includes("fixture ready")));
        await toolbox.close();
        watch.stop();
        await noLeftovers(process.pid, watch.seen);
    });

    test("a second open while the first scenario is still crawling loads into a fresh page", async () => {
        const session = await createSession({ timeoutMs: 6000 });
        try {
            assert.equal((await session.load(writeFixture("slowUpdate"))).ok, true);
            await assert.rejects(session.frames(50), e => e.code === "timeout" && e.details.reason === "too-slow");
            assert.equal((await session.load(writeFixture("ok"))).ok, true);
            await session.frames(3);
        } finally {
            await session.close();
        }
    });

    test("close() leaves no browser and no profile dir", async () => {
        const session = await createSession({ timeoutMs: 5000 });
        assert.ok(profileDirs(process.pid).length >= 1);
        const pids = browserPids(process.pid).filter(alive);
        assert.ok(pids.length > 0 && pids.every(alive));
        await session.close();
        await noLeftovers(process.pid, pids);
    });
});

describe("DW-1.3 a dead client", { skip: NO_BROWSER, timeout: 240_000 }, () => {
    /** Starts the real server on a never-loading scenario; resolves once its browser is up and the call is in flight. */
    async function startServerCall() {
        const path = writeFixture("neverLoads");
        const child = spawn(process.execPath, [join(ROOT, "bin", "webengine-mcp.mjs"), "--root", dirname(path), "--timeout", String(MIN)], { stdio: ["pipe", "pipe", "pipe"] });
        const exited = new Promise(resolveExit => child.once("exit", resolveExit));
        const send = message => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
        send({ id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
        send({ method: "notifications/initialized" });
        send({ id: 2, method: "tools/call", params: { name: "scenario_open", arguments: { src: path } } });
        assert.ok(await until(() => browserPids(child.pid).length === 1, 60_000), "the server never started its browser");
        return { child, exited, pids: browserPids(child.pid) };
    }

    test("DW-1.3 stdin closed mid-call: the server exits and leaves no browser and no profile", async () => {
        const { child, exited, pids } = await startServerCall();
        child.stdin.end();
        await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error("server did not exit")), 40_000).unref())]);
        await noLeftovers(child.pid, pids);
    });

    test("DW-1.3 SIGTERM on the server: no browser and no profile once the next launch (or the signal handler) has cleaned up", async () => {
        const { child, exited, pids } = await startServerCall();
        child.kill("SIGTERM");
        await exited;
        // Windows cannot catch SIGTERM: the orphan is found by its profile name on the next launch.
        if (process.platform === "win32") sweepStaleProfiles();
        await noLeftovers(child.pid, pids);
    });

    test("DW-1.3 the signal handler kills every live browser, then exits with the signal's code", async () => {
        const session = await createSession({ timeoutMs: 5000 });
        const pids = browserPids(process.pid);
        const proc = Object.assign(new EventEmitter(), { exit(code) { proc.exited = code; } });
        const off = exitOnSignals(proc);
        try {
            proc.emit("SIGTERM");
            assert.equal(proc.exited, 143);
            assert.equal(session.lost, true);
            await noLeftovers(process.pid, pids);
        } finally {
            off();
            await session.close();
        }
        assert.equal(proc.listenerCount("SIGTERM"), 0);
    });
});

describe("DW-1.4 a fresh page per open", { skip: NO_BROWSER, timeout: 120_000 }, () => {
    test("DW-1.4 Time.timeScale set by the first scenario is 1 in the second", async () => {
        const session = await createSession({ timeoutMs: 30_000 });
        const messages = async () => (await session.bridge("logs")).value.entries.map(e => e.message);
        try {
            assert.equal((await session.load(writeFixture("setsTimeScale"))).ok, true);
            assert.ok((await messages()).includes("timeScale=0.25"));
            assert.equal((await session.load(writeFixture("logsTimeScale"))).ok, true);
            const second = await messages();
            assert.ok(second.includes("timeScale=1"), second.join("|"));
            assert.ok(!second.includes("timeScale=0.25"), "the first scenario's logs are gone with its page");
        } finally {
            await session.close();
        }
    });
});

describe("DW-1.5 idle close", () => {
    test("DW-1.5 after WETOOLS_IDLE_MS the browser is closed; scenario_open relaunches, other tools say why", async () => {
        const { toolbox, sessions } = fakeToolbox({ env: { ...process.env, WETOOLS_IDLE_MS: "80" } });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        assert.ok(await until(() => sessions[0].closed === 1, 5000), "the idle timer never closed the session");
        const gone = parse(await toolbox.call("logs", {}));
        assert.equal(gone.code, "no-session");
        assert.match(gone.message, /without a call/);
        assert.equal(parse(await toolbox.call("scenario_open", { src: "ok.zip" })).status, "open");
        assert.equal(sessions.length, 2);
        await toolbox.close();
    });

    test("the idle timer never fires during a call", async () => {
        const { toolbox, sessions } = fakeToolbox({ idleMs: 100 }, { async frames() { await new Promise(r => setTimeout(r, 400)); } });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        await toolbox.call("wait_frames", { n: 1 });
        assert.equal(sessions[0].closed, 0, "closed while a call was running");
        assert.ok(await until(() => sessions[0].closed === 1, 5000));
        await toolbox.close();
    });

    test("idleMs 0 disables the idle close", async () => {
        const { toolbox, sessions } = fakeToolbox({ idleMs: 0 });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        await new Promise(r => setTimeout(r, 300));
        assert.equal(sessions[0].closed, 0);
        await toolbox.close();
    });

    test("DW-1.5 real browser: closed after idle (profile gone), the next open relaunches", { skip: NO_BROWSER, timeout: 120_000 }, async () => {
        const { path, toolbox } = realToolbox("ok", { timeoutMs: 30_000, idleMs: 2500 });
        assert.equal(parse(await toolbox.call("scenario_open", { src: path })).status, "open");
        assert.ok(profileDirs(process.pid).length >= 1);
        const pids = browserPids(process.pid);
        await noLeftovers(process.pid, pids);
        assert.equal(parse(await toolbox.call("scene_tree", {})).code, "no-session");
        assert.equal(parse(await toolbox.call("scenario_open", { src: path })).status, "open");
        assert.ok(profileDirs(process.pid).length >= 1);
        const second = browserPids(process.pid);
        await toolbox.close();
        await noLeftovers(process.pid, second);
    });
});

describe("timeout details and shutdown without a browser", () => {
    const details = { phase: "load", framesRun: 3, reason: "too-slow", hint: "h" };

    test("a load timeout error carries phase, framesRun, reason and hint", async () => {
        const { toolbox } = fakeToolbox({}, { loadResult: { ok: false, code: "timeout", message: "slow", ...details } });
        assert.deepEqual(parse(await toolbox.call("scenario_open", { src: "ok.zip" })), { code: "timeout", message: "slow", ...details });
    });

    test("a frames timeout reaches wait_frames and the scenario_run report", async () => {
        const { toolbox } = fakeToolbox({}, { framesError: new AgentError("timeout", "slow", { details: { ...details, phase: "frames" } }) });
        const report = parse(await toolbox.call("scenario_run", { src: "ok.zip" }));
        assert.deepEqual([report.status, report.phase, report.framesRun, report.reason, report.hint], ["timeout", "frames", 3, "too-slow", "h"]);
        const error = parse(await toolbox.call("wait_frames", { n: 5 }));
        assert.deepEqual([error.code, error.phase, error.reason], ["timeout", "frames", "too-slow"]);
    });

    test("only a timeout report has the timeout fields", () => {
        const ok = buildReport({});
        assert.equal(["phase", "framesRun", "reason", "hint"].some(k => k in ok), false);
        const slow = buildReport({ load: { ok: false, code: "timeout", message: "x", ...details } });
        assert.deepEqual([slow.status, slow.phase, slow.framesRun, slow.reason], ["timeout", "load", 3, "too-slow"]);
    });

    test("toolbox.close() does not wait for a call stuck in a hung page", async () => {
        const { toolbox, sessions } = fakeToolbox({}, { frames: () => new Promise(() => {}) });
        await toolbox.call("scenario_open", { src: "ok.zip" });
        toolbox.call("wait_frames", { n: 5 });
        await new Promise(r => setTimeout(r, 50));
        await toolbox.close();
        assert.equal(sessions[0].closed, 1);
    });

    test("sweepStaleProfiles removes the profile of a dead process and keeps the one of another live process", () => {
        const dir = tempDir();
        const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
        const stale = join(dir, `wetools-profile-${dead}-a`);
        const mine = join(dir, `wetools-profile-${process.ppid}-b`);
        for (const d of [stale, mine]) { mkdirSync(d); writeFileSync(join(d, "f"), "x"); }
        sweepStaleProfiles(dir);
        assert.deepEqual(readdirSync(dir), [`wetools-profile-${process.ppid}-b`]);
    });

    test("sweepStaleProfiles over many dead-pid dirs never probes the image name and stays fast", () => {
        const dir = tempDir();
        const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
        for (let i = 0; i < 60; i++) {
            const d = join(dir, `wetools-profile-${dead}-${i}`);
            mkdirSync(d);
            writeFileSync(join(d, "wetools-browser.pid"), dead);
        }
        let probes = 0;
        const started = Date.now();
        sweepStaleProfiles(dir, () => { probes++; return false; });
        assert.equal(probes, 0);
        assert.equal(readdirSync(dir).length, 0);
        assert.ok(Date.now() - started < 2000);
    });

    test("a live pid that is not a browser is probed and never killed", () => {
        const dir = tempDir();
        const d = join(dir, `wetools-profile-${process.pid + 100000}-x`);
        mkdirSync(d);
        writeFileSync(join(d, "wetools-browser.pid"), String(process.pid));
        let probed = 0;
        sweepStaleProfiles(dir, pid => { probed++; return false; });
        assert.equal(probed, 1);
        assert.equal(process.kill(process.pid, 0), true);
    });
});
