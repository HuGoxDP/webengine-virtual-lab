import type { IEngineBuildInfo, LogEntry, MemoryReport, TreeNode, WebEngineBridgeV1 } from "../engine/WebEngineTS";

export type LoadErrorCode = "not-found" | "no-manifest" | "load-error" | "timeout" | "launch-failed";
export type LoadInfo = { name: string; source: "folder" | "zip" | "url"; scripts: number; loadMs: number };

/** Bridge-style result; `stack` is set on load errors thrown by scenario code. */
export type R<T, C extends string = string> =
    | { ok: true; value: T; truncated?: boolean }
    | { ok: false; code: C; message: string; stack?: string };

export type BridgeMethod = Exclude<keyof WebEngineBridgeV1, "version">;

export type Session = {
    load(src: string): Promise<R<LoadInfo, LoadErrorCode>>;
    /** Resolves after `n` more engine frames; rejects with `code: "timeout"` past the session timeout. */
    frames(n: number): Promise<void>;
    bridge<K extends BridgeMethod>(m: K, ...a: Parameters<WebEngineBridgeV1[K]>): Promise<Awaited<ReturnType<WebEngineBridgeV1[K]>>>;
    screenshot(type?: "png" | "jpeg"): Promise<Buffer>;
    /** True once the browser has gone away (crash or kill); every later call fails. */
    readonly lost: boolean;
    close(): Promise<void>;
    /** Wall-clock milliseconds; `loadMs`/`firstFrameMs` are -1 until a load got that far. */
    readonly timings: { launchMs: number; loadMs: number; firstFrameMs: number };
};

export type Report = {
    tool: "scenario-run";
    version: 1;
    status: "ok" | "error" | "timeout";
    build: IEngineBuildInfo;
    timings: { launchMs: number; loadMs: number; firstFrameMs: number };
    logs: LogEntry[];
    logsTruncated?: number;
    treeTruncated?: number;
    errors: LogEntry[];
    tree: TreeNode[];
    memory: MemoryReport;
    shots: string[];
};

export function createSession(opts?: { gpu?: boolean; timeoutMs?: number }): Promise<Session>;
