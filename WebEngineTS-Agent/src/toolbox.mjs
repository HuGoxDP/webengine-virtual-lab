// The tool set behind both `webengine-mcp` and `wetools`: validation, one live session, error codes.
// Callers see `tools` and `call(name, args)`; `call` never throws and answers an MCP CallToolResult.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { lookupApi } from "./apidocs.mjs";
import { realRoots, resolveSrc } from "./paths.mjs";
import { collectReport } from "./run.mjs";
import { createSession as defaultCreateSession } from "./session.mjs";
import { AgentError, asAgentError, readSource } from "./source.mjs";
import { summarizeZip } from "./zipinfo.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ERROR_CODES = ["no-session", "session-lost", "bad-input", "not-found", "timeout", "launch-failed"];
const LOST = /closed|disconnected|crash|has been terminated/i;
const MAX_SHOTS = 8;
const MIME = { png: "image/png", jpeg: "image/jpeg" };

const fail = (code, message) => new AgentError(code, message);
const int = (min, max) => z.number().int().min(min).max(max);

const SCHEMAS = {
    scenario_build: z.strictObject({ src: z.string().describe("scenario folder, .zip file or http(s) URL") }),
    scenario_open: z.strictObject({ src: z.string().describe("scenario folder, .zip file or http(s) URL"), gpu: z.boolean().optional().describe("use the real GPU in a visible window (default: software rendering, headless)") }),
    scenario_run: z.strictObject({
        src: z.string().describe("scenario folder, .zip file or http(s) URL"),
        frames: int(1, 1000).optional().describe("engine frames to run (default 60)"),
        shots: z.array(int(0, 999)).max(MAX_SHOTS).optional().describe("frame indexes (0 = first frame, below frames) to screenshot"),
        detail: z.enum(["compact", "full"]).optional().describe("compact (default): log stacks only on errors, duplicate logs folded, tree to depth 2; full: everything"),
    }).refine(a => (a.shots ?? []).every(i => i < (a.frames ?? 60)), { message: "every shots index must be below frames", path: ["shots"] }),
    scene_tree: z.strictObject({
        depth: int(0, 64).optional().describe("levels below the roots (default: all)"),
        limit: int(1, 1000).optional().describe("rows per page (default 200)"),
        cursor: z.string().regex(/^\d{1,9}$/, "cursor must be the nextCursor of an earlier page").optional(),
    }),
    inspect: z.strictObject({ id: z.string().min(1).max(2000).describe("hierarchy path from scene_tree, e.g. Root/Child[2]") }),
    logs: z.strictObject({ sinceSeq: int(0, Number.MAX_SAFE_INTEGER).optional().describe("only entries after this seq (use nextSeq of the last call)"), limit: int(1, 10000).optional().describe("keep only the last `limit` entries (default: all)") }),
    screenshot: z.strictObject({ type: z.enum(["png", "jpeg"]).optional() }),
    memory: z.strictObject({}),
    wait_frames: z.strictObject({ n: int(1, 600).describe("frames to let pass") }),
    api_lookup: z.strictObject({ query: z.string().min(1).max(200).describe("symbol or words, e.g. \"Transform rotate\""), limit: int(1, 50).optional().describe("default 10") }),
    session_close: z.strictObject({}),
};

const DESCRIPTIONS = {
    scenario_build: "Pack a scenario folder into a ZIP and report whether it compiles, without running it. Returns entries, script names and the manifest summary, or status build-failed with the compiler output.",
    scenario_open: "Open a scenario in a live browser session, replacing any open one. Use scene_tree, inspect, logs, screenshot, memory and wait_frames on it afterwards. A scenario that throws while loading comes back as status load-failed (with stack); the session stays open so logs can be read.",
    scenario_run: "One-shot run: open the scenario, run `frames` frames, return the JSON report, compact by default (detail \"full\" restores every stack, log and tree node; status ok|error|timeout, errors, logs, tree, memory, shots). Screenshots requested with `shots` are returned as images. The session stays open afterwards.",
    scene_tree: "List the scene as flat rows in pre-order (id is the path to pass to inspect; depth gives the nesting). Pages of `limit` rows; pass nextCursor back as cursor for the next page.",
    inspect: "Read one object's serialized components and fields by its id (hierarchy path from scene_tree).",
    logs: "Captured console output and uncaught errors of the scenario: {entries, nextSeq, dropped}. Pass sinceSeq=nextSeq to read only new entries.",
    screenshot: "Screenshot of the page as an image (png by default).",
    memory: "Engine memory report: objects, textures, geometry, renderer counters.",
    wait_frames: "Let n engine frames pass (1..600), then answer. Use it between a change in the scene and the next read.",
    api_lookup: "Search the engine API reference (docs/ai/api.json): classes, methods, properties, enums. No hits gives an empty results list.",
    session_close: "Close the browser session and free its resources.",
};

const NEEDS_SESSION = new Set(["scene_tree", "inspect", "logs", "screenshot", "memory", "wait_frames", "session_close"]);

/** Bridge failure codes folded into the tool error codes. */
function bridgeError(answer, session) {
    const { code, message } = answer;
    if (session.lost || LOST.test(message)) return fail("session-lost", message);
    if (code === "not-found") return fail("not-found", message);
    if (code === "no-app" || code === "no-frame") return fail("no-session", message);
    if (code === "locked") return fail("launch-failed", message);
    return fail(/did not answer/.test(message) ? "timeout" : "session-lost", message);
}

const text = value => ({ type: "text", text: JSON.stringify(value, null, 2) });
const errorResult = (code, message) => ({ isError: true, content: [text({ code, message })] });

/** The JSON text a successful call prints; the same string on both surfaces. */
export const resultText = result => result.content[0].text;

/**
 * @param {{ roots: string[], timeoutMs?: number, env?: NodeJS.ProcessEnv, createSession?: Function, apiJsonPath?: string }} options
 *   `roots` are the folders `src` may point into (relative `src` starts at the first).
 */
export function createToolbox({ roots, timeoutMs = 60000, env = process.env, createSession = defaultCreateSession, apiJsonPath } = {}) {
    const allowed = realRoots(roots ?? []);
    const state = { session: null, gpu: false, reusable: true, lostReason: null, shotsDir: null };
    let queue = Promise.resolve();

    const clearShots = () => {
        if (state.shotsDir) rmSync(state.shotsDir, { recursive: true, force: true });
        state.shotsDir = null;
    };
    async function dropSession() {
        const { session } = state;
        state.session = null;
        clearShots();
        try {
            await session?.close();
        } catch {
            // best effort: a dead browser may refuse to close, and there is nothing left to release
        }
    }
    async function markLost(reason) {
        await dropSession();
        state.lostReason = reason;
        return fail("session-lost", `${reason}. Call scenario_open to start a new session.`);
    }
    async function needSession() {
        if (state.session?.lost) throw await markLost("the browser exited");
        if (state.session) return state.session;
        throw state.lostReason ? fail("session-lost", `${state.lostReason}. Call scenario_open to start a new session.`) : fail("no-session", "no scenario is open; call scenario_open first");
    }
    async function ensureSession(gpu) {
        const { session } = state;
        if (session && !session.lost && state.reusable && state.gpu === gpu) return session;
        await dropSession();
        state.session = await createSession({ gpu, timeoutMs, env });
        Object.assign(state, { gpu, reusable: true, lostReason: null });
        return state.session;
    }
    async function bridge(session, method, ...args) {
        const answer = await session.bridge(method, ...args);
        if (!answer.ok) throw bridgeError(answer, session);
        return answer;
    }
    /** Opens `src` in the (new or reused) session; the load result is returned, tool-level failures thrown. */
    async function open(src, gpu) {
        const target = resolveSrc(src, allowed);
        const session = await ensureSession(gpu);
        const load = await session.load(target);
        if (load.ok) return { session, load };
        if (load.code === "not-found" || load.code === "launch-failed") throw fail(load.code, load.message);
        if (load.code === "timeout") {
            state.reusable = false;
            throw fail("timeout", load.message);
        }
        return { session, load };
    }

    const handlers = {
        async scenario_build({ src }) {
            const target = resolveSrc(src, allowed);
            try {
                const { kind, zip } = await readSource(target, { timeoutMs, env });
                return { data: { status: "ok", kind, bytes: zip.length, ...summarizeZip(zip) } };
            } catch (e) {
                if (e.code === "load-error") return { data: { status: "build-failed", message: e.message } };
                throw e;
            }
        },

        async scenario_open({ src, gpu = false }) {
            const { session, load } = await open(src, gpu);
            if (!load.ok) return { data: { status: "load-failed", code: load.code, message: load.message, ...(load.stack ? { stack: load.stack } : {}) } };
            return { data: { status: "open", ...load.value, timings: { ...session.timings } } };
        },

        async scenario_run({ src, frames = 60, shots = [], detail = "compact" }) {
            const { session, load } = await open(src, state.session ? state.gpu : false);
            clearShots();
            state.shotsDir = mkdtempSync(join(tmpdir(), "webengine-shots-"));
            const sorted = [...new Set(shots)].sort((a, b) => a - b);
            const report = await collectReport(session, load, { frames, shots: sorted, shotsDir: state.shotsDir, detail });
            if (report.status === "timeout") state.reusable = false;
            const images = report.shots.map(file => ({ data: readFileSync(file), mimeType: MIME.png }));
            return { data: report, images };
        },

        async scene_tree({ depth, limit = 200, cursor }) {
            const session = await needSession();
            const answer = await bridge(session, "tree", depth === undefined ? {} : { depth });
            const rows = [];
            const walk = (nodes, level) => {
                for (const n of nodes) {
                    rows.push({
                        id: n.id, depth: level, name: n.name, active: n.active, components: n.components, children: n.children?.length ?? 0,
                        ...(n.truncated ? { truncated: true } : {}), ...(n.error ? { error: n.error } : {}),
                    });
                    walk(n.children ?? [], level + 1);
                }
            };
            walk(answer.value, 0);
            const offset = cursor === undefined ? 0 : Number(cursor);
            if (offset > rows.length) throw fail("bad-input", `cursor ${cursor} is past the end (${rows.length} rows)`);
            const page = rows.slice(offset, offset + limit);
            const next = offset + page.length;
            return {
                data: {
                    total: rows.length, offset, count: page.length,
                    ...(next < rows.length ? { nextCursor: String(next) } : {}),
                    ...(answer.truncated ? { truncated: true } : {}),
                    rows: page,
                },
            };
        },

        async inspect({ id }) {
            return { data: (await bridge(await needSession(), "get", id)).value };
        },

        async logs({ sinceSeq, limit }) {
            const value = (await bridge(await needSession(), "logs", sinceSeq)).value;
            if (limit === undefined || !value?.entries || value.entries.length <= limit) return { data: value };
            return { data: { ...value, entries: value.entries.slice(-limit), truncated: value.entries.length - limit } };
        },

        async screenshot({ type = "png" }) {
            const buffer = await (await needSession()).screenshot(type);
            return { data: { type, mimeType: MIME[type], bytes: buffer.length }, images: [{ data: buffer, mimeType: MIME[type] }] };
        },

        async memory() {
            return { data: (await bridge(await needSession(), "memory")).value };
        },

        async wait_frames({ n }) {
            await (await needSession()).frames(n);
            return { data: { waited: n } };
        },

        async api_lookup({ query, limit = 10 }) {
            const file = apiJsonPath ?? env.WETOOLS_API_JSON ?? join(ROOT, "..", "WebEngineTS", "docs", "ai", "api.json");
            try {
                return { data: lookupApi(file, query, limit) };
            } catch (e) {
                throw fail("not-found", `cannot read the API reference ${file} (${e.code ?? e.message}). Run \`npm run docs:ai\` in WebEngineTS or set WETOOLS_API_JSON.`);
            }
        },

        async session_close() {
            const hadSession = Boolean(state.session);
            if (!hadSession && !state.lostReason) throw fail("no-session", "no scenario is open");
            await dropSession();
            state.lostReason = null;
            return { data: { closed: hadSession } };
        },
    };

    /** Anything thrown becomes one of the documented codes; only a defect in this code ends up as "internal". */
    async function toError(e) {
        if (state.session && (state.session.lost || (!(e instanceof AgentError) && LOST.test(e?.message ?? "")))) {
            const lost = await markLost("the browser exited");
            return errorResult(lost.code, lost.message);
        }
        const mapped = asAgentError(e);
        if (mapped instanceof AgentError && ERROR_CODES.includes(mapped.code)) return errorResult(mapped.code, mapped.message);
        return errorResult("internal", `unexpected failure: ${e?.stack ?? e}`);
    }

    async function execute(name, args) {
        const schema = Object.hasOwn(SCHEMAS, name) ? SCHEMAS[name] : undefined;
        if (!schema) return errorResult("bad-input", `unknown tool "${name}"; tools: ${Object.keys(SCHEMAS).join(", ")}`);
        const parsed = schema.safeParse(args ?? {});
        if (!parsed.success) return errorResult("bad-input", parsed.error.issues.map(i => `${i.path.join(".") || "(input)"}: ${i.message}`).join("; "));
        try {
            const { data, images = [] } = await handlers[name](parsed.data);
            return { content: [text(data), ...images.map(i => ({ type: "image", data: i.data.toString("base64"), mimeType: i.mimeType }))] };
        } catch (e) {
            return toError(e);
        }
    }

    return {
        tools: Object.keys(SCHEMAS).map(name => {
            const { $schema, ...inputSchema } = z.toJSONSchema(SCHEMAS[name], { io: "input" });
            return { name, description: DESCRIPTIONS[name], inputSchema, needsSession: NEEDS_SESSION.has(name) };
        }),
        /** Calls run one at a time: there is one page. */
        call(name, args) {
            const run = queue.then(() => execute(name, args));
            queue = run.then(() => {}, () => {});
            return run;
        },
        close: () => (queue = queue.then(async () => { await dropSession(); })),
    };
}
