// The one-shot run shared by `scenario-run` and the `scenario_run` tool: step frames, take shots, read everything back.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildReport } from "./report.mjs";
import { asAgentError } from "./source.mjs";

/** A file-name-safe name for the scenario behind `src`: its folder or ZIP name, or a URL's last path segment. */
export function scenarioName(src) {
    let path = src;
    if (/^https?:\/\//i.test(src)) {
        try {
            path = new URL(src).pathname;
        } catch { /* keeps the raw text */ }
    }
    const last = path.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
    return last.replace(/\.zip$/i, "").replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 60) || "scenario";
}

const bridgeValue = async (session, method, ...args) => {
    const answer = await session.bridge(method, ...args);
    return answer.ok ? answer.value : undefined;
};

/**
 * @param {import("./types").Session} session
 * @param {import("./types").R<unknown>} load  the result of `session.load`
 * @param {{ frames: number, shots: number[], shotsDir: string, detail?: "full"|"compact", name?: string }} opts  `shots` are sorted frame indexes below `frames`
 * @returns {Promise<import("./types").Report>}
 */
export async function collectReport(session, load, { frames, shots: shotIndexes, shotsDir, detail, name = "scenario" }) {
    let timedOut = false;
    const shots = [];
    if (load.ok) {
        try {
            let at = 0;
            for (const index of shotIndexes) {
                await session.frames(index - at);
                at = index;
                mkdirSync(shotsDir, { recursive: true });
                const file = resolve(shotsDir, `${name}-shot-${index}.png`);
                writeFileSync(file, await session.screenshot());
                shots.push(file);
            }
            await session.frames(frames - 1 - at);
        } catch (e) {
            const mapped = asAgentError(e);
            if (mapped.code !== "timeout") throw mapped;
            timedOut = e.details ?? true;
        }
    }
    // In parallel: on a stuck page each read waits out its (short) limit, not one after another.
    const [logs, build, tree, memory] = await Promise.all(["logs", "build", "tree", "memory"].map(m => bridgeValue(session, m)));
    return buildReport({ load, timedOut, shots, logs: logs?.entries ?? [], build, timings: { ...session.timings }, tree, memory, detail });
}
