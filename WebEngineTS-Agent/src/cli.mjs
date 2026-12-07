// scenario-run: one-shot run of a scenario folder, ZIP or URL, ending in a JSON report.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildReport, exitCodeFor, failureBody } from "./report.mjs";
import { collectReport, scenarioName } from "./run.mjs";
import { createSession as defaultCreateSession } from "./session.mjs";

const USAGE = `usage: scenario-run <folder|zip|url> [--frames N] [--shots i,j] [--json file] [--timeout ms] [--gpu] [--full]
  --frames N      engine frames to run after the first one (default 60)
  --shots i,j     frame indexes (0 = first frame, < N) to save as PNG next to --json, or in ./out
  --json file     write the report there (default: print it)
  --timeout ms    limit for each wait: load, first frame, frames (default 60000)
  --gpu           headed browser on the real GPU instead of software rendering
  --full          full report: every log stack, all logs, the whole scene tree (default: compact)
exit: 0 clean, 1 scenario errors or timeout, 2 tool, launch or path failure`;

const OPTIONS = {
    frames: { type: "string", default: "60" },
    shots: { type: "string" },
    json: { type: "string" },
    timeout: { type: "string", default: "60000" },
    gpu: { type: "boolean", default: false },
    full: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
};

const toInt = (text, name, min, max) => {
    if (!/^\d+$/.test(text) || Number(text) < min || Number(text) > max) throw new Error(`--${name} must be an integer ${min}..${max}, got "${text}"`);
    return Number(text);
};

/** @returns {{ src: string, frames: number, shots: number[], json?: string, timeoutMs: number, gpu: boolean, detail: "full"|"compact" } | { help: true }} */
export function parseCli(argv) {
    const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    if (values.help) return { help: true };
    if (positionals.length !== 1) throw new Error("expected exactly one scenario folder, ZIP or URL");
    const frames = toInt(values.frames, "frames", 1, 100_000);
    const shots = values.shots === undefined ? [] : [...new Set(values.shots.split(",").map(s => toInt(s.trim(), "shots", 0, frames - 1)))].sort((a, b) => a - b);
    return { src: positionals[0], frames, shots, json: values.json, timeoutMs: toInt(values.timeout, "timeout", 100, 3_600_000), gpu: values.gpu, detail: values.full ? "full" : "compact" };
}

/** Runs the CLI; returns the exit code. `io` is injectable for tests. */
export async function main(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env, createSession = defaultCreateSession } = {}) {
    let opts;
    try {
        opts = parseCli(argv);
    } catch (e) {
        stderr.write(`${e.message}\n${USAGE}\n`);
        return 2;
    }
    if (opts.help) {
        stdout.write(`${USAGE}\n`);
        return 0;
    }

    const emit = body => {
        const text = JSON.stringify(body, null, 2);
        if (opts.json) {
            mkdirSync(dirname(resolve(opts.json)), { recursive: true });
            writeFileSync(opts.json, `${text}\n`);
        } else {
            stdout.write(`${text}\n`);
        }
    };
    const toolFailure = message => {
        stderr.write(`scenario-run: ${message}\n`);
        emit(failureBody(message));
        return 2;
    };

    let session;
    try {
        session = await createSession({ gpu: opts.gpu, timeoutMs: opts.timeoutMs, env });
    } catch (e) {
        if (e.code !== "timeout") return toolFailure(e.message);
        emit(buildReport({ load: { ok: false, code: "timeout", message: e.message, ...e.details } }));
        stderr.write(`scenario-run: ${e.message}
`);
        return 1;
    }

    try {
        const load = await session.load(opts.src);
        if (!load.ok && (load.code === "not-found" || load.code === "launch-failed")) return toolFailure(load.message);

        const shotsDir = opts.json ? dirname(resolve(opts.json)) : resolve("out");
        const report = await collectReport(session, load, { frames: opts.frames, shots: opts.shots, shotsDir, detail: opts.detail, name: scenarioName(opts.src) });
        emit(report);
        if (opts.json) stdout.write(`scenario-run: status=${report.status} errors=${report.errors.length} report=${resolve(opts.json)}\n`);
        return exitCodeFor(report);
    } catch (e) {
        return toolFailure(e.stack ?? e.message);
    } finally {
        await session.close();
    }
}
