// The tool set behind both `webengine-mcp` and `wetools`: validation, one live session, error codes.
// Callers see `tools` and `call(name, args)`; `call` never throws and answers an MCP CallToolResult.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { lookupApi } from "./apidocs.mjs";
import { createOutputWriter } from "./output.mjs";
import { realRoots, resolveSrc } from "./paths.mjs";
import { compactLogs } from "./report.mjs";
import { collectReport, scenarioName } from "./run.mjs";
import { createSession as defaultCreateSession } from "./session.mjs";
import { AgentError, asAgentError, readSource } from "./source.mjs";
import { flatten, hitsText, pageRows, pickFields, treeText, visibleText } from "./views.mjs";
import { summarizeZip } from "./zipinfo.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ERROR_CODES = ["no-session", "session-lost", "bad-input", "not-found", "timeout", "launch-failed", "not-supported"];
const LOST = /closed|disconnected|crash|has been terminated/i;
const MAX_SHOTS = 8;
const MIME = { png: "image/png", jpeg: "image/jpeg" };

const fail = (code, message, details) => new AgentError(code, message, { details });
const DEFAULT_IDLE_MS = 600_000;
const shown = value => JSON.stringify(value) ?? String(value);
const int = (min, max) => z.number({ error: i => `expected an integer ${min}..${max}, got ${shown(i.input)}` }).int().min(min).max(max);
const bool = () => z.boolean({ error: i => `expected true or false, got ${shown(i.input)}` });
const SRC = "scenario folder, .zip file or http(s) URL; a relative path starts at the first allowed root";
const FILE = z.string().min(1).max(4096).describe("write the full output to this file (.json .txt .md .log .csv) inside an allowed folder, relative to the first; the answer is {file, summary}. An existing file is replaced only if these tools wrote it");
const REF = /^n\d{1,15}$/;
const QUERY_DEFAULT_LIMIT = 250;
const QUERY_MAX_LIMIT = 2000;
const QUERY_FIELDS_LIMIT = 50;
const LOG_LEVELS = ["log", "info", "warn", "error", "exception"];

const WHOLE_NUMBER = /^[+-]?\d+(?:\.\d+)?$/;
const WHOLE_BOOLEAN = /^(?:true|false)$/i;

/** A model may send "60" or "true" as text; only a string that is entirely a number or boolean converts, the rest stays for the schema to refuse. */
function coerce(value, type) {
    if (type?.type === "array" && Array.isArray(value)) return value.map(v => coerce(v, type.items));
    if (typeof value !== "string") return value;
    if ((type?.type === "integer" || type?.type === "number") && WHOLE_NUMBER.test(value)) return Number(value);
    if (type?.type === "boolean" && WHOLE_BOOLEAN.test(value)) return value.toLowerCase() === "true";
    return value;
}

/** `args` with every top-level field (and array items) converted by the type its JSON schema declares. */
function coerceArgs(args, properties) {
    if (args === null || typeof args !== "object" || Array.isArray(args)) return args;
    return Object.fromEntries(Object.entries(args).map(([key, value]) => [key, Object.hasOwn(properties, key) ? coerce(value, properties[key]) : value]));
}

const MAX_SHOT_SIDE = 2048;
const STEP_MAX = 10000;
const KEY = z.string().min(1).max(64).describe("a KeyCode value such as \"Space\" or \"KeyW\"");
const px = name => z.number({ error: i => `${name}: expected a number of canvas pixels, got ${shown(i.input)}` });
const INPUT_EVENT = z.discriminatedUnion("type", [
    z.strictObject({ type: z.enum(["keydown", "keyup"]), key: KEY }),
    z.strictObject({ type: z.enum(["pointermove", "pointerdown", "pointerup"]), x: px("x"), y: px("y"), button: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional() }),
    z.strictObject({ type: z.literal("wheel"), dy: z.number().describe("wheel notches, up positive") }),
]);

const MUTATE_OPS = ["set", "call", "add", "remove"];
const MUTATE_FIELDS = { set: ["path", "value"], call: ["id", "component", "method", "args"], add: ["id", "type"], remove: ["id", "type"] };
const MUTATE_ALL = ["path", "value", "id", "component", "method", "args", "type"];
const CLIP = 500;

/** A long value (an expected/actual of a failed expectation, a returned object) cut to a short string. */
const clip = value => {
    const text = shown(value);
    return text.length > CLIP ? `${text.slice(0, CLIP)}... (${text.length} chars)` : value;
};

/** One test result as the tool reports it: the failure keeps its message, clipped expected/actual and the mapped `source`, not the stack. */
function testRow({ name, status, frames, ms, failure }) {
    const row = { name, status, frames, ms };
    if (failure) {
        const { message, expected, actual, source } = failure;
        row.failure = { message: String(message).slice(0, 2000), ...(expected !== undefined ? { expected: clip(expected) } : {}), ...(actual !== undefined ? { actual: clip(actual) } : {}), ...(source ? { source } : {}) };
    }
    return row;
}

/** One line per test, the failing ones with their location. */
function testsText(result) {
    const head = `${result.status} ${result.passed} passed, ${result.failed} failed`;
    const lines = result.tests.map(t => {
        const f = t.failure;
        const at = f?.source ? ` ${f.source.file}:${f.source.line}:${f.source.col}` : "";
        const why = f ? ` - ${f.message}${f.expected !== undefined ? `; expected ${shown(f.expected)}, got ${shown(f.actual)}` : ""}` : "";
        return `${t.status.padEnd(8)}${t.name} (${t.frames} frames, ${t.ms} ms)${at}${why}`;
    });
    return [head, ...lines, ...(result.hint ? [result.hint] : [])].join("\n");
}

const SCHEMAS = {
    scenario_build: z.strictObject({ src: z.string().describe(SRC) }),
    scenario_open: z.strictObject({ src: z.string().describe(SRC), gpu: bool().optional().describe("use the real GPU in a visible window (default: software rendering, headless)") }),
    scenario_run: z.strictObject({
        src: z.string().describe(SRC),
        gpu: bool().optional().describe("use the real GPU in a visible window for this run (default: the open session's setting, else software rendering); changing it restarts the browser"),
        frames: int(1, 1000).optional().describe("engine frames to run (default 60)"),
        shots: z.array(int(0, 999)).max(MAX_SHOTS).optional().describe("frame indexes (0 = first frame, below frames) to screenshot"),
        detail: z.enum(["compact", "full"]).optional().describe("compact (default): log stacks only on errors, duplicate logs folded, tree to depth 2; full: everything"),
        file: FILE.optional(),
    }).refine(a => (a.shots ?? []).every(i => i < (a.frames ?? 60)), { message: "every shots index must be below frames", path: ["shots"] }),
    scene_tree: z.strictObject({
        depth: int(0, 64).optional().describe("levels below the roots (default: all)"),
        limit: int(1, 1000).optional().describe("rows per page (default 200)"),
        cursor: z.string().regex(REF, "cursor must be the nextCursor of an earlier page").optional(),
        format: z.enum(["json", "text"]).optional().describe("json (default) or text: one line per object, about a third of the size"),
        file: FILE.optional(),
    }),
    query: z.strictObject({
        name: z.string().min(1).max(500).optional().describe("object name to match"),
        match: z.enum(["exact", "prefix", "contains"]).optional().describe("how name matches (default exact)"),
        with: z.array(z.string().min(1).max(200)).min(1).max(20).optional().describe("component type names the object must all have, e.g. [\"LineRenderer\"]"),
        without: z.array(z.string().min(1).max(200)).min(1).max(20).optional().describe("component type names the object must have none of"),
        active: bool().optional().describe("only objects whose own active flag is this"),
        limit: int(1, QUERY_MAX_LIMIT).optional().describe(`hits to return (default ${QUERY_DEFAULT_LIMIT}; ${QUERY_FIELDS_LIMIT} at most with fields)`),
        fields: z.array(z.string().min(1).max(100)).min(1).max(10).optional().describe("keys of the inspect result to add to every hit, e.g. [\"world.position\"]; one read per hit"),
        format: z.enum(["json", "text"]).optional().describe("json (default) or text: one line per hit"),
        file: FILE.optional(),
    }),
    inspect: z.strictObject({ id: z.string().min(1).max(2000).describe("hierarchy path from scene_tree (Root/Child[2]), a ref from scene_tree or query (n42), or @scenario for the running scenario's fields") }),
    logs: z.strictObject({
        sinceSeq: int(0, Number.MAX_SAFE_INTEGER).optional().describe("only entries after this seq (use nextSeq of the last call)"),
        limit: int(1, 10000).optional().describe("keep only the last `limit` entries (default: all)"),
        types: z.array(z.enum(LOG_LEVELS)).min(1).max(LOG_LEVELS.length).optional().describe("only these levels (default: all)"),
        filter: z.string().min(1).max(200).optional().describe("only entries whose message contains this text (case-insensitive)"),
        includeStack: bool().optional().describe("keep `stack` on every entry (default: only on error and exception)"),
        detail: z.enum(["compact", "full"]).optional().describe("compact (default): duplicates folded with count, stacks only on errors; full: every entry as the engine logged it, with stacks"),
        file: FILE.optional(),
    }),
    screenshot: z.strictObject({
        type: z.enum(["png", "jpeg"]).optional(),
        camera: z.string().min(1).max(500).optional().describe("render this camera's view (a camera object's path or ref) instead of the page"),
        object: z.string().min(1).max(2000).optional().describe("crop the frame to this object (path or ref n42)"),
        width: int(1, MAX_SHOT_SIDE).optional().describe(`fit the image into this width, at most ${MAX_SHOT_SIDE} (default 512 with camera or object)`),
        height: int(1, MAX_SHOT_SIDE).optional().describe(`fit the image into this height, at most ${MAX_SHOT_SIDE} (default 512 with camera or object)`),
    }),
    memory: z.strictObject({}),
    visible: z.strictObject({
        camera: z.string().min(1).max(500).optional().describe("camera object path or ref (default: the main camera)"),
        limit: int(1, 1000).optional().describe("objects to return, nearest first (default 100)"),
        format: z.enum(["json", "text"]).optional().describe("json (default) or text: one line per object"),
    }),
    wait_frames: z.strictObject({
        n: int(1, 600).optional().describe("frames to let pass; give exactly one of n and frames"),
        frames: int(1, 600).optional().describe("same as n, the name scenario_run uses"),
        pause: bool().optional().describe("true: pause the loop after the wait; false: resume a paused loop first (a paused loop cannot be waited on)"),
        timeScale: z.number({ error: i => `expected a number >= 0, got ${shown(i.input)}` }).min(0).optional().describe("set Time.timeScale before waiting"),
    }).refine(a => (a.n === undefined) !== (a.frames === undefined), { message: "give exactly one of n and frames, not both and not neither", path: ["frames"] })
        .meta({ oneOf: [{ required: ["n"], not: { required: ["frames"] } }, { required: ["frames"], not: { required: ["n"] } }] }),
    pause: z.strictObject({}),
    resume: z.strictObject({}),
    step: z.strictObject({
        n: int(0, STEP_MAX).optional().describe("whole frames to run while paused; give exactly one of n and frames"),
        frames: int(0, STEP_MAX).optional().describe("same as n"),
        dt: z.number({ error: i => `expected seconds >= 0, got ${shown(i.input)}` }).min(0).optional().describe("seconds per frame (default: the fixed timestep; at most the engine's maximum delta)"),
    }).refine(a => (a.n === undefined) !== (a.frames === undefined), { message: "give exactly one of n and frames, not both and not neither", path: ["frames"] })
        .meta({ oneOf: [{ required: ["n"], not: { required: ["frames"] } }, { required: ["frames"], not: { required: ["n"] } }] }),
    input: z.strictObject({ events: z.array(INPUT_EVENT).min(1).max(1000).describe("applied at the start of the next frame, in order") }),
    click: z.strictObject({ id: z.string().min(1).max(2000).describe("UI element: hierarchy path or ref (n42)") }),
    scenario_test: z.strictObject({
        src: z.string().describe(SRC),
        name: z.string().min(1).max(500).optional().describe("run only the test with this name (default: every test of the scenario)"),
        maxFrames: int(1, STEP_MAX).optional().describe("frames one test may run before it ends as timeout (default 3600)"),
        format: z.enum(["json", "text"]).optional().describe("json (default) or text: one line per test"),
    }),
    profile: z.strictObject({ frames: int(1, 600).describe("frames to measure on the running scenario") }),
    mutate: z.strictObject({
        op: z.enum(MUTATE_OPS).describe("set: change a field; call: call a method of a script of the scenario; add / remove: add or remove a component"),
        path: z.string().min(1).max(2000).optional().describe("op set: \"<object path or ref>/<Component>.<field>[.sub]\", e.g. \"Lamp/PointLight.intensity\""),
        value: z.unknown().optional().describe("op set: the new value in its serialized form (a number, string, boolean, array or object)"),
        id: z.string().min(1).max(2000).optional().describe("ops call, add, remove: the object's hierarchy path or ref (n42)"),
        component: z.string().min(1).max(200).optional().describe("op call: the script's type name"),
        method: z.string().min(1).max(200).optional().describe("op call: a public method declared on that script"),
        args: z.array(z.unknown()).max(20).optional().describe("op call: the arguments"),
        type: z.string().min(1).max(200).optional().describe("ops add, remove: the component type name, Type or Type[k]"),
    }).superRefine((a, ctx) => {
        const uses = MUTATE_FIELDS[a.op];
        for (const key of MUTATE_ALL) {
            const given = a[key] !== undefined;
            if (uses.includes(key) && !given && key !== "args") ctx.addIssue({ code: "custom", path: [key], message: `op ${a.op} needs ${key}` });
            if (!uses.includes(key) && given) ctx.addIssue({ code: "custom", path: [key], message: `op ${a.op} does not use ${key}` });
        }
    }),
    api_lookup: z.strictObject({ query: z.string().min(1).max(200).describe("symbol or words, e.g. \"Transform rotate\""), limit: int(1, 50).optional().describe("default 10") }),
    session_close: z.strictObject({}),
};

const PROPERTIES = Object.fromEntries(Object.entries(SCHEMAS).map(([name, schema]) => [name, z.toJSONSchema(schema, { io: "input" }).properties ?? {}]));

const DESCRIPTIONS = {
    scenario_build: "Pack a scenario folder into a ZIP and report whether it compiles, without running it. Returns entries, script names and the manifest summary, or status build-failed with the compiler's `diagnostics` ({file, line, col, code, message}).",
    scenario_open: "Open a scenario in a live browser session, replacing any open one. Use scene_tree, inspect, logs, screenshot, memory and wait_frames on it afterwards. A scenario that throws while loading comes back as status load-failed (with stack), a folder that does not compile as build-failed (with diagnostics); the session stays open so logs can be read.",
    scenario_run: "One-shot run: open the scenario, run `frames` frames, return the JSON report, compact by default (detail \"full\" restores every stack, log and tree node; status ok|error|timeout, errors, logs, tree, memory, shots). Screenshots requested with `shots` are returned as images. The session stays open afterwards. `file` saves the report and answers {file, summary}.",
    scene_tree: "List the scene as flat rows in pre-order (id is the path, ref the stable address n42; depth gives the nesting). Pages of `limit` rows; pass nextCursor (a ref) back as cursor; a cursor whose object is gone restarts at the top with cursorReset. format \"text\" is a third of the size; `file` saves everything. Example: {\"format\":\"text\",\"depth\":2}.",
    query: "Find objects without dumping the tree: by name (exact, prefix or contains), components they have (with) or lack (without) and active flag. Returns {count, truncated?, hits:[{ref, path, name, components}]}; pass a ref to inspect. `fields` adds keys of the inspect result per hit (world.position, parent). Example: {\"with\":[\"LineRenderer\"],\"format\":\"text\"}.",
    inspect: "Read one object by hierarchy path or ref (n42): components and fields plus ref, parent, activeInHierarchy and world pose. id \"@scenario\" reads the running scenario's own fields. A ref from before a restart or of a destroyed object is not-found: query again. Example: {\"id\":\"n42\"}.",
    logs: "Captured console output and uncaught errors of the scenario: {entries, nextSeq, dropped}. Compact by default (stack only on errors, repeats folded into count); narrow with types, filter, limit; pass sinceSeq=nextSeq to read only new entries; `file` saves the answer. Example: {\"types\":[\"error\"],\"limit\":20}.",
    screenshot: "Screenshot of the page as an image (png by default). With `camera`, `object`, `width` or `height` it renders that camera or crops that object from the frame, fitted into width x height (default 512, at most 2048): a small picture of one thing.",
    memory: "Engine memory report: objects, textures, geometry, renderer counters.",
    visible: "Objects with a renderer that a camera (default main) sees, nearest first, with screen boxes in canvas pixels: {count, truncated?, hits:[{ref, path, rect:{x,y,w,h}, depth}]}. format \"text\" gives one line per object. Use it to find what to click or crop.",
    wait_frames: "Let n engine frames pass (1..600; `frames` is an alias, give exactly one), then answer. Use it between a change in the scene and the next read. `timeScale` sets Time.timeScale first; `pause: true` pauses the loop afterwards, `pause: false` resumes a paused loop first (waiting on a paused loop is refused).",
    pause: "Pause the engine loop (control group). Frames then only run through `step` and `click`; `wait_frames` is refused until `resume`. Repeating it is harmless. Answers {paused, frame}.",
    resume: "Resume the wall-clock loop after `pause` (control group). Answers {paused, frame}.",
    step: "While paused, run n whole frames (0..10000) of `dt` seconds each (default the fixed timestep), rendering each; deterministic (control group). Answers {frame, ran, error?}: a frame that threw ends the batch and is in `error`. Example: {\"n\":1}.",
    input: "Queue synthetic keyboard, pointer and wheel events, applied at the start of the next frame, also under pause + step (control group). Keys are KeyCode values (\"Space\", \"KeyW\"), x/y are canvas pixels, wheel dy is in notches (up positive). Example: {\"events\":[{\"type\":\"keydown\",\"key\":\"Space\"}]}.",
    click: "Click a UI element by path or ref through the real event system (control group): pointer move and down, one frame, up, one frame. The loop must be paused. Answers {clicked, reason?, at}; clicked false with reason inactive|not-interactable|covered|not-ui is a refusal, not an error. Example: {\"id\":\"HUD/Panel/Grow Button\"}.",
    scenario_test: "Run the scenario's own tests (tests/*.ts, ScenarioTest.define; test group). Opens the scenario (a folder is packed with its tests/), runs each test or the one `name` on the paused loop, and answers {status: pass|fail, passed, failed, tests:[{name, status: pass|fail|error|timeout, frames, ms, failure?:{message, expected?, actual?, source?:{file,line,col}}}]}; `source` is the tests/<File>.ts line of the failed expectation. Tests run in order on one loaded scenario, so a test sees what the earlier ones left. No tests/ gives an empty list and a hint; a test file that does not compile is status build-failed with `diagnostics`. format \"text\" gives one line per test. Replaces the open session.",
    profile: "Measure the running scenario for `frames` frames (profile group): {frames, frameMs:{mean,p95}, phases, top:[{name,ms,calls}], drawCalls, triangles, heapMb}, a few hundred bytes. `top` names the costliest script callbacks and Profiler regions. Pauses the loop for the run and restores it.",
    mutate: "Change the live scene (mutate group, off unless started with --caps mutate). op set {path, value}: write a field; op call {id, component, method, args?}: call a public method of a script of the scenario; op add / remove {id, type}: add or remove a component. Answers {diff:{path,before,after}} (before undoes it) or, for call, {returned}. Engine components and `_` methods are refused. Example: {\"op\":\"set\",\"path\":\"Lamp/PointLight.intensity\",\"value\":4}.",
    api_lookup: "Search the engine API reference (docs/ai/api.json): classes, methods, properties, enums. No hits gives an empty results list.",
    session_close: "Close the browser session and free its resources.",
};

/** Tool groups: `core` is always on, the others only when named in `caps`. */
const GROUPS = {
    core: ["scenario_build", "scenario_open", "scenario_run", "scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "api_lookup", "session_close"],
    control: ["pause", "resume", "step", "input", "click"],
    test: ["scenario_test"],
    profile: ["profile"],
    mutate: ["mutate"],
};
const GROUP_OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([group, names]) => names.map(name => [name, group])));
const NEEDS_SESSION = new Set(["scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "pause", "resume", "step", "input", "click", "profile", "mutate", "session_close"]);

/** The enabled group names for `caps` ("core" always included); throws an Error listing the valid names for an unknown one. */
function resolveCaps(caps) {
    const list = Array.isArray(caps) ? caps : [];
    const unknown = list.filter(c => !Object.hasOwn(GROUPS, c));
    if (unknown.length) throw new Error(`unknown caps ${unknown.map(c => `"${c}"`).join(", ")}; valid: ${Object.keys(GROUPS).join(", ")}`);
    return new Set(["core", ...list]);
}

/** Bridge failure codes folded into the tool error codes. */
function bridgeError(answer, session) {
    const { code, message } = answer;
    if (session.lost || LOST.test(message)) return fail("session-lost", message);
    if (code === "not-found") return fail("not-found", message);
    if (code === "bad-args" || code === "capped") return fail("bad-input", message);
    if (code === "not-supported") return fail("not-supported", message);
    if (code === "no-app" || code === "no-frame") return fail("no-session", message);
    if (code === "locked") return fail("launch-failed", message);
    return fail(/did not answer/.test(message) ? "timeout" : "session-lost", message);
}

const json = value => JSON.stringify(value, null, 2);
const text = value => ({ type: "text", text: json(value) });
const errorResult = (code, message, details) => ({ isError: true, content: [text({ code, message, ...details })] });

/** The JSON text a successful call prints; the same string on both surfaces. */
export const resultText = result => result.content[0].text;

/**
 * @param {{ roots: string[], timeoutMs?: number, env?: NodeJS.ProcessEnv, createSession?: Function, apiJsonPath?: string, caps?: string[] }} options
 *   `roots` are the folders `src` may point into (relative `src` starts at the first); `caps` names the tool groups on besides core.
 * @throws {Error} for an unknown cap
 */
export function createToolbox({ roots, timeoutMs = 60000, env = process.env, createSession = defaultCreateSession, apiJsonPath, idleMs, caps = ["core"] } = {}) {
    const enabled = resolveCaps(caps);
    const apiJsonFile = apiJsonPath ?? env.WETOOLS_API_JSON ?? join(ROOT, "..", "WebEngineTS", "docs", "ai", "api.json");
    const isOn = name => enabled.has(GROUP_OF[name]);
    idleMs ??= env.WETOOLS_IDLE_MS === undefined ? DEFAULT_IDLE_MS : Number(env.WETOOLS_IDLE_MS);
    const allowed = realRoots(roots ?? []);
    const output = createOutputWriter(allowed);
    const features = new WeakMap();
    const refs = new Set();
    const state = { session: null, gpu: false, reusable: true, lostReason: null, shotsDir: null, idleNote: null, paused: false };
    let queue = Promise.resolve();
    let pending = 0;
    let idleTimer;

    /** Closes the browser after `idleMs` without a call; a call in flight postpones it. */
    function armIdle() {
        clearTimeout(idleTimer);
        if (!state.session || pending > 0 || !(idleMs > 0)) return;
        idleTimer = setTimeout(async () => {
            if (pending > 0 || !state.session) return armIdle();
            state.idleNote = `the browser was closed after ${Math.round(idleMs / 1000)} s without a call`;
            await dropSession();
        }, idleMs);
        idleTimer.unref?.();
    }

    const clearShots = () => {
        if (state.shotsDir) rmSync(state.shotsDir, { recursive: true, force: true });
        state.shotsDir = null;
    };
    async function dropSession() {
        const { session } = state;
        state.session = null;
        state.paused = false;
        refs.clear();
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
        if (state.idleNote) throw fail("no-session", `${state.idleNote}; call scenario_open to start a new session`);
        throw state.lostReason ? fail("session-lost", `${state.lostReason}. Call scenario_open to start a new session.`) : fail("no-session", "no scenario is open; call scenario_open first");
    }
    async function ensureSession(gpu) {
        const { session } = state;
        if (session && !session.lost && state.reusable && state.gpu === gpu) return session;
        await dropSession();
        state.session = await createSession({ gpu, timeoutMs, env, write: enabled.has("mutate") });
        Object.assign(state, { gpu, reusable: true, lostReason: null, idleNote: null });
        return state.session;
    }
    async function bridge(session, method, ...args) {
        const answer = await session.bridge(method, ...args);
        if (!answer.ok) throw bridgeError(answer, session);
        return answer;
    }
    /** An engine build without the bridge feature answers not-supported instead of "no such method". */
    async function needFeature(session, feature) {
        if (!features.has(session)) features.set(session, (await bridge(session, "features")).value);
        const have = features.get(session);
        if (!have.includes(feature)) throw fail("not-supported", `this engine build has no bridge feature "${feature}" (has: ${have.join(", ") || "none"}). Run npm run release:local in WebEngineTS, then reopen the scenario.`);
    }
    const checkRef = id => {
        if (REF.test(id) && !refs.has(id)) throw staleRef(id);
    };
    const pausedWait = () => fail("not-supported", "the loop is paused, so no frame would pass. Call resume, or wait_frames with pause: false; use step to run frames while paused.");
    const remember = list => list.forEach(ref => ref && refs.add(ref));
    const staleRef = ref => fail("not-found", `ref ${ref} is not in this session: the object was destroyed, or the ref comes from an earlier session. Call query or scene_tree again for current refs.`);
    /** Opens `src` in the (new or reused) session; the load result is returned, tool-level failures thrown. */
    async function open(src, gpu, { reportTimeout = false, withTests = false } = {}) {
        const target = resolveSrc(src, allowed);
        const session = await ensureSession(gpu);
        const load = await session.load(target, { withTests });
        refs.clear();
        state.paused = false;
        if (load.ok) return { session, load };
        if (load.code === "not-found" || load.code === "launch-failed" || load.code === "session-lost") throw fail(load.code, load.message);
        if (load.code === "timeout") {
            state.reusable = false;
            if (reportTimeout) return { session, load };
            const { phase, framesRun, reason, hint } = load;
            throw fail("timeout", load.message, { phase, framesRun, reason, hint });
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
                if (e.code === "build-failed" || e.code === "load-error") return { data: { status: "build-failed", message: e.message, ...(e.details?.diagnostics ? { diagnostics: e.details.diagnostics } : {}) } };
                throw e;
            }
        },

        async scenario_open({ src, gpu = false }) {
            const { session, load } = await open(src, gpu);
            if (load.code === "build-failed") return { data: { status: "build-failed", message: load.message, diagnostics: load.diagnostics ?? [] } };
            if (!load.ok) return { data: { status: "load-failed", code: load.code, message: load.message, ...(load.stack ? { stack: load.stack } : {}), ...(load.source ? { source: load.source } : {}) } };
            return { data: { status: "open", ...load.value, timings: { ...session.timings } } };
        },

        async scenario_run({ src, gpu, frames = 60, shots = [], detail = "compact" }) {
            const { session, load } = await open(src, gpu ?? (state.session ? state.gpu : false), { reportTimeout: true });
            clearShots();
            state.shotsDir = mkdtempSync(join(tmpdir(), "webengine-shots-"));
            const sorted = [...new Set(shots)].sort((a, b) => a - b);
            const report = await collectReport(session, load, { frames, shots: sorted, shotsDir: state.shotsDir, detail, name: scenarioName(src) });
            if (report.status === "timeout") state.reusable = false;
            const images = report.shots.map(file => ({ data: readFileSync(file), mimeType: MIME.png }));
            const summary = { status: report.status, errors: report.errors.length, logs: report.logs.length, shots: report.shots.length };
            return { data: report, images, summary };
        },

        async scene_tree({ depth, limit, cursor, format = "json", file }) {
            const session = await needSession();
            await needFeature(session, "ref");
            const answer = await bridge(session, "tree", depth === undefined ? {} : { depth });
            const rows = flatten(answer.value);
            const { page, offset, nextCursor, cursorReset } = pageRows(rows, cursor, limit ?? (file ? rows.length : 200));
            remember(page.map(r => r.ref));
            const meta = { total: rows.length, offset, count: page.length, ...(nextCursor ? { nextCursor } : {}), ...(cursorReset ? { cursorReset } : {}), ...(answer.truncated ? { truncated: true } : {}) };
            return format === "text" ? { text: treeText(page, meta), summary: meta } : { data: { ...meta, rows: page }, summary: meta };
        },

        async query({ with: withTypes, limit, fields, format = "json", file, ...rest }) {
            const session = await needSession();
            await needFeature(session, "query");
            const cap = fields ? QUERY_FIELDS_LIMIT : QUERY_MAX_LIMIT;
            const wanted = limit ?? (file ? QUERY_MAX_LIMIT : QUERY_DEFAULT_LIMIT);
            const answer = await bridge(session, "query", { ...rest, ...(withTypes ? { with: withTypes } : {}), limit: Math.min(wanted, cap) });
            const hits = answer.value;
            remember(hits.map(h => h.ref));
            if (fields) {
                for (const hit of hits) {
                    const got = await session.bridge("get", hit.ref);
                    hit.fields = got.ok ? pickFields(got.value, fields) : { error: got.message };
                    if (got.ok) remember([got.value.parent]);
                }
            }
            const meta = { count: hits.length, ...(answer.truncated ? { truncated: true } : {}), ...(fields && wanted > cap ? { limitCapped: cap } : {}) };
            return format === "text" ? { text: hitsText(hits, meta), summary: meta } : { data: { ...meta, hits }, summary: meta };
        },

        async inspect({ id }) {
            const session = await needSession();
            if (id === "@scenario") {
                await needFeature(session, "scenario");
                const answer = await bridge(session, "scenario");
                return { data: answer.truncated ? { ...answer.value, truncated: true } : answer.value };
            }
            const isRef = REF.test(id);
            if (isRef) {
                await needFeature(session, "ref");
                if (!refs.has(id)) throw staleRef(id);
            }
            const answer = await session.bridge("get", id);
            if (!answer.ok) throw isRef && answer.code === "not-found" ? staleRef(id) : bridgeError(answer, session);
            remember([answer.value.ref, answer.value.parent]);
            return { data: answer.value };
        },

        async logs({ sinceSeq, limit = Infinity, types, filter, includeStack = false, detail = "compact" }) {
            const value = (await bridge(await needSession(), "logs", sinceSeq)).value;
            if (!value?.entries) return { data: value, summary: {} };
            const needle = filter?.toLowerCase();
            const wanted = value.entries.filter(e => (!types || types.includes(e.level)) && (!needle || String(e.message).toLowerCase().includes(needle)));
            const { entries, truncated } = detail === "full"
                ? { entries: wanted.slice(-limit), truncated: Math.max(0, wanted.length - limit) }
                : compactLogs(wanted, limit, { keepStacks: includeStack });
            return { data: { ...value, entries, ...(truncated ? { truncated } : {}) }, summary: { entries: entries.length, nextSeq: value.nextSeq, ...(truncated ? { truncated } : {}) } };
        },

        async screenshot({ type = "png", camera, object, width, height }) {
            const session = await needSession();
            if (camera === undefined && object === undefined && width === undefined && height === undefined) {
                const buffer = await session.screenshot(type);
                return { data: { type, mimeType: MIME[type], bytes: buffer.length }, images: [{ data: buffer, mimeType: MIME[type] }] };
            }
            await needFeature(session, "capture2");
            if (object !== undefined) checkRef(object);
            const options = { type, ...(camera && { camera }), ...(object && { object }), ...(width && { width }), ...(height && { height }) };
            const { dataUrl, width: w, height: h } = (await bridge(session, "capture", options)).value;
            const buffer = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
            return { data: { type, mimeType: MIME[type], bytes: buffer.length, width: w, height: h }, images: [{ data: buffer, mimeType: MIME[type] }] };
        },

        async visible({ camera, limit, format = "json" }) {
            const session = await needSession();
            await needFeature(session, "visible");
            const answer = await bridge(session, "visible", { ...(camera && { camera }), ...(limit && { limit }) });
            const hits = answer.value;
            remember(hits.map(h => h.ref));
            const meta = { count: hits.length, ...(answer.truncated ? { truncated: true } : {}) };
            return format === "text" ? { text: visibleText(hits, meta), summary: meta } : { data: { ...meta, hits }, summary: meta };
        },

        async memory() {
            return { data: (await bridge(await needSession(), "memory")).value };
        },

        async wait_frames({ n, frames, pause, timeScale }) {
            const count = n ?? frames;
            const session = await needSession();
            if (pause !== undefined || timeScale !== undefined) await needFeature(session, "time");
            if (pause === false && state.paused) {
                await bridge(session, "resume");
                state.paused = false;
            }
            if (state.paused) throw pausedWait();
            if (timeScale !== undefined) await bridge(session, "timeScale", timeScale);
            await session.frames(count);
            if (pause === true) {
                await bridge(session, "pause");
                state.paused = true;
            }
            return { data: { waited: count, ...(timeScale === undefined ? {} : { timeScale }), ...(pause === true ? { paused: true } : {}) } };
        },

        async pause() {
            const session = await needSession();
            await needFeature(session, "time");
            const { value } = await bridge(session, "pause");
            state.paused = true;
            return { data: { paused: true, ...value } };
        },

        async resume() {
            const session = await needSession();
            await needFeature(session, "time");
            const { value } = await bridge(session, "resume");
            state.paused = false;
            return { data: { paused: false, ...value } };
        },

        async step({ n, frames, dt }) {
            const session = await needSession();
            await needFeature(session, "time");
            return { data: (await bridge(session, "step", n ?? frames, ...(dt === undefined ? [] : [dt]))).value };
        },

        async input({ events }) {
            const session = await needSession();
            await needFeature(session, "input");
            return { data: (await bridge(session, "input", events)).value };
        },

        async click({ id }) {
            const session = await needSession();
            await needFeature(session, "click");
            checkRef(id);
            return { data: (await bridge(session, "click", id)).value };
        },

        async scenario_test({ src, name, maxFrames, format = "json" }) {
            const { session, load } = await open(src, state.session ? state.gpu : false, { withTests: true });
            if (load.code === "build-failed") return { data: { status: "build-failed", message: load.message, diagnostics: load.diagnostics ?? [] } };
            if (!load.ok) return { data: { status: "load-failed", code: load.code, message: load.message, ...(load.stack ? { stack: load.stack } : {}), ...(load.source ? { source: load.source } : {}) } };
            await needFeature(session, "test");
            const listed = (await bridge(session, "tests")).value;
            if (name !== undefined && !listed.some(t => t.name === name)) {
                throw fail("not-found", `no test named "${name}"; ${listed.length ? `tests: ${listed.map(t => t.name).join(", ")}` : "the scenario has no tests"}`);
            }
            const wanted = name === undefined ? listed : listed.filter(t => t.name === name);
            const tests = [];
            for (const { name: testName } of wanted) {
                tests.push(testRow((await bridge(session, "runTest", testName, maxFrames === undefined ? {} : { maxFrames })).value));
            }
            const passed = tests.filter(t => t.status === "pass").length;
            const result = {
                status: passed === tests.length ? "pass" : "fail",
                passed,
                failed: tests.length - passed,
                tests,
                ...(listed.length === 0 ? { hint: "this scenario has no tests: add tests/*.ts files that call ScenarioTest.define (see WebEngineTS/docs/ai/scenario-guide.md, \"Tests for a scenario\")" } : {}),
            };
            const summary = { status: result.status, passed, failed: result.failed };
            return format === "text" ? { text: testsText(result), summary } : { data: result, summary };
        },

        async profile({ frames }) {
            const session = await needSession();
            await needFeature(session, "profile");
            return { data: (await bridge(session, "profile", frames)).value };
        },

        async mutate({ op, path, value, id, component, method, args, type }) {
            const session = await needSession();
            await needFeature(session, "write");
            const target = op === "set" ? path.slice(0, Math.max(0, path.indexOf("/"))) : id;
            if (target) checkRef(target);
            const answer = op === "set" ? await bridge(session, "set", path, value)
                : op === "call" ? await bridge(session, "call", id, component, method, args ?? [])
                    : await bridge(session, op === "add" ? "addComponent" : "removeComponent", id, type);
            const { diff, returned } = answer.value;
            return { data: { ...(diff ? { diff } : { returned: clip(returned) }), ...(answer.truncated ? { truncated: true } : {}) } };
        },

        async api_lookup({ query, limit = 10 }) {
            const file = apiJsonFile;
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
            state.idleNote = null;
            return { data: { closed: hadSession } };
        },
    };

    /** Anything thrown becomes one of the documented codes; only a defect in this code ends up as "internal". */
    async function toError(e) {
        // A timeout keeps its details; a killed session is reported lost by the next call.
        if (state.session && !(e instanceof AgentError && e.code === "timeout") && (state.session.lost || (!(e instanceof AgentError) && LOST.test(e?.message ?? "")))) {
            const lost = await markLost("the browser exited");
            return errorResult(lost.code, lost.message);
        }
        const mapped = asAgentError(e);
        if (mapped instanceof AgentError && ERROR_CODES.includes(mapped.code)) return errorResult(mapped.code, mapped.message, mapped.details);
        return errorResult("internal", `unexpected failure: ${e?.stack ?? e}`);
    }

    async function execute(name, args) {
        const schema = Object.hasOwn(SCHEMAS, name) ? SCHEMAS[name] : undefined;
        if (!schema) return errorResult("bad-input", `unknown tool "${name}"; tools: ${Object.keys(SCHEMAS).filter(isOn).join(", ")}`);
        if (!isOn(name)) return errorResult("not-found", `tool "${name}" is in the "${GROUP_OF[name]}" group, which is off: start webengine-mcp / wetools with --caps ${GROUP_OF[name]} (or WETOOLS_CAPS=${GROUP_OF[name]})`);
        const parsed = schema.safeParse(coerceArgs(args ?? {}, PROPERTIES[name]));
        if (!parsed.success) return errorResult("bad-input", parsed.error.issues.map(i => `${i.path.join(".") || "(input)"}: ${i.message}`).join("; "));
        try {
            const { file } = parsed.data;
            if (file !== undefined) output.check(file);
            const { data, text: body, images = [], summary = {} } = await handlers[name](parsed.data);
            const full = body ?? json(data);
            const first = file === undefined ? { type: "text", text: full } : text({ file: output.write(file, full), summary: { bytes: Buffer.byteLength(full), ...summary } });
            return { content: [first, ...images.map(i => ({ type: "image", data: i.data.toString("base64"), mimeType: i.mimeType }))] };
        } catch (e) {
            return toError(e);
        }
    }

    return {
        /** The engine's api.json; the AI docs (MCP resources) sit beside it. */
        apiJsonFile,
        tools: Object.keys(SCHEMAS).filter(isOn).map(name => {
            const { $schema, ...inputSchema } = z.toJSONSchema(SCHEMAS[name], { io: "input" });
            return { name, description: DESCRIPTIONS[name], inputSchema, needsSession: NEEDS_SESSION.has(name) };
        }),
        /** Calls run one at a time: there is one page. */
        call(name, args) {
            pending++;
            clearTimeout(idleTimer);
            const run = queue.then(() => execute(name, args));
            queue = run.then(() => {}, () => {}).then(() => { pending--; armIdle(); });
            return run;
        },
        /** Does not wait for the call queue: a call stuck in a hung page must not keep the browser alive. */
        async close() {
            clearTimeout(idleTimer);
            await dropSession();
        },
    };
}
