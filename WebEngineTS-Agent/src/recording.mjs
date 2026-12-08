// Record / replay: the recording file (schema, checks), the stepping loop both sides share, and the test generator. No session in here.
import { z } from "zod";
import { FINDING_KINDS } from "./explore.mjs";
import { AgentError } from "./source.mjs";

export const FORMAT_VERSION = 1;
export const MAX_TRACKED = 20;
export const DEFAULT_EVERY = 30;
export const DEFAULT_SEED = 1;
export const MAX_RECORDING_BYTES = 16 * 1024 * 1024;
const MAX_EVENTS = 100_000;
const MAX_ROWS = 200_000;
const DT_EPSILON = 1e-9;
/** Frames a test may run before scenario_test's default budget ends it. */
export const TEST_DEFAULT_FRAMES = 3600;
export const TEST_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const bad = message => new AgentError("bad-input", message);
const unsupported = message => new AgentError("not-supported", message);

/** The pose of a tracked object at one checkpoint; null parts mean the object was not there. */
const vec = length => z.array(z.number()).length(length).nullable();
const ROW = z.object({ f: z.number().int().min(0), path: z.string().min(1).max(2000), position: vec(3), rotation: vec(4), scale: vec(3), active: z.boolean().nullable().optional() });

/** @param {z.ZodTypeAny} inputEvent the tool's input event schema, so a replayed event is checked like a live one */
const recordingSchema = inputEvent => z.object({
    version: z.literal(FORMAT_VERSION),
    scenario: z.string().min(1).max(500),
    src: z.string().max(4096),
    build: z.object({ version: z.string().optional(), builtAt: z.union([z.string(), z.number()]).optional() }).nullable(),
    seed: z.number().int(),
    dt: z.number().gt(0).max(10),
    checkpointEvery: z.number().int().min(1).max(100_000),
    events: z.array(z.discriminatedUnion("call", [
        z.object({ f: z.number().int().min(0), call: z.literal("input"), args: z.strictObject({ events: z.array(inputEvent).min(1).max(1000) }) }),
        z.object({ f: z.number().int().min(0), call: z.literal("step"), args: z.strictObject({ n: z.number().int().min(1).max(10000), dt: z.number().min(0).optional() }) }),
        z.object({ f: z.number().int().min(0), call: z.literal("click"), args: z.strictObject({ id: z.string().min(1).max(2000) }) }),
    ])).max(MAX_EVENTS),
    checkpoints: z.array(ROW).max(MAX_ROWS),
    expect: z.strictObject({ kind: z.enum(FINDING_KINDS), message: z.string().max(2000) }).optional(),
});

/**
 * @param {string} text the file's contents
 * @param {z.ZodTypeAny} inputEvent
 * @throws {AgentError} bad-input: not JSON, another schema version, or a field of the wrong shape
 */
export function parseRecording(text, inputEvent) {
    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw bad(`the recording is not valid JSON: ${e.message}`);
    }
    if (data === null || typeof data !== "object" || data.version !== FORMAT_VERSION) {
        throw bad(`schema version mismatch: the recording has version ${JSON.stringify(data?.version)}, this tool reads version ${FORMAT_VERSION}`);
    }
    const parsed = recordingSchema(inputEvent).safeParse(data);
    if (!parsed.success) {
        const issues = parsed.error.issues.slice(0, 3).map(i => `${i.path.join(".") || "(root)"}: ${i.message}`);
        throw bad(`not a valid recording: ${issues.join("; ")}`);
    }
    return parsed.data;
}

/**
 * Runs frames from `cur` to `target` in chunks that end at every stop `nextStop(cur)` names, calling `onFrame(frame)` after each chunk
 * (a `false` answer ends the run). A frame that threw ends it too, with its `error`.
 * @param {{ cur: number, target: number, dt?: number, step: (n: number, dt?: number) => Promise<{ frame: number, error?: object }>, nextStop: (cur: number) => number, onFrame: (frame: number) => Promise<boolean|void> }} p
 *   `step` answers the frame as a count since the run began
 * @returns {Promise<{ cur: number, error?: object, stopped: boolean }>}
 */
export async function advance({ cur, target, dt, step, nextStop, onFrame }) {
    while (cur < target) {
        const goal = Math.min(target, nextStop(cur));
        const answer = await step(goal - cur, dt);
        if (!answer.error && !(answer.frame > cur)) throw new Error(`step did not advance the frame (${cur} -> ${answer.frame})`);
        cur = Math.max(cur, answer.frame);
        const go = await onFrame(cur);
        if (answer.error) return { cur, error: answer.error, stopped: false };
        if (go === false) return { cur, stopped: true };
    }
    return { cur, stopped: false };
}

const POSE_FIELDS = [["position", ["x", "y", "z"]], ["rotation", ["x", "y", "z", "w"]], ["scale", ["x", "y", "z"]]];
const poseOf = world => (world ? { position: world.position, rotation: world.rotation, scale: world.scale } : { position: null, rotation: null, scale: null });

/** A checkpoint row for `path` from a bridge `world` pose (null: the object is not there) and its activeSelf (omitted when the bridge gave none). */
export const rowOf = (f, path, world, active) => ({ f, path, ...poseOf(world), ...(typeof active === "boolean" ? { active } : {}) });

/** The first difference between a recorded row and the live pose (and activeSelf, when the row has one), compared exactly; null when they are equal. */
export function firstDifference(row, world, active) {
    const live = poseOf(world);
    const had = row.position !== null;
    if (had !== (live.position !== null)) return { f: row.f, path: row.path, field: "exists", expected: had, actual: !had };
    if (!had) return null;
    if (typeof row.active === "boolean" && typeof active === "boolean" && row.active !== active) return { f: row.f, path: row.path, field: "active", expected: row.active, actual: active };
    for (const [field, axes] of POSE_FIELDS) {
        const i = axes.findIndex((_, k) => row[field][k] !== live[field]?.[k]);
        if (i >= 0) return { f: row.f, path: row.path, field: `${field}.${axes[i]}`, expected: row[field][i], actual: live[field]?.[i] ?? null };
    }
    return null;
}

const near = 4;

/**
 * The text of a `tests/<name>.ts` that plays the recording with t.press / t.frames / t.click and checks every checkpoint.
 * @throws {AgentError} not-supported: a step with another dt, pointer or wheel input, a key held across other input, a key never released
 */
export function testSource(rec, name, fileLabel) {
    const bumpy = rec.events.find(e => e.call === "step" && e.args.dt !== undefined && Math.abs(e.args.dt - rec.dt) > DT_EPSILON);
    if (bumpy) throw unsupported(`the step at frame ${bumpy.f} ran with dt ${bumpy.args.dt}, but a test steps at the fixed timestep (${rec.dt}); record again without dt`);

    const items = [];
    const inputs = rec.events.flatMap((e, order) => (e.call === "input" ? e.args.events.map(ev => ({ ...ev, f: e.f, order })) : []));
    for (const [i, ev] of inputs.entries()) {
        if (ev.type === "keyup") {
            if (!inputs.slice(0, i).some(p => p.type === "keydown" && p.key === ev.key)) throw unsupported(`keyup ${ev.key} at frame ${ev.f} has no keydown`);
            continue;
        }
        if (ev.type !== "keydown") throw unsupported(`a ${ev.type} event at frame ${ev.f} cannot be written with t.press or t.click; only keys and UI clicks become a test`);
        const up = inputs.findIndex((o, j) => j > i && o.type === "keyup" && o.key === ev.key);
        if (up < 0) throw unsupported(`key ${ev.key} pressed at frame ${ev.f} is never released`);
        if (inputs.slice(i + 1, up).some(o => o.key !== ev.key) || rec.events.some(e => e.call === "click" && e.f >= ev.f && e.f <= inputs[up].f)) {
            throw unsupported(`key ${ev.key} is held at frame ${ev.f} while other input happens; t.press cannot overlap`);
        }
        const hold = Math.max(1, inputs[up].f - ev.f);
        items.push({ at: ev.f, kind: 1, code: `await t.press(${JSON.stringify(ev.key)}${hold === 1 ? "" : `, ${hold}`});`, frames: hold + 1 });
    }
    for (const e of rec.events) {
        if (e.call === "click") items.push({ at: e.f, kind: 1, code: `await t.click(${JSON.stringify(e.args.id)});`, frames: 2 });
        if (e.call === "step") items.push({ at: e.f + e.args.n, kind: 2, code: null, frames: 0 });
    }
    for (const c of rec.checkpoints.filter(r => r.position)) {
        items.push({ at: c.f, kind: 0, code: `check(t, ${JSON.stringify(c.path)}, ${JSON.stringify(c.position)}, ${JSON.stringify(c.rotation)}, ${JSON.stringify(c.scale)});`, frames: 0, mark: c.f });
    }
    items.sort((a, b) => a.at - b.at || a.kind - b.kind);

    const body = [];
    let g = 0;
    let marked = -1;
    for (const item of items) {
        if (item.at > g) {
            body.push(`    await t.frames(${item.at - g});`);
            g = item.at;
        }
        if (item.mark !== undefined && item.mark !== marked) {
            body.push(`    // frame ${item.mark}`);
            marked = item.mark;
        }
        if (item.code) body.push(`    ${item.code}`);
        g += item.frames;
    }
    const lines = [
        `// Written by replay_to_test from ${fileLabel}: scenario ${JSON.stringify(rec.scenario)}, seed ${rec.seed}, ${g} frames.`,
        "// It expects a freshly opened scenario: run it alone (scenario_test names). Awake runs before the seed, and Math.random is not seeded.",
        'import { Random, ScenarioTest } from "WebEngineTS";',
        'import type { TestContext } from "WebEngineTS";',
        "",
        "function check(t: TestContext, path: string, position: number[], rotation: number[], scale: number[]): void {",
        "    const tr = t.find(path).transform;",
        "    const q = tr.rotation;",
        "    const live = [[tr.position.x, tr.position.y, tr.position.z], [q.x, q.y, q.z, q.w], [tr.lossyScale.x, tr.lossyScale.y, tr.lossyScale.z]];",
        "    [position, rotation, scale].forEach((want, k) => want.forEach((v, i) => t.expect(live[k][i]).toBeCloseTo(v, " + near + ")));",
        "}",
        "",
        `ScenarioTest.define(${JSON.stringify(name)}, async t => {`,
        `    Random.seed(${rec.seed});`,
        ...body,
        "});",
        "",
    ];
    return { text: lines.join("\n"), frames: g };
}

/** The file's text: the header on one line per key, every event and checkpoint row on a line of its own. */
export function serializeRecording(doc) {
    const { events, checkpoints, ...head } = doc;
    const list = rows => (rows.length ? `[\n${rows.map(r => `    ${JSON.stringify(r)}`).join(",\n")}\n  ]` : "[]");
    const lead = Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
    return `{\n${[...lead, `  "events": ${list(events)}`, `  "checkpoints": ${list(checkpoints)}`].join(",\n")}\n}\n`;
}
