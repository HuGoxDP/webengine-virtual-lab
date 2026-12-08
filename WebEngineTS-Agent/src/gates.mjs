// Pure parts of the visual and performance gates: golden names, the perf baseline and its comparison, the ffmpeg line. No session in here.
import { z } from "zod";
import { AgentError } from "./source.mjs";

export const GOLDEN_DIR = "tests/__golden__";
export const DEFAULT_BASELINE = "tests/perf.baseline.json";
export const DEFAULT_THRESHOLD = 0.1;
export const DEFAULT_MAX_DIFF_PERCENT = 0.1;
export const DEFAULT_PERF_FRAMES = 300;
export const DEFAULT_FLOOR_MS = 2;
export const DEFAULT_TOLERANCE_PERCENT = 25;
export const MAX_CAPTURE_FRAMES = 300;
export const GOLDEN_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const VRAM_TOLERANCE = 0.01;
const FPS = 60;

const bad = message => new AgentError("bad-input", message);

/** @throws {AgentError} bad-input: not 1 to 64 letters, digits, - or _ (so no path separators) */
export function checkGoldenName(name) {
    if (!GOLDEN_NAME.test(name)) throw bad(`name must be 1 to 64 letters, digits, - or _ (it becomes ${GOLDEN_DIR}/<name>.png; no path separators), got ${JSON.stringify(name)}`);
}

/** Folder-relative paths of a golden's files. */
export const goldenFiles = name => ({ golden: `${GOLDEN_DIR}/${name}.png`, sidecar: `${GOLDEN_DIR}/${name}.json`, actual: `${GOLDEN_DIR}/${name}.actual.png`, diff: `${GOLDEN_DIR}/${name}.diff.png` });

/** `diffPixels` as a percent of the image, rounded to 4 decimals. */
export const percentOf = (diffPixels, width, height) => Math.round((diffPixels / (width * height)) * 1e6) / 1e4;

/** A short text for a build stamp ({version, builtAt}). */
export const buildText = build => (build ? `${build.version}${build.builtAt === undefined ? "" : ` (${build.builtAt})`}` : "unknown");

/** The note for a golden or baseline recorded on another engine build; null when they match or either is unknown. */
export function buildNote(recorded, now, what) {
    if (!recorded || !now || (recorded.version === now.version && recorded.builtAt === now.builtAt)) return null;
    return `the ${what} was recorded on engine build ${buildText(recorded)}, this is ${buildText(now)}; a difference may come from the engine`;
}

const num = z.number().finite().min(0);
const PERF_BASELINE = z.object({
    build: z.object({ version: z.string(), builtAt: z.union([z.string(), z.number()]).optional() }).nullable(),
    frames: z.number().int().min(1),
    meanMs: num, p95Ms: num, drawCalls: num.int(), triangles: num.int(), textures: num.int(), vramMb: num,
});

/**
 * @param {string} text the baseline file
 * @throws {AgentError} bad-input: not JSON or a field missing or of the wrong type
 */
export function parsePerfBaseline(text) {
    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw bad(`the perf baseline is not valid JSON: ${e.message}`);
    }
    const parsed = PERF_BASELINE.safeParse(data);
    if (!parsed.success) throw bad(`not a valid perf baseline: ${parsed.error.issues.slice(0, 3).map(i => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
    return parsed.data;
}

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

/** The measured numbers of a perf run: the bridge `profile` summary and `memory` report folded into the baseline's shape. */
export function perfMetrics(profile, memory) {
    const r = memory.renderer ?? {};
    return {
        meanMs: profile.frameMs.mean, p95Ms: profile.frameMs.p95, drawCalls: profile.drawCalls, triangles: profile.triangles,
        textures: r.textures ?? 0, vramMb: round((r.estimatedTextureVramBytes ?? 0) / 1048576, 2),
    };
}

/**
 * Compares a run with its baseline: draw calls, triangles and textures exactly, VRAM within 1 %, the two times may rise by `tolerancePercent`
 * or by `floorMs` (the noise floor of a tiny scene: a time passes when either allowance holds).
 * @returns {{ name: string, baseline: number, actual: number, ok: boolean }[]}
 */
export function comparePerf(baseline, actual, tolerancePercent = DEFAULT_TOLERANCE_PERCENT, floorMs = DEFAULT_FLOOR_MS) {
    const slower = name => actual[name] <= baseline[name] * (1 + tolerancePercent / 100) || actual[name] - baseline[name] <= floorMs;
    const checks = {
        meanMs: slower, p95Ms: slower,
        drawCalls: n => actual[n] === baseline[n], triangles: n => actual[n] === baseline[n], textures: n => actual[n] === baseline[n],
        vramMb: n => Math.abs(actual[n] - baseline[n]) <= baseline[n] * VRAM_TOLERANCE,
    };
    return Object.entries(checks).map(([name, ok]) => ({ name, baseline: baseline[name], actual: actual[name], ok: ok(name) }));
}

/** `n` zero-padded names `frame-0001.png`. */
export const frameNames = n => Array.from({ length: n }, (_, i) => `frame-${String(i + 1).padStart(4, "0")}.png`);

/** An ffmpeg command line for the frames of `dir` (never run; the user's shell quotes it). */
export function ffmpegLine(dir, every) {
    const rate = Math.max(1, Math.round(FPS / every));
    return `ffmpeg -framerate ${rate} -i "${dir.replace(/\\/g, "/")}/frame-%04d.png" -c:v libx264 -pix_fmt yuv420p "${dir.replace(/\\/g, "/")}/frames.mp4"`;
}
