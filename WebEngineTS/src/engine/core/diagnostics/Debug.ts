import { Time } from "../Time.ts";
import { HostLock } from "./HostLock.ts";

/** One captured log line or error. */
export type LogEntry = {
    seq: number;
    frame: number;
    time: number;
    level: "log" | "info" | "warn" | "error" | "exception";
    message: string;
    stack?: string;
    /** File name of the top stack frame, when it is a named script. Absent for anonymous `blob:` URLs. */
    script?: string;
};

type ConsoleFn = (...a: unknown[]) => void;

const _CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;
const _DEFAULT_CAPACITY = 1000;
const _MAX_CAPACITY = 100_000;
const _MAX_MESSAGE = 4000;
const _SCRIPT_RE = /\.(?:m?js|cjs|tsx?|jsx)$/i;

function _text(value: unknown): string {
    if (typeof value === "string") return value;
    try {
        if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
        if (typeof value === "object" && value !== null) {
            const seen = new WeakSet<object>();
            return JSON.stringify(value, (_k, v) => {
                if (typeof v === "bigint") return `${v}n`;
                if (typeof v === "object" && v !== null) {
                    if (seen.has(v)) return "[Circular]";
                    seen.add(v);
                }
                return v;
            }) ?? String(value);
        }
        return String(value);
    } catch {
        return "[unprintable]";
    }
}

function _format(args: unknown[]): string {
    const s = args.map(_text).join(" ");
    return s.length > _MAX_MESSAGE ? s.slice(0, _MAX_MESSAGE) + "..." : s;
}

/** Last path segment of a URL if it names a script file; never guesses for `blob:` UUIDs. */
function _scriptName(url: string | undefined): string | undefined {
    if (!url) return undefined;
    const name = url.split(/[?#]/)[0].split("/").pop();
    return name && _SCRIPT_RE.test(name) ? name : undefined;
}

/** URL of the first stack frame that has one (V8 and Firefox/Safari formats). */
function _topFrameUrl(stack: string | undefined): string | undefined {
    const m = stack?.match(/((?:https?|file|blob):[^\s)]*?)(?::\d+){1,2}\)?\s*$/m);
    return m?.[1];
}

/** Stops capture and clears the ring and counters. Engine/tests only; not exported from the package index. @internal */
export let _resetCapture: () => void = () => undefined;

class _Capture {
    private _entries: LogEntry[] = [];
    private _capacity = _DEFAULT_CAPACITY;
    private _seq = 0;
    private _on = false;
    private _busy = false;
    private _originals = new Map<string, ConsoleFn>();
    private _wrappers = new Map<string, ConsoleFn>();

    /** Host-only: opens the host lock. False when scenario code is already running (lock frozen). */
    public allowHost(): boolean {
        return HostLock.open();
    }

    /** Starts capturing. Refused with a warning unless the host opened the lock first. */
    public start(capacity?: number): void {
        if (!HostLock.isOpen) {
            console.warn("[Debug] capture.start refused: host lock is closed (call Debug.capture.allowHost() before the scenario loads).");
            return;
        }
        if (this._on) return;
        this._capacity = capacity !== undefined && Number.isFinite(capacity) && capacity >= 1
            ? Math.min(Math.floor(capacity), _MAX_CAPACITY)
            : _DEFAULT_CAPACITY;
        this._entries = [];
        this._on = true;
        this._install();
    }

    public stop(): void {
        if (!this._on) return;
        this._on = false;
        this._uninstall();
    }

    /** Entries newer than `sinceSeq`. `dropped` counts entries after `sinceSeq` the ring already evicted. */
    public read(sinceSeq = 0): { entries: LogEntry[]; nextSeq: number; dropped: number } {
        if (!HostLock.isOpen) return { entries: [], nextSeq: 0, dropped: 0 };
        const since = Number.isFinite(sinceSeq) && sinceSeq > 0 ? sinceSeq : 0;
        const entries = this._entries.filter((e) => e.seq > since);
        const firstKept = this._entries.length ? this._entries[0].seq : this._seq + 1;
        return { entries, nextSeq: this._seq, dropped: Math.max(0, firstKept - 1 - since) };
    }

    constructor() {
        // Reset lives in module scope, not on the object a scenario can reach.
        _resetCapture = () => {
            this.stop();
            this._entries = [];
            this._seq = 0;
        };
    }

    private _push(level: LogEntry["level"], message: string, stack?: string, scriptUrl?: string): void {
        if (!this._on || this._busy) return;
        this._busy = true;
        try {
            const entry: LogEntry = { seq: ++this._seq, frame: Time.frameCount, time: Time.time, level, message };
            if (stack) entry.stack = stack;
            const script = _scriptName(scriptUrl) ?? _scriptName(_topFrameUrl(stack));
            if (script) entry.script = script;
            this._entries.push(entry);
            if (this._entries.length > this._capacity) this._entries.splice(0, this._entries.length - this._capacity);
        } finally {
            this._busy = false;
        }
    }

    private _onError = (ev: Event): void => {
        const e = ev as ErrorEvent;
        const err = e.error;
        const message = err instanceof Error ? `${err.name}: ${err.message}` : String(e.message ?? _text(err));
        this._push("exception", message, err instanceof Error ? err.stack : undefined, e.filename);
    };

    private _onRejection = (ev: Event): void => {
        const reason = (ev as PromiseRejectionEvent).reason;
        this._push(
            "exception",
            "Unhandled rejection: " + (reason instanceof Error ? `${reason.name}: ${reason.message}` : _text(reason)),
            reason instanceof Error ? reason.stack : undefined
        );
    };

    private _install(): void {
        const c = console as unknown as Record<string, ConsoleFn>;
        for (const m of _CONSOLE_METHODS) {
            const original = c[m];
            if (typeof original !== "function") continue;
            const level = m === "debug" ? "log" : m;
            const wrapper: ConsoleFn = (...args) => {
                try {
                    if (this._on && !this._busy) {
                        this._busy = true;
                        let message: string;
                        try { message = _format(args); } finally { this._busy = false; }
                        this._push(level, message, new Error().stack?.split("\n").slice(2).join("\n"));
                    }
                } catch { /* capture must never break logging */ }
                original.apply(console, args);
            };
            this._originals.set(m, original);
            this._wrappers.set(m, wrapper);
            c[m] = wrapper;
        }
        if (typeof globalThis.addEventListener === "function") {
            globalThis.addEventListener("error", this._onError);
            globalThis.addEventListener("unhandledrejection", this._onRejection);
        }
    }

    private _uninstall(): void {
        const c = console as unknown as Record<string, ConsoleFn>;
        for (const [m, original] of this._originals) {
            // If something wrapped over us, leave it: our wrapper is inert once `_on` is false.
            if (c[m] === this._wrappers.get(m)) c[m] = original;
        }
        this._originals.clear();
        this._wrappers.clear();
        if (typeof globalThis.removeEventListener === "function") {
            globalThis.removeEventListener("error", this._onError);
            globalThis.removeEventListener("unhandledrejection", this._onRejection);
        }
    }
}

/**
 * Unity-style logging facade. The log functions are always free (plain `console`);
 * a host can additionally capture everything a scenario prints or throws via {@link Debug.capture}.
 */
export class Debug {
    /** Host-controlled log capture; off by default and refused while the host lock is closed. */
    public static readonly capture = new _Capture();

    /** Logs to the console, like Unity's `Debug.Log`. */
    public static log(...args: unknown[]): void { console.log(...args); }
    /** Logs a warning to the console. */
    public static warn(...args: unknown[]): void { console.warn(...args); }
    /** Logs an error to the console. */
    public static error(...args: unknown[]): void { console.error(...args); }

    /** Logs an error when `condition` is falsy. */
    public static assert(condition: unknown, ...args: unknown[]): void {
        if (!condition) console.error("Assertion failed:", ...args);
    }
}
