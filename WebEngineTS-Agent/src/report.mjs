// Pure mapping from what a run observed to the Report and its exit code.

const ERROR_LEVELS = new Set(["error", "exception"]);

/** A LogEntry for a failure the engine did not log itself (host-side, seq 0). */
export const errorEntry = (message, stack) => ({ seq: 0, frame: 0, time: 0, level: "error", message, ...(stack ? { stack } : {}) });

/**
 * @param {object} run
 * @param {object} [run.load]  the result of `session.load`
 * @param {boolean} [run.timedOut]  a later wait (frames) timed out
 * Anything the bridge could not read is passed as undefined and comes out empty.
 */
export function buildReport({ load, timedOut = false, build, timings, logs = [], tree, memory, shots = [] }) {
    let errors = logs.filter(entry => ERROR_LEVELS.has(entry.level));
    if (load && !load.ok && load.code !== "timeout") {
        // The engine usually logs the same throw too, but that entry's stack is the logger's, not the throw's.
        // The load result carries the real one: it replaces the logged duplicates (which stay in `logs`).
        errors = [errorEntry(load.message, load.stack), ...errors.filter(e => !e.message.includes(load.message))];
    }
    const hasTimedOut = timedOut || load?.code === "timeout";
    return {
        tool: "scenario-run",
        version: 1,
        status: hasTimedOut ? "timeout" : errors.length > 0 ? "error" : "ok",
        build: build ?? {},
        timings: timings ?? { launchMs: -1, loadMs: -1, firstFrameMs: -1 },
        logs,
        errors,
        tree: tree ?? [],
        memory: memory ?? {},
        shots,
    };
}

/** What a tool, launch or path failure prints instead of a full report (exit 2). */
export const failureBody = message => ({ tool: "scenario-run", version: 1, status: "error", errors: [errorEntry(message)] });

/** 0 clean, 1 scenario errors or timeout. (2 is for tool failures, which never reach a Report.) */
export const exitCodeFor = report => (report.status === "ok" ? 0 : 1);
