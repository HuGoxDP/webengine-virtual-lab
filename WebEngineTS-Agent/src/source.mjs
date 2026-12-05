// Turns a user-supplied `src` (scenario folder, ZIP path or http(s) URL) into ZIP bytes.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MAX_ZIP_BYTES = 512 * 1024 * 1024;

/** An Error carrying one of the `LoadErrorCode`s. */
export class AgentError extends Error {
    constructor(code, message, options) {
        super(message, options);
        this.code = code;
    }
}

/** Playwright's TimeoutError has no `code`; it becomes the AgentError the timeout path expects. Anything else is returned as is. */
export const asAgentError = e => (e instanceof AgentError || e?.name !== "TimeoutError" ? e : new AgentError("timeout", e.message, { cause: e }));

const isUrl = src => /^https?:\/\//i.test(src);

/** The ScenarioCreator checkout used to pack folders: `WETOOLS_SCENARIO_CREATOR`, else the sibling folder. */
export function scenarioCreatorDir(env = process.env) {
    return resolve(env.WETOOLS_SCENARIO_CREATOR || join(ROOT, "..", "ScenarioCreator"));
}

async function readUrl(src, timeoutMs) {
    let res;
    try {
        res = await fetch(src, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
        throw new AgentError("not-found", `cannot fetch ${src}: ${e.cause?.message ?? e.message}`);
    }
    if (!res.ok) throw new AgentError("not-found", `${src} answered HTTP ${res.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
        size += chunk.length;
        if (size > MAX_ZIP_BYTES) throw new AgentError("load-error", `${src} is larger than ${MAX_ZIP_BYTES} bytes`);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function packFolder(dir, { env, engineTypes }) {
    const creator = scenarioCreatorDir(env);
    const script = join(creator, "build-package.mjs");
    if (!existsSync(script)) {
        throw new AgentError("launch-failed", `ScenarioCreator not found at ${creator} (needed to pack a folder). Clone it next to this repo or set WETOOLS_SCENARIO_CREATOR.`);
    }
    const tmp = mkdtempSync(join(tmpdir(), "webengine-agent-"));
    const out = join(tmp, "scenario.zip");
    try {
        const args = [script, "--dir", dir, "--out", out, ...(existsSync(engineTypes) ? ["--engine-types", engineTypes] : [])];
        await execFileAsync(process.execPath, args, { cwd: creator, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
        return readFileSync(out);
    } catch (e) {
        const detail = `${e.stderr ?? ""}${e.stdout ?? ""}`.trim().split("\n").slice(-20).join("\n") || e.message;
        throw new AgentError("load-error", `packing ${dir} failed:\n${detail}`);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

/**
 * @param {string} src
 * @param {{ timeoutMs?: number, env?: NodeJS.ProcessEnv, engineTypes?: string }} [options]
 * @returns {Promise<{ kind: "folder" | "zip" | "url", zip: Buffer }>}
 */
export async function readSource(src, { timeoutMs = 60000, env = process.env, engineTypes = join(ROOT, "engine", "WebEngineTS.d.ts") } = {}) {
    if (typeof src !== "string" || src === "" || src.includes("\0")) throw new AgentError("not-found", "the scenario path is empty or invalid");
    if (isUrl(src)) return { kind: "url", zip: await readUrl(src, timeoutMs) };

    const path = resolve(src);
    let stat;
    try {
        stat = statSync(path);
    } catch {
        throw new AgentError("not-found", `no such file or folder: ${path}`);
    }
    if (stat.isDirectory()) return { kind: "folder", zip: await packFolder(path, { env, engineTypes }) };
    if (stat.size > MAX_ZIP_BYTES) throw new AgentError("load-error", `${path} is larger than ${MAX_ZIP_BYTES} bytes`);
    return { kind: "zip", zip: readFileSync(path) };
}
