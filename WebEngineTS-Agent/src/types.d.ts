import type { IEngineBuildInfo, LogEntry, MemoryReport, TreeNode, WebEngineBridgeV1 } from "../engine/WebEngineTS";

export type LoadErrorCode = "not-found" | "no-manifest" | "load-error" | "build-failed" | "timeout" | "launch-failed" | "session-lost";
/** Where a timeout happened and why: `stalled` = the page hung (browser killed), `too-slow` = frames advanced but not fast enough. */
export type TimeoutInfo = { phase: "launch" | "load" | "first-frame" | "frames"; framesRun: number; reason: "stalled" | "too-slow"; hint: string };
export type LoadInfo = { name: string; source: "folder" | "zip" | "url"; scripts: number; loadMs: number };

/** Where a scenario script threw, from the ZIP's source maps: `file` is `scripts/<File>.ts`. Set on error entries whose stack reaches a mapped script. */
export type SourceLocation = { file: string; line: number; col: number };

/** One TypeScript compiler error; `file` is relative to the scenario folder. */
export type Diagnostic = { file: string; line: number; col: number; code: string; message: string };

/** Bridge-style result; `stack` is set on load errors thrown by scenario code. */
export type R<T, C extends string = string> =
    | { ok: true; value: T; truncated?: boolean }
    | ({ ok: false; code: C; message: string; stack?: string; diagnostics?: Diagnostic[] } & Partial<TimeoutInfo>);

export type BridgeMethod = Exclude<keyof WebEngineBridgeV1, "version">;

export type Session = {
    /** `seed` is applied before the scenario loads; `paused` leaves the loop held at frame 0 (no wall-clock frame runs). `fixedDt` is `Time.fixedDeltaTime`. */
    load(src: string, options?: { withTests?: boolean; seed?: number; paused?: boolean }): Promise<R<LoadInfo, LoadErrorCode> & { fixedDt?: number }>;
    /** Resolves after `n` more engine frames; rejects with `code: "timeout"` past the session timeout. */
    frames(n: number): Promise<void>;
    /** Uncaught page errors since the last call, oldest first. */
    takePageErrors?(): { message: string; stack?: string }[];
    bridge<K extends BridgeMethod>(m: K, ...a: Parameters<WebEngineBridgeV1[K]>): Promise<Awaited<ReturnType<WebEngineBridgeV1[K]>>>;
    screenshot(type?: "png" | "jpeg"): Promise<Buffer>;
    /** Compares two PNGs in the page (YIQ delta, anti-aliasing tolerance); `expected` null only reports whether `actual` is all black. */
    diffImages(expected: Buffer | null, actual: Buffer, options?: { threshold?: number }): Promise<R<{ width: number; height: number; black: boolean; diffPixels?: number; diffPng?: string; sizeMismatch?: { expected: { width: number; height: number }; actual: { width: number; height: number } } }, "error">>;
    /** True once the browser has gone away (crash or kill); every later call fails. */
    readonly lost: boolean;
    /** The browser that started: "msedge", "chromium", another channel name, or "custom" (WETOOLS_BROWSER_PATH). */
    readonly browser: string;
    close(): Promise<void>;
    /** Wall-clock milliseconds; `loadMs`/`firstFrameMs` are -1 until a load got that far. */
    readonly timings: { launchMs: number; loadMs: number; firstFrameMs: number };
};

export type Report = {
    tool: "scenario-run";
    version: 1;
    status: "ok" | "error" | "timeout";
    /** Present with status "timeout" (see TimeoutInfo). */
    phase?: TimeoutInfo["phase"]; framesRun?: number; reason?: TimeoutInfo["reason"]; hint?: string;
    build: IEngineBuildInfo;
    timings: { launchMs: number; loadMs: number; firstFrameMs: number };
    logs: (LogEntry & { source?: SourceLocation })[];
    logsTruncated?: number;
    treeTruncated?: number;
    errors: (LogEntry & { source?: SourceLocation })[];
    /** Present when the folder failed to build. */
    diagnostics?: Diagnostic[];
    tree: TreeNode[];
    memory: MemoryReport;
    shots: string[];
};

export function createSession(opts?: { gpu?: boolean; timeoutMs?: number; write?: boolean }): Promise<Session>;
