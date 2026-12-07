// Pure mapping from what a run observed to the Report and its exit code.

const ERROR_LEVELS = new Set(["error", "exception"]);

/** A LogEntry for a failure the engine did not log itself (host-side, seq 0). */
export const errorEntry = (message, stack, source) => ({ seq: 0, frame: 0, time: 0, level: "error", message, ...(stack ? { stack } : {}), ...(source ? { source } : {}) });

/** What the AI is told next to a timeout. */
export const timeoutHint = reason => (reason === "stalled"
    ? "the scenario's main thread hung (an update or awake that never returns?); the browser was killed, open the scenario again after fixing it"
    : "a heavy scene needs `gpu: true` or a larger `timeout`");

const TIMEOUT_FIELDS = ["phase", "framesRun", "reason", "hint"];
const timeoutFields = source => Object.fromEntries(TIMEOUT_FIELDS.filter(k => source?.[k] !== undefined).map(k => [k, source[k]]));

const STACK_LEVELS = new Set(["error", "exception"]);
export const COMPACT = { maxLogs: 200, treeDepth: 2, maxChildren: 8, maxRoots: 50 };

/** Compact logs: stack only on errors (everywhere with `keepStacks`), consecutive duplicates folded into `count`, last `max` kept. */
export function compactLogs(entries, max = COMPACT.maxLogs, { keepStacks = false } = {}) {
    const out = [];
    for (const { stack, ...e } of entries) {
        const prev = out[out.length - 1];
        if (prev && prev.level === e.level && prev.message === e.message) prev.count = (prev.count ?? 1) + 1;
        else out.push((keepStacks || STACK_LEVELS.has(e.level)) && stack ? { ...e, stack } : e);
    }
    const truncated = Math.max(0, out.length - max);
    return { entries: truncated ? out.slice(-max) : out, truncated };
}

/** Cuts a tree at `depth` levels and `maxChildren` per node (roots are capped at `COMPACT.maxRoots`; the caller reports that); a cut node gets `truncatedChildren`. */
export function compactTree(nodes, depth = COMPACT.treeDepth, maxChildren = COMPACT.maxChildren) {
    const cut = (list, level) => list.map(({ path, ...n }) => {
        if (path !== n.id) n.path = path;
        const kids = n.children ?? [];
        if (kids.length === 0) return n;
        const keep = level >= depth - 1 ? [] : kids.slice(0, maxChildren);
        const { children, ...rest } = n;
        return { ...rest, ...(keep.length ? { children: cut(keep, level + 1) } : {}), ...(kids.length > keep.length ? { truncatedChildren: kids.length - keep.length } : {}) };
    });
    return cut(nodes.slice(0, COMPACT.maxRoots), 0);
}

/**
 * @param {object} run
 * @param {object} [run.load]  the result of `session.load`
 * @param {boolean|object} [run.timedOut]  a later wait (frames) timed out; an object carries its `phase`, `framesRun`, `reason`, `hint`
 * Anything the bridge could not read is passed as undefined and comes out empty.
 */
export function buildReport({ load, timedOut = false, build, timings, logs = [], tree, memory, shots = [], detail = "compact" }) {
    let logsTruncated = 0;
    let treeTruncated = 0;
    let errors = logs.filter(entry => ERROR_LEVELS.has(entry.level));
    if (load && !load.ok && load.code !== "timeout") {
        // The engine usually logs the same throw too, but that entry's stack is the logger's, not the throw's.
        // The load result carries the real one: it replaces the logged duplicates (which stay in `logs`).
        errors = [errorEntry(load.message, load.stack, load.source), ...errors.filter(e => !e.message.includes(load.message))];
    }
    if (detail !== "full") {
        const folded = compactLogs(logs);
        logs = folded.entries;
        logsTruncated = folded.truncated;
        errors = compactLogs(errors, Infinity).entries;
        treeTruncated = Math.max(0, (tree?.length ?? 0) - COMPACT.maxRoots);
        tree = tree && compactTree(tree);
    }
    const hasTimedOut = timedOut || load?.code === "timeout";
    return {
        tool: "scenario-run",
        version: 1,
        status: hasTimedOut ? "timeout" : errors.length > 0 ? "error" : "ok",
        ...(hasTimedOut ? timeoutFields(typeof timedOut === "object" ? timedOut : load) : {}),
        build: build ?? {},
        timings: timings ?? { launchMs: -1, loadMs: -1, firstFrameMs: -1 },
        logs,
        ...(logsTruncated ? { logsTruncated } : {}),
        errors,
        ...(load?.diagnostics ? { diagnostics: load.diagnostics } : {}),
        tree: tree ?? [],
        ...(treeTruncated ? { treeTruncated } : {}),
        memory: memory ?? {},
        shots,
    };
}

/** What a tool, launch or path failure prints instead of a full report (exit 2). */
export const failureBody = message => ({ tool: "scenario-run", version: 1, status: "error", errors: [errorEntry(message)] });

/** 0 clean, 1 scenario errors or timeout. (2 is for tool failures, which never reach a Report.) */
export const exitCodeFor = report => (report.status === "ok" ? 0 : 1);
