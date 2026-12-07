import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { Debug, _resetCapture } from "../src/engine/core/diagnostics/Debug";
import { HostLock } from "../src/engine/core/diagnostics/HostLock";
import { GraphicsAPI } from "../src/engine/core/rendering/RenderBackend";
import type { RenderBackend, RenderBackendOptions, RenderBackendStats } from "../src/engine/core/rendering/RenderBackend";

const g = globalThis as Record<string, unknown>;
const origConsole = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
let target: EventTarget;
let saved: { add: unknown; remove: unknown };

/** Mimics the browser: a global error / unhandledrejection event reaching the page. */
function fire(type: "error" | "unhandledrejection", props: Record<string, unknown>): void {
    const ev = new Event(type);
    Object.assign(ev, props);
    target.dispatchEvent(ev);
}

beforeEach(() => {
    HostLock._resetForTests();
    _resetCapture();
    target = new EventTarget();
    saved = { add: g.addEventListener, remove: g.removeEventListener };
    g.addEventListener = target.addEventListener.bind(target);
    g.removeEventListener = target.removeEventListener.bind(target);
    // keep test output quiet; these are the "originals" the wrappers delegate to
    for (const k of ["log", "info", "warn", "error", "debug"] as const) console[k] = () => {};
});

afterEach(() => {
    _resetCapture();
    HostLock._resetForTests();
    g.addEventListener = saved.add;
    g.removeEventListener = saved.remove;
    Object.assign(console, origConsole);
});

function startCapture(capacity?: number): void {
    expect(Debug.capture.allowHost()).toBe(true);
    Debug.capture.start(capacity);
}

describe("Debug capture", () => {
    test("DW_1_2 console.warn, Debug.error, a thrown error and a rejection are captured with level and stack", () => {
        startCapture();
        console.warn("careful");
        Debug.error("boom", { a: 1 });
        const thrown = new Error("in raf");
        fire("error", { error: thrown, message: "in raf", filename: "http://h/app.js" });
        const rejected = new Error("nope");
        fire("unhandledrejection", { reason: rejected });

        const { entries } = Debug.capture.read();
        expect(entries.map((e) => e.level)).toEqual(["warn", "error", "exception", "exception"]);
        expect(entries[0].message).toBe("careful");
        expect(entries[1].message).toBe('boom {"a":1}');
        expect(entries[2].message).toContain("in raf");
        expect(entries[3].message).toContain("nope");
        for (const e of entries) expect(typeof e.stack).toBe("string");
        expect(entries.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    });

    test("DW_1_2 an error from a named script carries its name", () => {
        startCapture();
        fire("error", { error: new Error("x"), message: "x", filename: "http://h/scripts/main.js?v=1" });
        expect(Debug.capture.read().entries[0].script).toBe("main.js");
    });

    test("DW_1_2 an error from an anonymous blob: script has no script field, never a wrong name", () => {
        startCapture();
        const url = "blob:http://h/3f2a1b4c-0000-4000-8000-123456789abc";
        const err = new Error("x");
        err.stack = `Error: x\n    at run (${url}:3:9)`;
        fire("error", { error: err, message: "x", filename: url });
        const [e] = Debug.capture.read().entries;
        expect(e.script).toBeUndefined();
        expect("script" in e).toBe(false);
    });

    test("script name is taken from the top stack frame when the event has no filename", () => {
        startCapture();
        const err = new Error("x");
        err.stack = "Error: x\n    at f (http://h/dist/behaviour.js:10:5)";
        fire("unhandledrejection", { reason: err });
        expect(Debug.capture.read().entries[0].script).toBe("behaviour.js");
    });

    test("DW_1_3 with capture off the console functions are the originals", () => {
        const before = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
        HostLock.open();
        expect(console.log).toBe(before.log);
        Debug.capture.start();
        expect(console.log).not.toBe(before.log);
        Debug.capture.stop();
        for (const k of Object.keys(before) as (keyof typeof before)[]) expect(console[k]).toBe(before[k]);
    });

    test("DW_1_3 Debug.log is free: no capture, console untouched", () => {
        const seen: unknown[][] = [];
        console.log = (...a: unknown[]) => { seen.push(a); };
        Debug.log("hi", 1);
        Debug.warn("w");
        expect(seen).toEqual([["hi", 1]]);
        expect(console.log).not.toBe(origConsole.log);
    });

    test("start twice does not double-wrap or double-record; stop restores exactly", () => {
        const orig = console.warn;
        startCapture();
        const wrapped = console.warn;
        Debug.capture.start();
        expect(console.warn).toBe(wrapped);
        console.warn("once");
        expect(Debug.capture.read().entries).toHaveLength(1);
        Debug.capture.stop();
        expect(console.warn).toBe(orig);
    });

    test("the original console still prints while capturing", () => {
        const seen: unknown[][] = [];
        console.warn = (...a: unknown[]) => { seen.push(a); };
        startCapture();
        console.warn("visible", 2);
        expect(seen).toEqual([["visible", 2]]);
    });

    test("stop removes the event listeners and keeps entries readable", () => {
        startCapture();
        console.log("kept");
        Debug.capture.stop();
        fire("error", { error: new Error("late"), message: "late" });
        const { entries } = Debug.capture.read();
        expect(entries.map((e) => e.message)).toEqual(["kept"]);
    });

    test("stop leaves a console function that something else wrapped on top", () => {
        startCapture();
        const outer = (..._a: unknown[]) => {};
        console.warn = outer;
        Debug.capture.stop();
        expect(console.warn).toBe(outer);
    });

    test("DW_1_4 overflow keeps the newest entries and reports dropped; read(nextSeq) returns only new", () => {
        startCapture(3);
        for (let i = 1; i <= 5; i++) console.log(`m${i}`);
        const first = Debug.capture.read();
        expect(first.entries.map((e) => e.message)).toEqual(["m3", "m4", "m5"]);
        expect(first.dropped).toBe(2);
        expect(first.nextSeq).toBe(5);

        console.log("m6");
        const next = Debug.capture.read(first.nextSeq);
        expect(next.entries.map((e) => e.message)).toEqual(["m6"]);
        expect(next.dropped).toBe(0);
        expect(Debug.capture.read(next.nextSeq).entries).toEqual([]);
    });

    test("invalid capacity falls back to the default", () => {
        startCapture(Number.NaN);
        for (let i = 0; i < 1005; i++) console.log("x");
        const r = Debug.capture.read();
        expect(r.entries).toHaveLength(1000);
        expect(r.dropped).toBe(5);
    });

    test("fractional capacity is floored and the maximum is capped", () => {
        startCapture(2.9);
        for (let i = 0; i < 4; i++) console.log("x");
        expect(Debug.capture.read().entries).toHaveLength(2);
    });

    test("edge: circular, throwing-toString and bigint arguments are formatted without throwing", () => {
        startCapture();
        const circ: Record<string, unknown> = { a: 1 };
        circ.self = circ;
        const bad = { toString() { throw new Error("no"); }, toJSON() { throw new Error("no"); } };
        console.log(circ);
        console.log(bad);
        console.log(10n, null, undefined, Symbol("s"));
        const msgs = Debug.capture.read().entries.map((e) => e.message);
        expect(msgs[0]).toBe('{"a":1,"self":"[Circular]"}');
        expect(msgs[1]).toBe("[unprintable]");
        expect(msgs[2]).toContain("10");
    });

    test("edge: a very long message is truncated", () => {
        startCapture();
        console.log("x".repeat(10_000));
        expect(Debug.capture.read().entries[0].message.length).toBeLessThan(4100);
    });

    test("edge: Error arguments log their stack; a rejection with a non-Error reason is recorded", () => {
        startCapture();
        console.error(new Error("e1"));
        fire("unhandledrejection", { reason: "plain" });
        const [a, b] = Debug.capture.read().entries;
        expect(a.message).toContain("e1");
        expect(b.message).toBe("Unhandled rejection: plain");
        expect(b.stack).toBeUndefined();
    });

    test("edge: logging from inside capture does not recurse", () => {
        startCapture();
        const evil = { toJSON() { console.log("nested"); return 1; } };
        console.log(evil);
        const entries = Debug.capture.read().entries;
        expect(entries).toHaveLength(1);
    });

    test("Debug.assert logs an error only when the condition is falsy", () => {
        startCapture();
        Debug.assert(true, "fine");
        Debug.assert(false, "bad", 7);
        const { entries } = Debug.capture.read();
        expect(entries).toHaveLength(1);
        expect(entries[0].level).toBe("error");
        expect(entries[0].message).toBe("Assertion failed: bad 7");
    });

    test("debug level is recorded as log", () => {
        startCapture();
        console.debug("d");
        expect(Debug.capture.read().entries[0].level).toBe("log");
    });
});

describe("Host lock", () => {
    test("DW_1_6 closed lock refuses start with a warning and read is empty", () => {
        const warnings: unknown[][] = [];
        console.warn = (...a: unknown[]) => { warnings.push(a); };
        const before = console.log;
        Debug.capture.start();
        expect(warnings).toHaveLength(1);
        expect(console.log).toBe(before);
        console.log("not captured");
        expect(Debug.capture.read()).toEqual({ entries: [], nextSeq: 0, dropped: 0 });
    });

    test("DW_1_6 after freeze, open() returns false and start stays refused", () => {
        HostLock.freeze();
        expect(HostLock.open()).toBe(false);
        expect(HostLock.isOpen).toBe(false);
        expect(Debug.capture.allowHost()).toBe(false);
        Debug.capture.start();
        expect(Debug.capture.read().entries).toEqual([]);
    });

    test("open before freeze stays open after freeze", () => {
        expect(HostLock.open()).toBe(true);
        HostLock.freeze();
        expect(HostLock.isOpen).toBe(true);
    });

    test("closed by default", () => {
        expect(HostLock.isOpen).toBe(false);
    });
});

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

describe("Application.dispose", () => {
    test("DW_1_5 stops capture, restores console and clears the ring", async () => {
        const saveWin = { window: g.window, document: g.document, raf: g.requestAnimationFrame };
        const noop = () => {};
        g.window = { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 };
        g.document = { addEventListener: noop, removeEventListener: noop, pointerLockElement: null };
        g.requestAnimationFrame = () => 0;
        const canvas = {
            addEventListener: noop, removeEventListener: noop,
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
        } as unknown as HTMLCanvasElement;
        const { Application } = await import("../src/engine/core/Application");
        try {
            Application.backendFactory = (o) => new FakeBackend(o);
            const app = new Application(canvas);
            const orig = console.warn;
            startCapture();
            console.log("before dispose");
            expect(console.warn).not.toBe(orig);

            app.dispose();

            expect(console.warn).toBe(orig);
            expect(Debug.capture.read()).toEqual({ entries: [], nextSeq: 0, dropped: 0 });
            console.log("after dispose");
            expect(Debug.capture.read().entries).toEqual([]);
        } finally {
            Application.backendFactory = null;
            g.window = saveWin.window;
            g.document = saveWin.document;
            g.requestAnimationFrame = saveWin.raf;
        }
    });
});

describe("Public exports", () => {
    test("DW_1_1 Debug is exported from the engine index", async () => {
        const index = await import("../src/engine/index");
        expect(index.Debug).toBe(Debug);
    });
});
