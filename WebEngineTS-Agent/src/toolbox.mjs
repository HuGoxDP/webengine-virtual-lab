// The tool set behind both `webengine-mcp` and `wetools`: validation, one live session, error codes.
// Callers see `tools` and `call(name, args)`; `call` never throws and answers an MCP CallToolResult.
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { lookupApi } from "./apidocs.mjs";
import { buildNote, checkGoldenName, comparePerf, DEFAULT_BASELINE, DEFAULT_FLOOR_MS, DEFAULT_MAX_DIFF_PERCENT, DEFAULT_PERF_FRAMES, DEFAULT_THRESHOLD, ffmpegLine, frameNames, goldenFiles, MAX_CAPTURE_FRAMES, parsePerfBaseline, percentOf, perfMetrics } from "./gates.mjs";
import { ACTION_KINDS, classifyLog, badPose, firstLine, isSpike, mulberry32, pickAction, scriptKeys } from "./explore.mjs";
import { gapDraft } from "./gap.mjs";
import { VIEWPORT } from "./host.mjs";
import { createOutputWriter } from "./output.mjs";
import { applyBaseline, liveFindings, MAX_SCANNED, openSource, parseBaseline, staticFindings } from "./lint.mjs";
import { insideAny, realRoots, resolveSrc } from "./paths.mjs";
import { advance, DEFAULT_EVERY, DEFAULT_SEED, firstDifference, FORMAT_VERSION, serializeRecording, MAX_RECORDING_BYTES, MAX_TRACKED, parseRecording, rowOf, TEST_DEFAULT_FRAMES, TEST_NAME, testSource } from "./recording.mjs";
import { compactLogs } from "./report.mjs";
import { createResources, DOC_NAMES } from "./resources.mjs";
import { collectReport, scenarioName } from "./run.mjs";
import { createSession as defaultCreateSession } from "./session.mjs";
import { AgentError, apiJsonPath as apiJsonFor, asAgentError, readSource } from "./source.mjs";
import { KEY_CODES, suggest, withSuggestion } from "./suggest.mjs";
import { visibilityChecks } from "./why.mjs";
import { flatten, hitsText, pageRows, pickFields, treeText, visibleText } from "./views.mjs";
import { summarizeZip } from "./zipinfo.mjs";

export const ERROR_CODES = ["no-session", "session-lost", "bad-input", "not-found", "timeout", "launch-failed", "not-supported"];
const LOST = /closed|disconnected|crash|has been terminated/i;
const MAX_SHOTS = 8;
const MIME = { png: "image/png", jpeg: "image/jpeg" };

const fail = (code, message, details) => new AgentError(code, message, { details });
/** A `bad-input` error: `message`, the closest valid name when there is one, and how to call the tool. */
export const badInput = (message, { suggest: suggestion, usage } = {}) => new AgentError("bad-input", `${withSuggestion(message, suggestion)}${usage ? `${/[?.]$/.test(withSuggestion(message, suggestion)) ? " " : ". "}Usage: ${usage}` : ""}`);
export { suggest };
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
const VISIBLE_DEFAULT_LIMIT = 100;
const VISIBLE_MAX_LIMIT = 1000;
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
const BATCH_MAX = 25;
export const BATCH_REFUSED = new Set(["batch", "session_close", "scenario_open", "scenario_run", "record", "replay", "perf_check", "explore"]);
const EXPLORE_DEFAULT_FRAMES = 600;
const EXPLORE_MAX_FRAMES = 20000;
const CHUNK_FRAMES = 10;
const SCAN_EVERY = 3;
const REPLAY_SCAN_FRAMES = CHUNK_FRAMES * SCAN_EVERY;
const EXPLORE_SCAN = 200;
const BUTTON_REFRESH = 20;
const MAX_FOUND = 5;
const CLICK_TYPES = ["Button", "Toggle", "Dropdown", "Slider"];
const CAMERA_SCAN = 32;
const PERF_WARMUP_FRAMES = 5;
const MAX_GOLDEN_BYTES = 32 * 1024 * 1024;
const RELATIVE_JSON = /^(?![\\/]|[a-z]:)(?!(?:.*[\\/])?\.\.(?:[\\/]|$))[^\0:]+\.json$/i;
/** Tools whose `file` is their own input or output, not the destination of the answer. */
const OWN_FILE = new Set(["record", "replay", "replay_to_test", "explore", "report_gap"]);
const RENDERER = /Renderer$/;
const MOVE_SCAN = 300;
const IMAGE_EXT = { png: /\.png$/i, jpeg: /\.jpe?g$/i };
const STEP_MAX = 10000;
const KEY_USAGE = "key is a KeyCode value such as \"Space\", \"KeyW\" or \"ArrowUp\"";
const KEY_SET = new Set(KEY_CODES);
const KEY = z.string().min(1).max(64).describe("a KeyCode value such as \"Space\" or \"KeyW\"").superRefine((key, ctx) => {
    if (!KEY_SET.has(key)) ctx.addIssue({ code: "custom", message: withSuggestion(`unknown key ${shown(key)}`, suggest(key, KEY_CODES)), params: { usage: KEY_USAGE } });
});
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
        limit: int(1, QUERY_MAX_LIMIT).optional().describe(`hits per page (default ${QUERY_DEFAULT_LIMIT}; ${QUERY_FIELDS_LIMIT} at most with fields)`),
        cursor: z.string().regex(REF, "cursor must be the nextCursor of an earlier page of this query").optional().describe("the nextCursor of the previous page of the same query"),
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
        file: FILE.describe("write the image to this .png (type png) or .jpg/.jpeg (type jpeg) file inside an allowed folder, relative to the first; the answer is {file, summary} and carries no image. An existing file is replaced only if these tools wrote it").optional(),
        camera: z.string().min(1).max(500).optional().describe("render this camera's view (a camera object's path or ref) instead of the page"),
        object: z.string().min(1).max(2000).optional().describe("crop the frame to this object (path or ref n42)"),
        width: int(1, MAX_SHOT_SIDE).optional().describe(`fit the image into this width, at most ${MAX_SHOT_SIDE} (default 512 with camera or object)`),
        height: int(1, MAX_SHOT_SIDE).optional().describe(`fit the image into this height, at most ${MAX_SHOT_SIDE} (default 512 with camera or object)`),
    }).refine(a => a.file === undefined || IMAGE_EXT[a.type ?? "png"].test(a.file), { message: "file must end in .png for type png, .jpg or .jpeg for type jpeg", path: ["file"] }),
    memory: z.strictObject({ file: FILE.optional() }),
    visible: z.strictObject({
        camera: z.string().min(1).max(500).optional().describe("camera object path or ref (default: the main camera)"),
        limit: int(1, 1000).optional().describe("objects per page, nearest first (default 100)"),
        cursor: z.string().regex(REF, "cursor must be the nextCursor of an earlier page of this view").optional().describe("the nextCursor of the previous page of the same view"),
        format: z.enum(["json", "text"]).optional().describe("json (default) or text: one line per object"),
        file: FILE.optional(),
        why: z.string().min(1).max(2000).optional().describe("explain why this object (path or ref) is not seen: an ordered checklist with the first failing check; exclusive with camera, limit, cursor, format and file"),
    }).refine(a => a.why === undefined || ["camera", "limit", "cursor", "format", "file"].every(k => a[k] === undefined), { message: "why cannot be combined with camera, limit, cursor, format or file", path: ["why"] }),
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
    seed: z.strictObject({ value: z.number({ error: i => `expected an integer, got ${shown(i.input)}` }).int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).describe("seed for Random; the sequence then repeats. A scenario_open resets it") }),
    input: z.strictObject({ events: z.array(INPUT_EVENT).min(1).max(1000).describe("applied at the start of the next frame, in order") }),
    click: z.strictObject({ id: z.string().min(1).max(2000).describe("UI element: hierarchy path or ref (n42)") }),
    record: z.strictObject({
        action: z.enum(["start", "stop"]).describe("start: reopen the scenario seeded and paused at frame 0 (replaces the session) and log input, step and click; stop: write the recording"),
        src: z.string().describe(`start: ${SRC}; default: the open session's source`).optional(),
        file: z.string().min(1).max(4096).optional().describe("the recording's .json file inside an allowed folder, relative to the first (start or stop; default recording.json). An existing file is replaced only if these tools wrote it"),
        seed: z.number({ error: i => `expected an integer, got ${shown(i.input)}` }).int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).optional().describe(`start: seed for Random, applied before the scenario loads (default ${DEFAULT_SEED})`),
        checkpointEvery: int(1, 10000).optional().describe(`start: frames between checkpoints (default ${DEFAULT_EVERY})`),
        paths: z.array(z.string().min(1).max(2000)).min(1).max(MAX_TRACKED).optional().describe(`start: hierarchy paths (not refs) to check at every checkpoint, at most ${MAX_TRACKED} (default: the renderer objects that moved, appeared or were switched on or off; pass paths when state changes without movement)`),
    }).refine(a => a.action === "start" || ["src", "seed", "checkpointEvery", "paths"].every(k => a[k] === undefined), { message: "stop takes only file", path: ["action"] }),
    replay: z.strictObject({ src: z.string().describe(SRC), file: z.string().min(1).max(4096).describe("a recording written by record stop, inside an allowed folder") }),
    replay_to_test: z.strictObject({
        src: z.string().describe("scenario folder (the test is written into its tests/ folder; a ZIP or URL is bad-input)"),
        file: z.string().min(1).max(4096).describe("a recording written by record stop, inside an allowed folder"),
        name: z.string().describe("the test's name and file name tests/<name>.ts: letters, digits, - and _, at most 64"),
    }),
    scenario_test: z.strictObject({
        src: z.string().describe(SRC),
        name: z.string().min(1).max(500).optional().describe("run only the test with this name (default: every test of the scenario)"),
        names: z.array(z.string().min(1).max(500)).min(1).max(100).optional().describe("run only the tests with these names (not together with name)"),
        include: z.enum(["all", "failing"]).optional().describe("all (default) or failing: list only the tests that did not pass (the counts still cover the whole run)"),
        maxFrames: int(1, STEP_MAX).optional().describe("frames one test may run before it ends as timeout (default 3600)"),
        format: z.enum(["json", "text"]).optional().describe("json (default) or text: one line per test"),
    }).refine(a => a.name === undefined || a.names === undefined, { message: "give name or names, not both", path: ["names"] }),
    scenario_lint: z.strictObject({
        src: z.string().describe(SRC),
        baseline: z.string().min(1).max(4096).optional().describe("a JSON file inside an allowed folder: a list of {rule, file?, path?}; matching findings are suppressed"),
        live: bool().optional().describe("also run the scenario and check the live scene (replaces the open session)"),
        frames: int(1, 600).optional().describe("live: frames to run before checking (default 5)"),
    }),
    profile: z.strictObject({ frames: int(1, 600).describe("frames to measure on the running scenario"), file: FILE.optional() }),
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
    get_guide: z.strictObject({ topic: z.enum(DOC_NAMES).describe(`which guide: ${DOC_NAMES.join(", ")}`), file: FILE.optional() }),
    report_gap: z.strictObject({
        title: z.string().min(1).max(200).describe("one line: what the engine cannot do"),
        found: z.string().min(1).max(500).describe("where it was found, e.g. \"ScenarioCreator, engine 0.1.0-local.1\""),
        evidence: z.string().min(1).max(8000).describe("a file, a line, a measurement: what shows it"),
        workaround: z.string().min(1).max(4000).optional().describe("what the consumer does instead"),
        file: z.string().min(1).max(4096).describe("the draft's .md file inside an allowed folder, relative to the first; an existing file is replaced only if these tools wrote it"),
    }),
    batch: z.strictObject({
        calls: z.array(z.strictObject({ tool: z.string().min(1).max(100), args: z.record(z.string(), z.unknown()).optional() })).min(1).max(BATCH_MAX).describe(`up to ${BATCH_MAX} {tool, args} calls, run in order on the one session`),
        stopOnError: bool().optional().describe("stop after the first failing call (default: run them all)"),
    }),
    screenshot_compare: z.strictObject({
        name: z.string().min(1).max(64).describe("the golden's name and file name tests/__golden__/<name>.png: letters, digits, - and _, at most 64"),
        camera: z.string().min(1).max(500).optional().describe("compare this camera's view instead of the whole frame"),
        object: z.string().min(1).max(2000).optional().describe("compare the frame cropped to this object (path or ref n42)"),
        threshold: z.number({ error: i => `expected a number 0..1, got ${shown(i.input)}` }).min(0).max(1).optional().describe(`colour distance at which a pixel counts as different, 0..1 (default ${DEFAULT_THRESHOLD})`),
        maxDiffPercent: z.number({ error: i => `expected a number 0..100, got ${shown(i.input)}` }).min(0).max(100).optional().describe(`percent of pixels that may differ before the check fails (default ${DEFAULT_MAX_DIFF_PERCENT})`),
        update: bool().optional().describe("true: write the current frame as the golden (and its sidecar) instead of comparing"),
    }),
    explore: z.strictObject({
        src: z.string().describe(SRC),
        seed: z.number({ error: i => `expected an integer, got ${shown(i.input)}` }).int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).optional().describe(`seed for Random and for the choice of actions (default ${DEFAULT_SEED}); the same seed and options give the same run`),
        frames: int(1, EXPLORE_MAX_FRAMES).optional().describe(`frames to run, at most ${EXPLORE_MAX_FRAMES} (default ${EXPLORE_DEFAULT_FRAMES})`),
        actions: z.array(z.enum(ACTION_KINDS)).min(1).max(ACTION_KINDS.length).optional().describe("which random actions to use: key (keys the scripts mention), click (buttons, toggles, dropdowns, sliders), pointer (moves); default all"),
        out: z.string().min(1).max(4096).optional().describe("folder for the replay files, inside an allowed folder, relative to the first (default explore); a file is replaced only if these tools wrote it"),
        spikeFactor: z.number({ error: i => `expected a number 1.1..1000, got ${shown(i.input)}` }).min(1.1).max(1000).optional().describe("also report a spike when a chunk's frame time is above this many times the median (off by default: wall-clock time is noisy)"),
    }),
    perf_check: z.strictObject({
        src: z.string().describe("scenario folder (the baseline lives in it; a ZIP or URL is bad-input); a relative path starts at the first allowed root"),
        frames: int(1, 600).optional().describe(`frames to measure (default: the baseline's, else ${DEFAULT_PERF_FRAMES})`),
        baseline: z.string().min(1).max(4096).optional().describe(`baseline .json file inside the scenario folder (default ${DEFAULT_BASELINE})`),
        update: bool().optional().describe("true: write the measured numbers as the baseline instead of comparing"),
        tolerancePercent: z.number({ error: i => `expected a number 0..1000, got ${shown(i.input)}` }).min(0).max(1000).optional().describe("percent the mean and p95 frame time may rise over the baseline (default 25)"),
        floorMs: z.number({ error: i => `expected a number 0..1000, got ${shown(i.input)}` }).min(0).max(1000).optional().describe(`noise floor: a frame time also passes when it rose by at most this many ms (default ${DEFAULT_FLOOR_MS})`),
    }),
    capture_frames: z.strictObject({
        every: int(1, 600).describe("frames to step before each capture"),
        count: int(1, MAX_CAPTURE_FRAMES).describe(`pictures to take, at most ${MAX_CAPTURE_FRAMES}`),
        dir: z.string().min(1).max(4096).describe("folder for frame-0001.png and so on, inside an allowed folder, relative to the first; the files must not exist yet"),
    }),
    session_close: z.strictObject({}),
};

const JSON_SCHEMAS = Object.fromEntries(Object.entries(SCHEMAS).map(([name, schema]) => [name, z.toJSONSchema(schema, { io: "input" })]));
const PROPERTIES = Object.fromEntries(Object.entries(JSON_SCHEMAS).map(([name, schema]) => [name, schema.properties ?? {}]));
/** `query {name?, match?, ...}`: the call shape the "did you mean" answers print, derived from the schema so it cannot drift. */
const USAGES = Object.fromEntries(Object.entries(JSON_SCHEMAS).map(([name, { properties = {}, required = [] }]) => [name, `${name} {${Object.keys(properties).map(k => (required.includes(k) ? k : `${k}?`)).join(", ")}}`]));

const DESCRIPTIONS = {
    scenario_build: "Pack a scenario folder into a ZIP and report whether it compiles, without running it. Returns entries, script names and the manifest summary, or status build-failed with the compiler's `diagnostics` ({file, line, col, code, message}).",
    scenario_open: "Open a scenario in a live browser session, replacing any open one. Use scene_tree, inspect, logs, screenshot, memory and wait_frames on it afterwards. A scenario that throws while loading comes back as status load-failed (with stack), a folder that does not compile as build-failed (with diagnostics); the session stays open so logs can be read.",
    scenario_run: "One-shot run: open the scenario, run `frames` frames, return the JSON report, compact by default (detail \"full\" restores every stack, log and tree node; status ok|error|timeout, errors, logs, tree, memory, shots). Screenshots requested with `shots` are returned as images. The session stays open afterwards. `file` saves the report and answers {file, summary}.\nUse when: you want a one-shot check of a scenario: does it load, what does it log, what does it look like.\nNot when: you will read or step the scene afterwards (scenario_open) or only need to know whether it compiles (scenario_build).",
    scene_tree: "List the scene as flat rows in pre-order (id is the path, ref the stable address n42; depth gives the nesting). Pages of `limit` rows; pass nextCursor (a ref) back as cursor; a cursor whose object is gone restarts at the top with cursorReset. format \"text\" is a third of the size; `file` saves everything. Example: {\"format\":\"text\",\"depth\":2}.\nUse when: you need the hierarchy itself or want to browse it level by level.\nNot when: you look for one object or component type (query) or need one object's fields (inspect).",
    query: "Find objects without dumping the tree: by name (exact, prefix or contains), components they have (with) or lack (without) and active flag. Returns {count, nextCursor?, truncated?, hits:[{ref, path, name, components}]} in pages of `limit`; pass nextCursor back as cursor (a cursor of another query is bad-input); pass a ref to inspect. `fields` adds keys of the inspect result per hit (world.position, parent). `file` saves everything. Example: {\"with\":[\"LineRenderer\"],\"format\":\"text\"}.\nUse when: you look for objects by name, component type or active flag.\nNot when: you need the whole hierarchy (scene_tree) or the data of one known object (inspect).",
    inspect: "Read one object by hierarchy path or ref (n42): components and fields plus ref, parent, activeInHierarchy and world pose. id \"@scenario\" reads the running scenario's own fields. A ref from before a restart or of a destroyed object is not-found: query again. Example: {\"id\":\"n42\"}.",
    logs: "Captured console output and uncaught errors of the scenario: {entries, nextSeq, dropped}. Compact by default (stack only on errors, repeats folded into count); narrow with types, filter, limit; pass sinceSeq=nextSeq to read only new entries; `file` saves the answer. Example: {\"types\":[\"error\"],\"limit\":20}.",
    screenshot: "Screenshot of the page as an image (png by default). With `camera`, `object`, `width` or `height` it renders that camera or crops that object from the frame, fitted into width x height (default 512, at most 2048): a small picture of one thing. `file` writes the image to a .png/.jpg file and answers its path without the image.",
    memory: "Engine memory report: objects, textures, geometry, renderer counters. `file` saves it.",
    visible: "Objects with a renderer that a camera (default main) sees, nearest first, with screen boxes in canvas pixels: {count, nextCursor?, truncated?, hits:[{ref, path, rect:{x,y,w,h}, depth}]} in pages of `limit`; pass nextCursor back as cursor (a cursor that is no longer visible is bad-input). format \"text\" gives one line per object; `file` saves every hit. `why` (a path or ref) instead answers {ref, path, checks:[{id, ok, detail}], firstFailing?, unchecked?}: inactive-self, inactive-parent, zero-scale, renderer-disabled, layer-culled (the layer is excluded by every active camera's cullingMask), transparent (every material has opacity 0), then outside-frustum (inferred); on an engine build without the bridge feature render-state the middle three are listed in `unchecked`, not guessed.\nUse when: you need what a camera sees, with screen boxes to click or crop.\nNot when: you need the whole hierarchy (scene_tree).",
    wait_frames: "Let n engine frames pass (1..600; `frames` is an alias, give exactly one), then answer. Use it between a change in the scene and the next read. `timeScale` sets Time.timeScale first; `pause: true` pauses the loop afterwards, `pause: false` resumes a paused loop first (waiting on a paused loop is refused).",
    pause: "Pause the engine loop (control group). Frames then only run through `step` and `click`; `wait_frames` is refused until `resume`. Repeating it is harmless. Answers {paused, frame}.",
    resume: "Resume the wall-clock loop after `pause` (control group). Answers {paused, frame}.",
    step: "While paused, run n whole frames (0..10000) of `dt` seconds each (default the fixed timestep), rendering each; deterministic (control group). Answers {frame, ran, error?}: a frame that threw ends the batch and is in `error`. Example: {\"n\":1}.",
    input: "Queue synthetic keyboard, pointer and wheel events, applied at the start of the next frame, also under pause + step (control group). Keys are KeyCode values (\"Space\", \"KeyW\"), x/y are canvas pixels, wheel dy is in notches (up positive). Example: {\"events\":[{\"type\":\"keydown\",\"key\":\"Space\"}]}.",
    seed: "Seed Random on the open scenario (control group): the sequence then repeats, so two runs with the same seed and the same input match. Answers {seed}. Call it after scenario_open and before anything random happens; a scenario_open resets it. Example: {\"value\":42}.",
    record: "Record a play session to a file, then replay it (control group). start REPLACES the open session: it reopens the scenario (src, default the open one) with Random seeded before it loads and the loop paused at frame 0, so Awake/Start randomness and wall-clock frames cannot differ, and snapshots every renderer object's pose. While recording, input, step and click are logged with frame indexes, and every checkpointEvery frames (default 30) plus at stop the world pose of up to 20 paths (given, or the renderer objects that moved) is stored; resume, wait_frames pause:false, seed and mutate are refused. stop writes the JSON file. Answers {recording, ...} / {file, frames, events, checkpoints, warnings?}: stop warns when it stored 0 checkpoints (a replay would check nothing). Each call of a CLI is its own process, so start, the actions and stop must share one session (wetools batch). Math.random is not seeded. Example: {\"action\":\"start\",\"src\":\"clicker\",\"file\":\"run1.json\"}.",
    replay: "Replay a recording (control group): reopens src with the recorded seed, paused at frame 0, re-applies the events at their frames under step and compares every checkpoint exactly. Answers {status:\"pass\", frames} or {status:\"diverged\", frames, firstDivergence:{f, path, field, expected, actual}}; a file saved by explore carries expect {kind, message} and the answer adds reproduced true|false (the same finding was seen again; spike findings are never reproduced); warnings name a bundle build that differs from the recording's. A recording of another scenario, or of another schema version, is bad-input. Replaces the open session. Example: {\"src\":\"clicker\",\"file\":\"run1.json\"}.",
    replay_to_test: "Turn a recording into tests/<name>.ts of a scenario folder (control group): the events become t.press, t.frames and t.click, every checkpoint a t.expect on the object's pose. Needs no browser. Answers {file, frames}. A ZIP or URL src, a name with path characters, a recording of another scenario or an existing file is bad-input; a recording with a step dt other than the default, pointer or wheel input, or a key held across other input is not-supported. Run the test alone: scenario_test {names:[name]}.",
    click: "Click a UI element by path or ref through the real event system (control group): pointer move and down, one frame, up, one frame. The loop must be paused. Answers {clicked, reason?, at}; clicked false with reason inactive|not-interactable|covered|not-ui is a refusal (a path or ref that names no object is a not-found error; replay reports it as actual not-found), not an error. Example: {\"id\":\"HUD/Panel/Grow Button\"}.",
    scenario_lint: "Find problems in a scenario before it ships (test group): {findings:[{rule, severity: error|warn, file?, path?, message, fix}], suppressed}. Static rules read a folder or ZIP without running it: meta-type, meta-unknown-key, entry-missing, tests-missing, script-unused, asset-missing (a ZIP without manifest.json is a not-found finding). With live: true the scenario runs `frames` frames and the scene is checked: dup-sibling, bad-scale, no-camera, no-light, missing-component, texture-budget, drawcall-budget; a scenario that fails to load gives the static findings plus live:{status:\"load-failed\"}. `baseline` suppresses known findings. Replaces the open session when live.\nUse when: before a run or a release, or to see what is wrong with a scene.\nNot when: you need a test result (scenario_test) or why one object is not drawn (visible with why).",
    scenario_test: "Run the scenario's own tests (tests/*.ts, ScenarioTest.define; test group). Opens the scenario (a folder is packed with its tests/), runs each test or the one `name` on the paused loop, and answers {status: pass|fail, passed, failed, tests:[{name, status: pass|fail|error|timeout, frames, ms, failure?:{message, expected?, actual?, source?:{file,line,col}}}]}; `source` is the tests/<File>.ts line of the failed expectation. Tests run in order on one loaded scenario, so a test sees what the earlier ones left. No tests/ gives an empty list and a hint; a test file that does not compile is status build-failed with `diagnostics`. format \"text\" gives one line per test. `include: \"failing\"` lists only the tests that did not pass; `names` runs several. Replaces the open session.",
    profile: "Measure the running scenario for `frames` frames (profile group): {frames, frameMs:{mean,p95}, phases, top:[{name,ms,calls}], drawCalls, triangles, heapMb}, a few hundred bytes. `top` names the costliest script callbacks and Profiler regions. Pauses the loop for the run and restores it. `file` saves the answer.\nUse when: frames are slow or uneven and you need numbers.\nNot when: you need memory counters (memory) or the value of one field (inspect).",
    mutate: "Change the live scene (mutate group, off unless started with --caps mutate). op set {path, value}: write a field; op call {id, component, method, args?}: call a public method of a script of the scenario; op add / remove {id, type}: add or remove a component. Answers {diff:{path,before,after}} (before undoes it) or, for call, {returned}. Engine components and `_` methods are refused. Example: {\"op\":\"set\",\"path\":\"Lamp/PointLight.intensity\",\"value\":4}.",
    api_lookup: "Search the engine API reference (docs/ai/api.json): classes, methods, properties, enums. No hits gives an empty results list.",
    get_guide: `Read an AI guide as text, the same text as the MCP resource webengine://docs/<topic>, for clients without resources. Topics: ${DOC_NAMES.join(", ")}. \`file\` saves it.`,
    report_gap: "Draft an engine gap entry as a markdown file: the row for the Open table of ENGINE-GAPS.md and the detail entry (found in, evidence, what the consumer does instead). It never edits ENGINE-GAPS.md; you review the draft and add it. `file` is a .md path inside an allowed folder (an existing file is replaced only if these tools wrote it). The engine build comes from the open session when there is one. Answers {file}. Example: {\"title\":\"Slider has no step\",\"found\":\"ScenarioCreator\",\"evidence\":\"Slider.ts has no step field\",\"file\":\"gap-slider.md\"}.",
    batch: `Run up to ${BATCH_MAX} tool calls in order on the one session and answer {results:[{tool, ok, result?|error?}]}: one round trip for several reads. A failing call is its own row; stopOnError ends the batch there. A tool of a group that is off is a not-found row. Refuses ${[...BATCH_REFUSED].join(", ")} inside it. Example: {"calls":[{"tool":"query","args":{"name":"Cube"}},{"tool":"memory"}]}.`,
    screenshot_compare: "Gate the open scene against a golden image (test group): captures the frame (or `camera` / `object`) and compares it in the page with tests/__golden__/<name>.png of the scenario folder, per pixel like pixelmatch (`threshold` 0.1, anti-aliasing tolerated, budget `maxDiffPercent` 0.1). Answers {status: pass|fail, diffPixels, diffPercent, files?:{actual, diff}, note?}; a failure writes <name>.actual.png and <name>.diff.png beside the golden. `update: true` writes the golden and a sidecar .json (build, renderer, size). No golden is not-found; a ZIP source is bad-input; a golden of another size fails with both sizes; one all-black capture is retried once. Pause and step first so the frame is the same every run.\nUse when: a change must not alter how the scene looks.\nNot when: you only want to look at the frame (screenshot).",
    explore: "Look for bugs by playing a scenario at random (test group): reopens `src` seeded and paused (replaces the open session) and runs `frames` frames (default 600) in chunks of 10, each with one random action: a key the scenario's scripts mention, a click on a button/toggle/dropdown/slider, or a pointer move (`actions` picks the kinds). After each chunk it checks new exception and error log entries and page errors, a NaN or runaway (beyond 1e6) position, live-lint errors, and with `spikeFactor` a frame-time spike. The first finding ends the run and is saved as a replay file under `out` (default explore/), ready for `replay`. Answers {runs, frames, findings:[{kind: exception|console-error|nan|runaway|lint|spike, frame, message, path?, replay}]}; a scenario that fails to load answers status load-failed. A replay holding pointer moves cannot become a test (replay_to_test). One run per call; the same seed and options give the same run. Example: {\"src\":\"clicker\",\"frames\":300,\"seed\":7}.",
    perf_check: "Gate a scenario against a performance baseline (profile group): opens the scenario folder `src` (replaces the open session), runs a few warm-up frames, measures `frames` with profile and memory and compares with tests/perf.baseline.json. Answers {status: pass|fail, metrics:[{name, baseline, actual, ok}], failed?, note?}: drawCalls, triangles and textures must match exactly, vramMb within 1 %, meanMs and p95Ms pass when they rose by at most tolerancePercent (default 25) OR by at most floorMs (default 2 ms, the noise floor of a small scene). A call takes 10-60 s (browser start plus the frames; default 300 for a new baseline). `update: true` writes the baseline {build, frames, meanMs, p95Ms, drawCalls, triangles, textures, vramMb}. No baseline is not-found; a ZIP source is bad-input. Times depend on the machine: keep the baseline from the machine that checks it.",
    capture_frames: "Capture numbered PNG frames of the paused scene (control group): `count` times it steps `every` frames and writes frame-0001.png and so on into `dir`, so the loop advances by every x count. Answers {dir, files, frame, ffmpeg}: `ffmpeg` is a command line that turns them into a video (not run). The loop must be paused (call pause); count above 300 is bad-input; `dir` must be inside an allowed folder and the files new. Refused while recording.",
    session_close: "Close the browser session and free its resources.",
};

/** Tool groups: `core` is always on, the others only when named in `caps`. */
export const GROUPS = {
    core: ["scenario_build", "scenario_open", "scenario_run", "scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "api_lookup", "get_guide", "report_gap", "batch", "session_close"],
    control: ["pause", "resume", "step", "seed", "input", "click", "record", "replay", "replay_to_test", "capture_frames"],
    test: ["scenario_test", "scenario_lint", "screenshot_compare", "explore"],
    profile: ["profile", "perf_check"],
    mutate: ["mutate"],
};
/** MCP annotations: [title, readOnlyHint, destructiveHint, idempotentHint]. Destructive = replaces or closes the session, or changes the scene. */
export const ANNOTATION_ROWS = {
    scenario_build: ["Build a scenario", true, false, true],
    scenario_open: ["Open a scenario", false, true, true],
    scenario_run: ["Run a scenario once", false, true, false],
    scene_tree: ["Scene tree", true, false, true],
    query: ["Find objects", true, false, true],
    inspect: ["Inspect an object", true, false, true],
    logs: ["Read logs", true, false, true],
    screenshot: ["Screenshot", true, false, true],
    memory: ["Memory report", true, false, true],
    visible: ["Visible objects", true, false, true],
    wait_frames: ["Wait frames", false, false, false],
    api_lookup: ["API lookup", true, false, true],
    get_guide: ["Read a guide", true, false, true],
    batch: ["Batch of calls", false, true, false],
    pause: ["Pause the loop", false, false, true],
    resume: ["Resume the loop", false, false, true],
    step: ["Step frames", false, false, false],
    seed: ["Seed Random", false, false, true],
    input: ["Inject input", false, false, false],
    click: ["Click a UI element", false, false, false],
    record: ["Record a session", false, true, false],
    replay: ["Replay a recording", false, true, true],
    replay_to_test: ["Recording to test", false, false, true],
    explore: ["Explore for bugs", false, true, false],
    report_gap: ["Draft an engine gap", false, false, false],
    scenario_test: ["Run scenario tests", false, true, true],
    scenario_lint: ["Lint a scenario", false, true, true],
    profile: ["Profile frames", false, false, true],
    screenshot_compare: ["Compare with a golden image", false, true, true],
    perf_check: ["Check performance", false, true, true],
    capture_frames: ["Capture frames", false, false, false],
    mutate: ["Change the live scene", false, true, false],
    session_close: ["Close the session", false, true, true],
};
const ANNOTATIONS = Object.fromEntries(Object.entries(ANNOTATION_ROWS).map(([name, [title, readOnlyHint, destructiveHint, idempotentHint]]) => [name, { title, readOnlyHint, destructiveHint, idempotentHint }]));
const GROUP_OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([group, names]) => names.map(name => [name, group])));
const NEEDS_SESSION = new Set(["scene_tree", "query", "inspect", "logs", "screenshot", "memory", "visible", "wait_frames", "pause", "resume", "step", "seed", "input", "click", "profile", "mutate", "session_close", "screenshot_compare", "capture_frames"]);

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

/** The scenario_open style answer for a load that did not succeed; null when it did. */
const loadFailure = load => {
    if (load.ok) return null;
    if (load.code === "build-failed") return { status: "build-failed", message: load.message, diagnostics: load.diagnostics ?? [] };
    return { status: "load-failed", code: load.code, message: load.message, ...(load.stack ? { stack: load.stack } : {}), ...(load.source ? { source: load.source } : {}) };
};

/** The names a scenario folder goes by: its meta file's id and name, and the folder name. Empty when it has no readable meta file. */
function scenarioIds(dir) {
    try {
        const meta = JSON.parse(readFileSync(join(dir, "scenario.meta.json"), "utf8"));
        return [meta.name, meta.id, basename(dir)].filter(v => typeof v === "string" && v);
    } catch {
        return [];
    }
}

const json = value => JSON.stringify(value, null, 2);
const text = value => ({ type: "text", text: json(value) });
const errorResult = (code, message, details) => ({ isError: true, content: [text({ code, message, ...details })] });

const toResult = error => errorResult(error.code, error.message, error.details);

/** One answer as a batch row holds it: parsed JSON, or the plain text of a text-format answer or a guide. */
function rowValue(body, tool, args) {
    if (tool === "get_guide" || args?.format === "text") return body;
    try {
        return JSON.parse(body);
    } catch {
        return body;
    }
}

const at = (value, path) => path.reduce((o, k) => (o !== null && typeof o === "object" ? o[k] : undefined), value);

/** Zod's issues for a bad call as one `bad-input`: a misspelled argument, enum value or key gets the closest valid name and the call shape. */
function explain(name, issues, args) {
    const usages = new Set();
    const lines = issues.flatMap(issue => {
        const where = issue.path.join(".");
        const prefix = where ? `${where}: ` : "";
        if (issue.code === "unrecognized_keys") {
            usages.add(USAGES[name]);
            const known = issue.path.length ? [] : Object.keys(PROPERTIES[name]);
            return issue.keys.map(key => `${prefix}${withSuggestion(`unknown argument ${shown(key)}`, suggest(key, known))}`);
        }
        const options = issue.code === "invalid_value" ? issue.values : issue.code === "invalid_union" && issue.discriminator ? issue.options : null;
        if (options?.every(o => typeof o === "string")) {
            usages.add(USAGES[name]);
            const given = at(args, issue.path);
            return [`${prefix}${withSuggestion(`invalid value ${shown(given)}; expected one of ${options.map(shown).join(", ")}`, suggest(given, options))}`];
        }
        if (issue.params?.usage) usages.add(issue.params.usage);
        return [`${prefix || "(input): "}${issue.message}`];
    });
    return badInput(lines.join("; "), { usage: [...usages].join(" | ") });
}

/** The JSON text a successful call prints; the same string on both surfaces. */
export const resultText = result => result.content[0].text;

/**
 * @param {{ roots: string[], timeoutMs?: number, env?: NodeJS.ProcessEnv, createSession?: Function, apiJsonPath?: string, caps?: string[] }} options
 *   `roots` are the folders `src` may point into (relative `src` starts at the first); `caps` names the tool groups on besides core.
 * @throws {Error} for an unknown cap
 */
export function createToolbox({ roots, timeoutMs = 60000, env = process.env, createSession = defaultCreateSession, apiJsonPath, idleMs, caps = ["core"] } = {}) {
    const enabled = resolveCaps(caps);
    const apiJsonFile = apiJsonPath ?? apiJsonFor(env);
    const isOn = name => enabled.has(GROUP_OF[name]);
    idleMs ??= env.WETOOLS_IDLE_MS === undefined ? DEFAULT_IDLE_MS : Number(env.WETOOLS_IDLE_MS);
    const allowed = realRoots(roots ?? []);
    const output = createOutputWriter(allowed);
    const features = new WeakMap();
    const refs = new Set();
    const state = { session: null, gpu: false, reusable: true, lostReason: null, shotsDir: null, idleNote: null, paused: false, recording: null, src: null };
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
        state.recording = null;
        state.src = null;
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
    async function featuresOf(session) {
        if (!features.has(session)) features.set(session, (await bridge(session, "features")).value);
        return features.get(session);
    }
    const hasFeature = async (session, feature) => (await featuresOf(session)).includes(feature);
    async function needFeature(session, feature) {
        const have = await featuresOf(session);
        if (!have.includes(feature)) throw fail("not-supported", `this engine build has no bridge feature "${feature}" (has: ${have.join(", ") || "none"}). Run npm run release:local in WebEngineTS, then reopen the scenario.`);
    }
    const checkRef = id => {
        if (REF.test(id) && !refs.has(id)) throw staleRef(id);
    };
    const pausedWait = () => fail("not-supported", "the loop is paused, so no frame would pass. Call resume, or wait_frames with pause: false; use step to run frames while paused.");
    const remember = list => list.forEach(ref => ref && refs.add(ref));
    const staleRef = ref => fail("not-found", `ref ${ref} is not in this session: the object was destroyed, or the ref comes from an earlier session. Call query or scene_tree again for current refs.`);
    /** Opens `src` in the (new or reused) session; the load result is returned, tool-level failures thrown. */
    async function open(src, gpu, { reportTimeout = false, withTests = false, seed, paused = false } = {}) {
        const target = resolveSrc(src, allowed);
        const session = await ensureSession(gpu);
        state.recording = null;
        const load = await session.load(target, { withTests, ...(seed === undefined ? {} : { seed }), ...(paused ? { paused } : {}) });
        refs.clear();
        state.paused = false;
        if (load.ok) {
            state.src = target;
            state.paused = paused;
            return { session, load };
        }
        if (load.code === "not-found" || load.code === "launch-failed" || load.code === "session-lost") throw fail(load.code, load.message);
        if (load.code === "timeout") {
            state.reusable = false;
            if (reportTimeout) return { session, load };
            const { phase, framesRun, reason, hint } = load;
            throw fail("timeout", load.message, { phase, framesRun, reason, hint });
        }
        return { session, load };
    }

    /** The text of a file inside an allowed folder (`what` names it in the errors). */
    function readAllowed(file, what, maxBytes = Infinity) {
        const lexical = resolve(allowed.real[0], file);
        if (!insideAny(allowed.lexical, lexical)) throw badInput(`${what} is outside the allowed folders (${allowed.real.join(", ")})`);
        let real;
        try {
            real = realpathSync.native(lexical);
        } catch {
            throw fail("not-found", `no such ${what} file: ${lexical}`);
        }
        if (!insideAny(allowed.real, real) || !statSync(real).isFile()) throw badInput(`${what} must be a file inside an allowed folder`);
        if (statSync(real).size > maxBytes) throw badInput(`the ${what} file is larger than ${maxBytes} bytes`);
        return readFileSync(real, "utf8");
    }

    /** The baseline file's entries; it must sit inside an allowed folder. */
    function readBaseline(file) {
        const content = readAllowed(file, "baseline");
        try {
            return parseBaseline(content);
        } catch (e) {
            throw badInput(e.message);
        }
    }

    /** Live lint data from the running scene, plus every scanned object's world pose; `cap` limits the objects read, `memory: false` skips the memory report. */
    async function liveScan(session, { cap = MAX_SCANNED, memory = true } = {}) {
        const rows = [];
        const walkTree = (nodes, parent) => nodes.forEach(n => {
            rows.push({ id: n.id, name: n.name, parent, components: n.components ?? [] });
            walkTree(n.children ?? [], n.id);
        });
        const tree = await bridge(session, "tree", {});
        walkTree(tree.value, null);
        const scales = {};
        const worlds = {};
        for (const r of rows.slice(0, cap)) {
            const got = await session.bridge("get", r.id);
            if (!got.ok) continue;
            scales[r.id] = got.value.transform?.scale ?? got.value.world?.scale;
            worlds[r.id] = got.value.world;
        }
        const mem = memory ? await session.bridge("memory") : null;
        const budgets = { textureBytes: Number(env.WETOOLS_LINT_TEXTURE_MB ?? 256) * 1048576, drawCalls: Number(env.WETOOLS_LINT_DRAWCALLS ?? 1500) };
        return { findings: liveFindings({ rows, scales, memory: mem?.ok ? mem.value : null, budgets }), worlds, scanned: Math.min(rows.length, cap), truncated: rows.length > cap || Boolean(tree.truncated) };
    }

    /** The checklist for one object: `get` for its data, `tree` for paths, `visible` for the inferred last check. */
    async function whyInvisible(session, id) {
        const isRef = REF.test(id);
        if (isRef) {
            await needFeature(session, "ref");
            if (!refs.has(id)) throw staleRef(id);
        }
        const got = await session.bridge("get", id);
        if (!got.ok) throw isRef && got.code === "not-found" ? staleRef(id) : bridgeError(got, session);
        const value = got.value;
        const rows = flatten((await session.bridge("tree", {})).value ?? []);
        const pathOf = ref => rows.find(r => r.ref === ref)?.id;
        let inactiveAncestor;
        if (value.active !== false && value.activeInHierarchy === false) {
            for (let ref = value.parent, hops = 0; ref && hops < 256; hops++) {
                const up = await session.bridge("get", ref);
                if (!up.ok) break;
                if (up.value.active === false) {
                    inactiveAncestor = pathOf(ref) ?? up.value.name;
                    break;
                }
                ref = up.value.parent;
            }
        }
        let inView = null;
        if (value.active !== false && value.activeInHierarchy !== false) {
            const seen = await session.bridge("visible", { limit: VISIBLE_MAX_LIMIT });
            const listed = seen.ok && seen.value.some(h => h.ref === value.ref);
            if (seen.ok) inView = listed || !seen.truncated ? listed : null;
        }
        const cameras = await hasFeature(session, "render-state") ? await activeCameras(session) : undefined;
        return { ref: value.ref, path: pathOf(value.ref) ?? (isRef ? value.name : id), ...visibilityChecks(value, { inactiveAncestor, inView, cameras }) };
    }

    /** The cameras that can draw now (own and ancestors active, Camera component enabled) as {path, cullingMask}; at most CAMERA_SCAN are read. */
    async function activeCameras(session) {
        const hits = await session.bridge("query", { with: ["Camera"], limit: CAMERA_SCAN });
        const out = [];
        for (const hit of hits.ok ? hits.value : []) {
            const got = await session.bridge("get", hit.ref);
            if (!got.ok || !got.value.camera) continue;
            const { active, activeInHierarchy, components = [], camera } = got.value;
            const enabled = components.find(c => c.type === "Camera")?.fields?.enabled !== false;
            if (active !== false && activeInHierarchy !== false && enabled) out.push({ path: hit.path, cullingMask: camera.cullingMask });
        }
        return out;
    }

    const writtenTests = new Set();
    const jsonFile = file => {
        if (!/\.json$/i.test(file)) throw badInput("the recording file must end in .json");
    };
    const notRecording = what => {
        if (state.recording) throw fail("not-supported", `${what} is refused while recording: the loop must stay paused and the scene unchanged. Call record {"action":"stop"} first.`);
    };

    /** The bridge `get` value of `path` now (world pose, activeSelf); null when there is no such object. */
    async function objectAt(session, path) {
        const got = await session.bridge("get", path);
        if (got.ok) return got.value;
        if (got.code === "not-found") return null;
        throw bridgeError(got, session);
    }
    const poseAt = async (session, path) => (await objectAt(session, path))?.world ?? null;

    /** Path -> pose (as JSON text) of the renderer objects, at most MOVE_SCAN, in tree order. */
    async function rendererPoses(session) {
        const rows = flatten((await bridge(session, "tree", {})).value ?? []).filter(r => (r.components ?? []).some(c => RENDERER.test(c))).slice(0, MOVE_SCAN);
        const poses = new Map();
        for (const r of rows) {
            const o = await objectAt(session, r.id);
            poses.set(r.id, JSON.stringify([o?.world ?? null, o?.active]));
        }
        return poses;
    }

    /** Stores the pose and activeSelf of the tracked paths at the recording's frame; without `paths`, objects that moved, appeared or were switched on or off join the tracked set for good. */
    async function checkpoint(rec, session) {
        if (!rec.paths) {
            for (const [path, pose] of await rendererPoses(session)) {
                if (rec.tracked.length < MAX_TRACKED && !rec.tracked.includes(path) && rec.baseline.get(path) !== pose) rec.tracked.push(path);
            }
        }
        for (const path of rec.paths ?? rec.tracked) {
            const o = await objectAt(session, path);
            rec.checkpoints.push(rowOf(rec.cur, path, o?.world ?? null, o?.active));
        }
        rec.lastAt = rec.cur;
        rec.nextAt = (Math.floor(rec.cur / rec.every) + 1) * rec.every;
    }

    /** Runs `count` frames in chunks that end at each checkpoint, then logs one step event. */
    async function recordStep(session, rec, count, dt) {
        const f = rec.cur;
        let ran = 0;
        const done = await advance({
            cur: f,
            target: f + count,
            dt,
            step: async (n, d) => {
                const v = (await bridge(session, "step", n, ...(d === undefined ? [] : [d]))).value;
                ran += v.ran;
                return { frame: v.frame - rec.base, error: v.error };
            },
            nextStop: () => rec.nextAt,
            onFrame: async frame => {
                rec.cur = frame;
                if (frame >= rec.nextAt) await checkpoint(rec, session);
            },
        });
        if (ran > 0) rec.events.push({ f, call: "step", args: { n: done.cur - f, ...(dt === undefined ? {} : { dt }) } });
        return { frame: rec.base + rec.cur, ran, ...(done.error ? { error: done.error } : {}) };
    }

    /** A ref names another object in the next session, so a recorded click holds the path. */
    async function clickPath(session, id) {
        if (!REF.test(id)) return id;
        const rows = flatten((await bridge(session, "tree", {})).value ?? []);
        return rows.find(r => r.ref === id)?.id ?? id;
    }

    async function recordStart({ src, file, seed = DEFAULT_SEED, checkpointEvery = DEFAULT_EVERY, paths }) {
        const target = src ?? state.src;
        if (!target) throw fail("no-session", "no scenario is open: give src, or call scenario_open first");
        const out = file ?? "recording.json";
        jsonFile(out);
        output.check(out, "text");
        const ref = paths?.find(p => REF.test(p));
        if (ref) throw badInput(`paths take hierarchy paths, not refs: ${ref} names another object in the next session`);
        const { session, load } = await open(target, state.session ? state.gpu : false, { seed, paused: true });
        const failed = loadFailure(load);
        if (failed) return { data: failed };
        await needFeature(session, "time");
        const base = (await bridge(session, "step", 0)).value.frame;
        const build = await buildStamp(session);
        const baseline = paths ? null : await rendererPoses(session);
        const warnings = [];
        for (const path of paths ?? []) if (await poseAt(session, path) === null) warnings.push(`no object at "${path}" at frame 0; its rows stay empty until it exists`);
        const dt = load.fixedDt ?? 1 / 60;
        state.recording = { scenario: load.value.name, src: target, file: out, build, seed, dt, every: checkpointEvery, paths: paths ?? null, tracked: [], baseline, events: [], checkpoints: [], base, cur: 0, nextAt: checkpointEvery, lastAt: -1 };
        return { data: { recording: true, scenario: load.value.name, seed, dt, checkpointEvery, frame: 0, file: out, tracking: paths ? "paths" : "moved", ...(baseline ? { objects: baseline.size } : {}), ...(warnings.length ? { warnings } : {}) } };
    }

    async function recordStop(file) {
        const rec = state.recording;
        if (!rec) throw badInput("no recording is in progress: call record {\"action\":\"start\"} first (scenario_open, scenario_run and session_close end a recording)");
        const out = file ?? rec.file;
        jsonFile(out);
        output.check(out, "text");
        const session = await needSession();
        if (rec.lastAt !== rec.cur) await checkpoint(rec, session);
        const { scenario, src, build, seed, dt, every: checkpointEvery, events, checkpoints } = rec;
        const written = output.write(out, serializeRecording({ version: FORMAT_VERSION, scenario, src, build, seed, dt, checkpointEvery, events, checkpoints }));
        state.recording = null;
        const warnings = checkpoints.length ? [] : [`no checkpoints were stored: no renderer object moved or was switched on or off, so a replay would check nothing and always pass. Record again with start {paths:[...]} naming the objects whose state matters (a light, a panel, a counter's object)`];
        return { data: { file: written, scenario, seed, frames: rec.cur, events: events.length, checkpoints: checkpoints.length, ...(warnings.length ? { warnings } : {}) } };
    }


    /** The real scenario folder behind `target`; a ZIP or URL has no folder for goldens and baselines. */
    function scenarioFolder(target, tool) {
        const what = `${tool} needs a scenario folder: its files live in <src>/tests, and a ZIP or URL has no folder`;
        if (!target || /^https?:/i.test(target)) throw badInput(what);
        const info = statSync(target, { throwIfNoEntry: false });
        if (!info) throw fail("not-found", `no such scenario folder: ${target}`);
        if (!info.isDirectory()) throw badInput(what);
        const real = realpathSync.native(target);
        if (!insideAny(allowed.real, real)) throw badInput("the scenario folder resolves outside the allowed folders");
        return real;
    }

    /** The real path of `rel` inside `folder` (its folder may not leave `folder`, links included); null when there is no such file and `create` is off. */
    function insideFolder(folder, rel, { create = false } = {}) {
        const target = join(folder, rel);
        const dir = dirname(target);
        if (create) {
            // Check where the nearest existing parent really is before mkdir adds anything below it.
            let parent = dir;
            while (!statSync(parent, { throwIfNoEntry: false })) parent = dirname(parent);
            if (!insideAny([folder], realpathSync.native(parent))) throw badInput(`${rel} resolves outside the scenario folder`);
            mkdirSync(dir, { recursive: true });
        } else if (!statSync(dir, { throwIfNoEntry: false })) return null;
        const realDir = realpathSync.native(dir);
        if (!insideAny([folder], realDir)) throw badInput(`${rel} resolves outside the scenario folder`);
        const real = join(realDir, basename(target));
        const info = lstatSync(real, { throwIfNoEntry: false });
        if (info && !info.isFile()) throw badInput(`${real} is a ${info.isDirectory() ? "folder" : "link"}, not a file`);
        return create || info ? real : null;
    }

    /** The bytes of `rel` inside `folder`, or null when it is not there. */
    function readInFolder(folder, rel) {
        const real = insideFolder(folder, rel);
        if (!real) return null;
        if (statSync(real).size > MAX_GOLDEN_BYTES) throw badInput(`${real} is larger than ${MAX_GOLDEN_BYTES} bytes`);
        return readFileSync(real);
    }

    /** Writes `rel` inside `folder`, replacing a regular file; answers the real path. */
    function writeInFolder(folder, rel, content) {
        const real = insideFolder(folder, rel, { create: true });
        try {
            writeFileSync(real, content);
        } catch (e) {
            throw badInput(`cannot write ${real} (${e.code ?? e.message})`);
        }
        return real;
    }

    const dropInFolder = (folder, rel) => {
        const real = insideFolder(folder, rel);
        if (real) unlinkSync(real);
    };

    /** The engine build stamp {version, builtAt?}; null when the engine has none. */
    async function buildStamp(session) {
        const built = await session.bridge("build");
        if (!built.ok || built.value?.version === undefined) return null;
        return { version: String(built.value.version), ...(["string", "number"].includes(typeof built.value.builtAt) ? { builtAt: built.value.builtAt } : {}) };
    }

    /** The frame as PNG bytes: the whole canvas, `camera`'s view, or the crop of `object`, at most 2048 px a side. */
    async function grabPng(session, { camera, object }) {
        await needFeature(session, "capture2");
        if (object !== undefined) checkRef(object);
        const { dataUrl } = (await bridge(session, "capture", { type: "png", width: MAX_SHOT_SIDE, height: MAX_SHOT_SIDE, ...(camera && { camera }), ...(object && { object }) })).value;
        return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    }

    /** `grabPng` plus the page's diff against `expected`; an all-black capture is taken again once. */
    async function grabAndDiff(session, view, expected, threshold) {
        let retried = false;
        for (;;) {
            const png = await grabPng(session, view);
            const answer = await session.diffImages(expected, png, { threshold });
            if (!answer.ok) throw session.lost || LOST.test(answer.message) || /did not answer/.test(answer.message) ? bridgeError(answer, session) : fail("not-supported", answer.message);
            if (!answer.value.black || retried) return { png, retried, ...answer.value };
            retried = true;
            if (!state.paused) await session.frames(2);
        }
    }

    /** One poll of what an explore or a replay watches: new error logs, page errors and, with `scan`, bad poses and live-lint errors. Answers the findings, oldest first. */
    function createWatch(session) {
        let seq;
        return {
            async poll(scan) {
                const found = [];
                const logs = await session.bridge("logs", seq);
                if (logs.ok) {
                    seq = logs.value.nextSeq;
                    for (const e of logs.value.entries) {
                        const kind = classifyLog(e);
                        if (kind) found.push({ kind, message: firstLine(e.message) });
                    }
                }
                for (const e of session.takePageErrors?.() ?? []) found.push({ kind: "exception", message: firstLine(e.message) });
                if (scan) {
                    const { findings, worlds } = await liveScan(session, { cap: EXPLORE_SCAN, memory: false });
                    for (const [path, world] of Object.entries(worlds)) {
                        const bad = badPose(path, world);
                        if (bad) found.push({ ...bad, path });
                    }
                    for (const f of findings) if (f.severity === "error") found.push({ kind: "lint", message: firstLine(`${f.rule}: ${f.message}`), ...(f.path ? { path: f.path } : {}) });
                }
                return found;
            },
        };
    }

    /** Paths of the clickable UI objects (buttons, toggles, dropdowns, sliders). */
    async function findButtons(session) {
        const seen = new Set();
        for (const type of CLICK_TYPES) {
            const hits = await session.bridge("query", { with: [type], limit: 50 });
            for (const h of hits.ok ? hits.value : []) seen.add(h.path);
        }
        return [...seen];
    }

    /** The text of every script of the scenario, for the keys it mentions; none when the source cannot be read again. */
    async function scriptTexts(target) {
        try {
            const dir = !/^https?:/i.test(target) && statSync(target).isDirectory();
            const src = openSource(target, dir ? null : (await readSource(target, { timeoutMs, env })).zip);
            return src.names.filter(n => /(^|\/)scripts\/.+\.(ts|js|mjs)$/.test(n) && !n.endsWith(".d.ts")).map(n => src.text(n) ?? "");
        } catch {
            return []; // explore then plays without key actions
        }
    }

    const docs = createResources(apiJsonFile);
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

        async query({ with: withTypes, limit, cursor, fields, format = "json", file, ...rest }) {
            const session = await needSession();
            await needFeature(session, "query");
            const cap = fields ? QUERY_FIELDS_LIMIT : QUERY_MAX_LIMIT;
            const wanted = limit ?? (file ? QUERY_MAX_LIMIT : QUERY_DEFAULT_LIMIT);
            const size = Math.min(wanted, cap);
            // The bridge has no offset: a first page asks for one hit more than it shows, a later page for everything.
            const fetch = cursor ? QUERY_MAX_LIMIT : Math.min(size + 1, QUERY_MAX_LIMIT);
            const answer = await bridge(session, "query", { ...rest, ...(withTypes ? { with: withTypes } : {}), limit: fetch });
            const { page: hits, nextCursor, cursorReset } = pageRows(answer.value, cursor, size);
            if (cursorReset) throw badInput(`cursor ${cursor} is not a hit of this query; pass the nextCursor of the previous page of the same query`);
            remember(hits.map(h => h.ref));
            if (fields) {
                for (const hit of hits) {
                    const got = await session.bridge("get", hit.ref);
                    hit.fields = got.ok ? pickFields(got.value, fields) : { error: got.message };
                    if (got.ok) remember([got.value.parent]);
                }
            }
            const meta = { count: hits.length, ...(nextCursor ? { nextCursor } : {}), ...(answer.truncated && fetch === QUERY_MAX_LIMIT ? { truncated: true } : {}), ...(fields && wanted > cap ? { limitCapped: cap } : {}) };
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

        async visible({ camera, limit, cursor, format = "json", file, why }) {
            const session = await needSession();
            await needFeature(session, "visible");
            if (why !== undefined) return { data: await whyInvisible(session, why) };
            const size = limit ?? (file ? VISIBLE_MAX_LIMIT : VISIBLE_DEFAULT_LIMIT);
            const fetch = cursor ? VISIBLE_MAX_LIMIT : Math.min(size + 1, VISIBLE_MAX_LIMIT);
            const answer = await bridge(session, "visible", { ...(camera && { camera }), limit: fetch });
            const { page: hits, nextCursor, cursorReset } = pageRows(answer.value, cursor, size);
            if (cursorReset) throw badInput(`cursor ${cursor} is not in this view any more; call visible again without a cursor`);
            remember(hits.map(h => h.ref));
            const meta = { count: hits.length, ...(nextCursor ? { nextCursor } : {}), ...(answer.truncated && fetch === VISIBLE_MAX_LIMIT ? { truncated: true } : {}) };
            return format === "text" ? { text: visibleText(hits, meta), summary: meta } : { data: { ...meta, hits }, summary: meta };
        },

        async memory() {
            return { data: (await bridge(await needSession(), "memory")).value };
        },

        async wait_frames({ n, frames, pause, timeScale }) {
            const count = n ?? frames;
            if (pause === false) notRecording("wait_frames with pause false");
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
            notRecording("resume");
            const session = await needSession();
            await needFeature(session, "time");
            const { value } = await bridge(session, "resume");
            state.paused = false;
            return { data: { paused: false, ...value } };
        },

        async step({ n, frames, dt }) {
            const session = await needSession();
            await needFeature(session, "time");
            if (state.recording) return { data: await recordStep(session, state.recording, n ?? frames, dt) };
            return { data: (await bridge(session, "step", n ?? frames, ...(dt === undefined ? [] : [dt]))).value };
        },

        async seed({ value }) {
            notRecording("seed (a recording is seeded when it starts)");
            const session = await needSession();
            await needFeature(session, "random");
            return { data: (await bridge(session, "seed", value)).value };
        },

        async input({ events }) {
            const session = await needSession();
            await needFeature(session, "input");
            const queued = (await bridge(session, "input", events)).value;
            const rec = state.recording;
            if (rec) rec.events.push({ f: rec.cur, call: "input", args: { events } });
            return { data: queued };
        },

        async click({ id }) {
            const session = await needSession();
            await needFeature(session, "click");
            checkRef(id);
            const rec = state.recording;
            const path = rec ? await clickPath(session, id) : id;
            const clicked = (await bridge(session, "click", id)).value;
            if (rec && clicked.clicked) {
                const f = rec.cur;
                rec.cur = (await bridge(session, "step", 0)).value.frame - rec.base;
                rec.events.push({ f, call: "click", args: { id: path } });
                if (rec.cur >= rec.nextAt) await checkpoint(rec, session);
            }
            return { data: clicked };
        },

        async record(args) {
            return args.action === "stop" ? recordStop(args.file) : recordStart(args);
        },

        async replay({ src, file }) {
            const rec = parseRecording(readAllowed(file, "recording", MAX_RECORDING_BYTES), INPUT_EVENT);
            const { session, load } = await open(src, state.session ? state.gpu : false, { seed: rec.seed, paused: true });
            const failed = loadFailure(load);
            if (failed) return { data: failed };
            if (load.value.name !== rec.scenario) throw badInput(`the recording is of scenario "${rec.scenario}", but ${src} is scenario "${load.value.name}"`);
            await needFeature(session, "time");
            const base = (await bridge(session, "step", 0)).value.frame;
            const warnings = [];
            const built = await session.bridge("build");
            const now = built.ok ? { version: String(built.value?.version), ...(built.value?.builtAt === undefined ? {} : { builtAt: built.value.builtAt }) } : null;
            if (rec.build && now && JSON.stringify(rec.build) !== JSON.stringify(now)) warnings.push(`the engine build differs: recorded ${JSON.stringify(rec.build)}, now ${JSON.stringify(now)}; a divergence may come from the engine`);
            if (load.fixedDt !== undefined && Math.abs(load.fixedDt - rec.dt) > 1e-9) warnings.push(`the engine's fixed timestep is ${load.fixedDt}, the recording ran at ${rec.dt}; replayed steps use the recorded one`);

            const rows = rec.checkpoints.map((row, i) => ({ row, i })).sort((a, b) => a.row.f - b.row.f || a.i - b.i).map(r => r.row);
            let next = 0;
            let cur = 0;
            let divergence = null;
            const { expect } = rec;
            const watch = expect ? createWatch(session) : null;
            const scans = ["nan", "runaway", "lint"].includes(expect?.kind);
            let reproduced = false;
            if (expect?.kind === "spike") warnings.push("a spike depends on wall-clock time and is never reproduced by a replay");
            const sees = list => list.some(f => f.kind === expect.kind && f.message === expect.message);
            const poll = async scan => {
                if (watch && !reproduced) reproduced = sees(await watch.poll(scan ?? scans));
            };
            /** Compares every checkpoint up to `frame`; false once one differs. */
            const due = async frame => {
                while (!divergence && next < rows.length && rows[next].f <= frame) {
                    const row = rows[next++];
                    const o = await objectAt(session, row.path);
                    divergence = firstDifference(row, o?.world ?? null, o?.active);
                }
                return divergence === null;
            };
            const run = async (target, dt) => {
                const done = await advance({
                    cur,
                    target,
                    dt,
                    step: async (n, d) => {
                        const v = (await bridge(session, "step", n, d)).value;
                        if (v.error && expect?.kind === "exception" && firstLine(v.error.message) === expect.message) reproduced = true;
                        return { frame: v.frame - base, error: v.error };
                    },
                    nextStop: at => Math.min(next < rows.length && rows[next].f > at ? rows[next].f : Infinity, expect ? (Math.floor(at / CHUNK_FRAMES) + 1) * CHUNK_FRAMES : Infinity),
                    onFrame: async frame => {
                        cur = frame;
                        const ok = await due(frame);
                        await poll();
                        return ok && !reproduced;
                    },
                });
                cur = done.cur;
                return done.stopped;
            };
            let stopped = !(await due(0));
            await poll(true);
            stopped ||= reproduced;
            for (const ev of rec.events) {
                if (stopped) break;
                if (ev.f > cur) stopped = await run(ev.f, rec.dt);
                if (stopped) break;
                if (ev.call === "input") {
                    await bridge(session, "input", ev.args.events);
                } else if (ev.call === "click") {
                    let reason;
                    try {
                        const r = (await bridge(session, "click", ev.args.id)).value;
                        reason = r.clicked ? null : (r.reason ?? "refused");
                    } catch (e) {
                        if (!(e instanceof AgentError) || e.code !== "not-found") throw e;
                        reason = "not-found";
                    }
                    if (reason) {
                        divergence = { f: cur, path: ev.args.id, field: "click", expected: "clicked", actual: reason };
                        stopped = true;
                    } else {
                        cur = (await bridge(session, "step", 0)).value.frame - base;
                        stopped = !(await due(cur));
                        await poll();
                        stopped ||= reproduced;
                    }
                } else {
                    stopped = await run(cur + ev.args.n, ev.args.dt ?? rec.dt);
                }
            }
            const last = rows.at(-1)?.f ?? 0;
            if (!stopped && last > cur) await run(last, rec.dt);
            await poll(true);
            const verdict = divergence ? { status: "diverged", frames: cur, firstDivergence: divergence } : { status: "pass", frames: cur, checkpoints: rows.length };
            const data = expect ? { ...verdict, reproduced } : verdict;
            return { data: { ...data, ...(warnings.length ? { warnings } : {}) }, summary: { status: data.status, frames: cur } };
        },

        async replay_to_test({ src, file, name }) {
            if (!TEST_NAME.test(name)) throw badInput(`name must be 1 to 64 letters, digits, - or _ (it becomes tests/<name>.ts; no path separators), got ${shown(name)}`);
            const target = resolveSrc(src, allowed);
            if (/^https?:/i.test(target) || !statSync(target).isDirectory()) throw badInput("replay_to_test needs a scenario folder: the test is written to <src>/tests/<name>.ts, and a ZIP or URL has no folder");
            const rec = parseRecording(readAllowed(file, "recording", MAX_RECORDING_BYTES), INPUT_EVENT);
            const known = scenarioIds(target);
            if (known.length && !known.some(k => k.toLowerCase() === rec.scenario.toLowerCase())) throw badInput(`the recording is of scenario "${rec.scenario}", but ${src} is ${known.map(shown).join(" / ")}`);
            const { text: source, frames } = testSource(rec, name, basename(file));
            const dir = join(target, "tests");
            let out;
            try {
                mkdirSync(dir, { recursive: true });
                const realDir = realpathSync.native(dir);
                if (!insideAny(allowed.real, realDir)) throw badInput("the scenario's tests folder resolves outside the allowed folders");
                out = join(realDir, `${name}.ts`);
                const info = lstatSync(out, { throwIfNoEntry: false });
                if (info && !(info.isFile() && writtenTests.has(out))) throw badInput(`${out} already exists; pick another name (only files written by these tools are replaced)`);
                writeFileSync(out, source);
            } catch (e) {
                throw e instanceof AgentError ? e : badInput(`cannot write the test (${e.code ?? e.message})`);
            }
            writtenTests.add(out);
            const hint = frames > TEST_DEFAULT_FRAMES ? { hint: `the test runs ${frames} frames; scenario_test ends a test after ${TEST_DEFAULT_FRAMES} unless you pass maxFrames ${Math.min(frames, 10000)}` } : {};
            return { data: { file: out, frames, ...hint } };
        },

        async scenario_lint({ src, baseline, live = false, frames = 5 }) {
            const target = resolveSrc(src, allowed);
            const list = baseline === undefined ? [] : readBaseline(baseline);
            const isDir = !/^https?:/.test(target) && statSync(target).isDirectory();
            const zip = isDir ? null : (await readSource(target, { timeoutMs, env })).zip;
            let findings = staticFindings(openSource(target, zip));
            let liveInfo;
            if (live) {
                const { session, load } = await open(src, state.session ? state.gpu : false);
                if (load.ok) {
                    await session.frames(frames);
                    const found = await liveScan(session);
                    findings = [...findings, ...found.findings];
                    liveInfo = { status: "checked", scanned: found.scanned, ...(found.truncated ? { truncated: true } : {}) };
                } else {
                    liveInfo = { status: load.code === "build-failed" ? "build-failed" : "load-failed", code: load.code, message: load.message };
                }
            }
            const result = { ...applyBaseline(findings, list), ...(liveInfo ? { live: liveInfo } : {}) };
            return { data: result, summary: { findings: result.findings.length, suppressed: result.suppressed } };
        },

        async screenshot_compare({ name, camera, object, threshold = DEFAULT_THRESHOLD, maxDiffPercent = DEFAULT_MAX_DIFF_PERCENT, update = false }) {
            checkGoldenName(name);
            const session = await needSession();
            const folder = scenarioFolder(state.src, "screenshot_compare");
            const files = goldenFiles(name);
            const golden = update ? null : readInFolder(folder, files.golden);
            if (!update && !golden) throw fail("not-found", `no golden "${name}" (${files.golden} in the scenario folder): call screenshot_compare with update: true once the scene looks right`);
            const shot = await grabAndDiff(session, { camera, object }, golden, threshold);
            const { width, height } = shot;
            const notes = [];
            if (shot.retried) notes.push(shot.black ? "the frame is all black, also after one retry" : "the first capture was all black and was taken again");
            const build = await buildStamp(session);
            const renderer = state.gpu ? "gpu" : "software";
            if (update) {
                const written = writeInFolder(folder, files.golden, shot.png);
                writeInFolder(folder, files.sidecar, `${JSON.stringify({ build, renderer, size: { width, height }, ...(camera ? { camera } : {}), ...(object ? { object } : {}) }, null, 2)}\n`);
                dropInFolder(folder, files.actual);
                dropInFolder(folder, files.diff);
                return { data: { status: "pass", updated: true, golden: written, width, height, diffPixels: 0, diffPercent: 0, ...(notes.length ? { note: notes.join("; ") } : {}) }, summary: { status: "pass", updated: true } };
            }
            let sidecar = null;
            try {
                sidecar = JSON.parse(readInFolder(folder, files.sidecar)?.toString("utf8") ?? "null");
            } catch {
                notes.push(`${files.sidecar} is not valid JSON, so the golden's build is unknown`);
            }
            const stamp = buildNote(sidecar?.build, build, "golden");
            if (stamp) notes.push(stamp);
            if (sidecar?.renderer && sidecar.renderer !== renderer) notes.push(`the golden was rendered with ${sidecar.renderer} rendering, this is ${renderer}: pixels may differ`);
            const mismatch = shot.sizeMismatch;
            const diffPixels = mismatch ? width * height : shot.diffPixels;
            // The budget is checked on the exact share; diffPercent is rounded for display only.
            const diffPercent = mismatch ? 100 : percentOf(diffPixels, width, height);
            const pass = !mismatch && diffPixels * 100 <= maxDiffPercent * width * height;
            let out = {};
            if (pass) {
                dropInFolder(folder, files.actual);
                dropInFolder(folder, files.diff);
            } else {
                out = { files: { actual: writeInFolder(folder, files.actual, shot.png), ...(shot.diffPng ? { diff: writeInFolder(folder, files.diff, Buffer.from(shot.diffPng, "base64")) } : {}) } };
                if (mismatch) notes.unshift(`the golden is ${mismatch.expected.width}x${mismatch.expected.height}, the frame is ${mismatch.actual.width}x${mismatch.actual.height}`);
            }
            const data = { status: pass ? "pass" : "fail", diffPixels, diffPercent, width, height, ...out, ...(notes.length ? { note: notes.join("; ") } : {}) };
            return { data, summary: { status: data.status, diffPixels, diffPercent } };
        },

        async perf_check({ src, frames, baseline = DEFAULT_BASELINE, update = false, tolerancePercent, floorMs }) {
            const folder = scenarioFolder(resolveSrc(src, allowed), "perf_check");
            if (!RELATIVE_JSON.test(baseline)) throw badInput("baseline must be a relative .json path inside the scenario folder (no .., no drive)");
            let recorded = null;
            if (!update) {
                const text = readInFolder(folder, baseline);
                if (!text) throw fail("not-found", `no perf baseline ${baseline} in the scenario folder: call perf_check with update: true to record one`);
                recorded = parsePerfBaseline(text.toString("utf8"));
            }
            const run = frames ?? recorded?.frames ?? DEFAULT_PERF_FRAMES;
            const { session, load } = await open(src, state.session ? state.gpu : false);
            const failed = loadFailure(load);
            if (failed) return { data: failed };
            await needFeature(session, "profile");
            await session.frames(PERF_WARMUP_FRAMES);
            const profile = (await bridge(session, "profile", run)).value;
            const actual = perfMetrics(profile, (await bridge(session, "memory")).value);
            const build = await buildStamp(session);
            if (update) {
                const file = writeInFolder(folder, baseline, `${JSON.stringify({ build, frames: run, ...actual }, null, 2)}\n`);
                return { data: { status: "pass", updated: true, file, metrics: comparePerf(actual, actual) }, summary: { status: "pass", updated: true } };
            }
            const metrics = comparePerf(recorded, actual, tolerancePercent, floorMs);
            const bad = metrics.filter(m => !m.ok).map(m => m.name);
            const notes = [buildNote(recorded.build, build, "baseline"), run === recorded.frames ? null : `the baseline measured ${recorded.frames} frames, this run ${run}`].filter(Boolean);
            const data = { status: bad.length ? "fail" : "pass", metrics, ...(bad.length ? { failed: bad } : {}), ...(notes.length ? { note: notes.join("; ") } : {}) };
            return { data, summary: { status: data.status, ...(bad.length ? { failed: bad } : {}) } };
        },

        async capture_frames({ every, count, dir }) {
            notRecording("capture_frames");
            const session = await needSession();
            await needFeature(session, "time");
            await needFeature(session, "capture2");
            if (!state.paused) throw fail("not-supported", "the loop must be paused: call pause first; capture_frames then steps it itself.");
            const base = dir.replace(/[\\/]+$/, "") || ".";
            const names = frameNames(count).map(n => `${base}/${n}`);
            names.forEach(file => output.check(file, "image"));
            const written = [];
            let frame = (await bridge(session, "step", 0)).value.frame;
            let error;
            for (const file of names) {
                const stepped = (await bridge(session, "step", every)).value;
                frame = stepped.frame;
                if (stepped.error) {
                    error = stepped.error;
                    break;
                }
                written.push(output.write(file, await grabPng(session, {}), "image"));
            }
            const real = written.length ? dirname(written[0]) : base;
            return { data: { dir: real, files: written.length, frame, ffmpeg: ffmpegLine(real, every), ...(error ? { error } : {}) }, summary: { files: written.length, frame } };
        },

        async explore({ src, seed = DEFAULT_SEED, frames = EXPLORE_DEFAULT_FRAMES, actions = ACTION_KINDS, out = "explore", spikeFactor }) {
            const dir = out.replace(/[\\/]+$/, "") || ".";
            output.check(`${dir}/explore-check.json`);
            const { session, load } = await open(src, state.session ? state.gpu : false, { seed, paused: true });
            const failed = loadFailure(load);
            if (failed) return { data: failed };
            await needFeature(session, "time");
            await needFeature(session, "input");
            const target = state.src;
            const base = (await bridge(session, "step", 0)).value.frame;
            const dt = load.fixedDt ?? 1 / 60;
            const canClick = await hasFeature(session, "click") && await hasFeature(session, "query");
            const kinds = actions.filter(k => k !== "click" || canClick);
            const keys = kinds.includes("key") ? scriptKeys(await scriptTexts(target), KEY_CODES) : [];
            let buttons = kinds.includes("click") ? await findButtons(session) : [];
            const rng = mulberry32(seed);
            const watch = createWatch(session);
            const events = [];
            const times = [];
            let cur = 0;
            let chunks = 0;
            const found = await watch.poll(true);
            const stepN = async n => {
                const v = (await bridge(session, "step", n)).value;
                const at = v.frame - base;
                if (at > cur) events.push({ f: cur, call: "step", args: { n: at - cur } });
                cur = at;
                if (v.error) found.push({ kind: "exception", message: firstLine(v.error.message) });
            };
            const send = async list => {
                await bridge(session, "input", list);
                events.push({ f: cur, call: "input", args: { events: list } });
            };
            while (!found.length && cur < frames) {
                if (chunks > 0 && chunks % BUTTON_REFRESH === 0 && kinds.includes("click")) buttons = await findButtons(session);
                const action = pickAction(rng, { kinds, keys, buttons, size: VIEWPORT });
                if (action?.type === "key") {
                    await send([{ type: "keydown", key: action.key }]);
                    await stepN(action.hold);
                    await send([{ type: "keyup", key: action.key }]);
                } else if (action?.type === "pointer") {
                    await send([{ type: "pointermove", x: action.x, y: action.y }]);
                } else if (action?.type === "click") {
                    try {
                        const result = (await bridge(session, "click", action.id)).value;
                        if (result.clicked) {
                            const at = (await bridge(session, "step", 0)).value.frame - base;
                            events.push({ f: cur, call: "click", args: { id: action.id } });
                            cur = at;
                        }
                    } catch (e) {
                        if (!(e instanceof AgentError) || e.code !== "not-found") throw e;
                    }
                }
                const started = Date.now();
                if (!found.length && cur < frames) await stepN(Math.min(CHUNK_FRAMES, frames - cur));
                times.push(Date.now() - started);
                chunks++;
                found.push(...await watch.poll(chunks % SCAN_EVERY === 0 || cur >= frames));
                if (spikeFactor && isSpike(times, spikeFactor)) found.push({ kind: "spike", message: `a ${CHUNK_FRAMES}-frame chunk took ${times.at(-1)} ms, more than ${spikeFactor}x the median` });
            }
            const findings = [];
            const first = found[0];
            if (first) {
                const name = `${dir}/explore-${seed}-${first.kind}-f${cur}-${Date.now().toString(36)}.json`;
                const doc = { version: FORMAT_VERSION, scenario: load.value.name, src: target, build: await buildStamp(session), seed, dt, checkpointEvery: DEFAULT_EVERY, events, checkpoints: [], expect: { kind: first.kind, message: first.message } };
                findings.push({ ...first, frame: cur, replay: output.write(name, serializeRecording(doc)) });
            }
            return { data: { runs: 1, frames: cur, findings }, summary: { frames: cur, findings: findings.length } };
        },

        async report_gap({ title, found, evidence, workaround, file }) {
            output.check(file);
            if (!/\.md$/i.test(file)) throw badInput("file must end in .md");
            const session = state.session && !state.session.lost ? state.session : null;
            const build = session ? await buildStamp(session) : null;
            const stamp = build ? `${build.version}${build.builtAt === undefined ? "" : ` (built ${build.builtAt})`}` : undefined;
            return { data: { file: output.write(file, gapDraft({ title, found, evidence, workaround, build: stamp })) } };
        },

        async scenario_test({ src, name, names, include = "all", maxFrames, format = "json" }) {
            const { session, load } = await open(src, state.session ? state.gpu : false, { withTests: true });
            if (load.code === "build-failed") return { data: { status: "build-failed", message: load.message, diagnostics: load.diagnostics ?? [] } };
            if (!load.ok) return { data: { status: "load-failed", code: load.code, message: load.message, ...(load.stack ? { stack: load.stack } : {}), ...(load.source ? { source: load.source } : {}) } };
            await needFeature(session, "test");
            const listed = (await bridge(session, "tests")).value;
            const picked = names ?? (name === undefined ? null : [name]);
            const unknown = picked?.find(n => !listed.some(t => t.name === n));
            if (unknown !== undefined) {
                throw fail("not-found", `no test named "${unknown}"; ${listed.length ? `tests: ${listed.map(t => t.name).join(", ")}` : "the scenario has no tests"}`);
            }
            const wanted = picked ? listed.filter(t => picked.includes(t.name)) : listed;
            const tests = [];
            for (const { name: testName } of wanted) {
                tests.push(testRow((await bridge(session, "runTest", testName, maxFrames === undefined ? {} : { maxFrames })).value));
            }
            const passed = tests.filter(t => t.status === "pass").length;
            const result = {
                status: passed === tests.length ? "pass" : "fail",
                passed,
                failed: tests.length - passed,
                tests: include === "failing" ? tests.filter(t => t.status !== "pass") : tests,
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
            notRecording("mutate");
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

        async get_guide({ topic }) {
            try {
                return { text: (await docs.read(`webengine://docs/${topic}`)).text };
            } catch (e) {
                throw fail("not-found", String(e.message).replace(/^MCP error -?\d+: /, ""));
            }
        },

        async batch({ calls, stopOnError = false }) {
            const refused = calls.find(c => BATCH_REFUSED.has(c.tool));
            if (refused) throw badInput(`batch cannot run "${refused.tool}"; refused inside a batch: ${[...BATCH_REFUSED].join(", ")}`);
            if (calls.filter(c => c.tool === "screenshot").length > MAX_SHOTS) throw badInput(`a batch holds at most ${MAX_SHOTS} screenshot calls`);
            const results = [];
            const images = [];
            for (const { tool, args } of calls) {
                const answer = await execute(tool, args);
                const shots = answer.content.filter(c => c.type === "image");
                images.push(...shots.map(c => ({ data: Buffer.from(c.data, "base64"), mimeType: c.mimeType })));
                const value = rowValue(answer.content[0].text, answer.isError ? undefined : tool, answer.isError ? undefined : args);
                results.push(answer.isError ? { tool, ok: false, error: value } : { tool, ok: true, result: value, ...(shots.length ? { images: shots.length } : {}) });
                if (answer.isError && stopOnError) break;
            }
            return { data: { results }, images, summary: { calls: results.length, failed: results.filter(r => !r.ok).length } };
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
        if (!schema) {
            const on = Object.keys(SCHEMAS).filter(isOn);
            return toResult(badInput(`unknown tool ${shown(name)}; tools: ${on.join(", ")}`, { suggest: suggest(name, on) }));
        }
        if (!isOn(name)) return errorResult("not-found", `tool "${name}" is in the "${GROUP_OF[name]}" group, which is off: start webengine-mcp / wetools with --caps ${GROUP_OF[name]} (or WETOOLS_CAPS=${GROUP_OF[name]})`);
        const parsed = schema.safeParse(coerceArgs(args ?? {}, PROPERTIES[name]));
        if (!parsed.success) return toResult(explain(name, parsed.error.issues, args));
        try {
            const file = OWN_FILE.has(name) ? undefined : parsed.data.file;
            const kind = name === "screenshot" ? "image" : "text";
            if (file !== undefined) output.check(file, kind);
            const { data, text: body, images = [], summary = {} } = await handlers[name](parsed.data);
            if (file !== undefined && kind === "image") return { content: [text({ file: output.write(file, images[0].data, kind), summary: data })] };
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
            return { name, description: DESCRIPTIONS[name], inputSchema, annotations: ANNOTATIONS[name], needsSession: NEEDS_SESSION.has(name) };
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
