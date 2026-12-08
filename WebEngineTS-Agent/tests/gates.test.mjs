// Phase 5 without a browser: the diff function, the pure gate helpers, and screenshot_compare / perf_check / capture_frames over a fake session.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { buildNote, checkGoldenName, comparePerf, ffmpegLine, frameNames, parsePerfBaseline, percentOf, perfMetrics } from "../src/gates.mjs";
import { compareRgba } from "../src/pixeldiff.mjs";
import { fakeToolbox, parse, PNG } from "./fakes.mjs";

const OTHER = Buffer.concat([PNG, Buffer.from([9])]);
const dataUrl = buffer => ({ ok: true, value: { dataUrl: `data:image/png;base64,${buffer.toString("base64")}`, width: 8, height: 6 } });
const PROFILE = { frames: 30, frameMs: { mean: 2, p95: 3 }, phases: {}, top: [], drawCalls: 10, triangles: 500, heapMb: 5 };
const MEMORY = { renderer: { textures: 4, estimatedTextureVramBytes: 8 * 1048576 } };
const solid = (w, h, [r, g, b, a = 255]) => Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => [r, g, b, a][i % 4]);

describe("compareRgba", () => {
    test("equal images have no differing pixels and a grey diff image", () => {
        const a = solid(4, 4, [10, 20, 30]);
        const { diffPixels, diff } = compareRgba(a, solid(4, 4, [10, 20, 30]), 4, 4, 0.1);
        assert.equal(diffPixels, 0);
        assert.equal(diff.length, 64);
        assert.equal(diff[3], 255);
    });

    test("one changed pixel counts once and is red in the diff; a tiny change stays under the threshold", () => {
        const a = solid(5, 5, [200, 200, 200]);
        const b = solid(5, 5, [200, 200, 200]);
        const at = (2 * 5 + 2) * 4;
        b.set([0, 0, 0, 255], at);
        const { diffPixels, diff } = compareRgba(a, b, 5, 5, 0.1);
        assert.equal(diffPixels, 1);
        assert.deepEqual([...diff.slice(at, at + 4)], [255, 0, 0, 255]);
        const slight = solid(5, 5, [200, 200, 200]);
        slight.set([203, 200, 200, 255], at);
        assert.equal(compareRgba(a, slight, 5, 5, 0.1).diffPixels, 0);
        assert.equal(compareRgba(a, slight, 5, 5, 0).diffPixels, 1);
    });

    test("a changed pixel on an anti-aliased edge is not counted, a solid block is", () => {
        const w = 7;
        const ramp = (shift = 0) => {
            const img = solid(w, w, [255, 255, 255]);
            for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (x + y + shift < w - 1) img.set([0, 0, 0, 255], (y * w + x) * 4);
            for (let y = 0; y < w; y++) img.set([128, 128, 128, 255], (y * w + (w - 1 - y + shift)) * 4);
            return img;
        };
        const moved = compareRgba(ramp(0), ramp(1), w, w, 0.1);
        const block = solid(w, w, [255, 255, 255]);
        const other = solid(w, w, [0, 0, 0]);
        assert.ok(moved.diffPixels < w * 2, `an edge moved by one pixel: ${moved.diffPixels}`);
        assert.equal(compareRgba(block, other, w, w, 0.1).diffPixels, w * w);
    });
});

describe("gate helpers", () => {
    test("checkGoldenName takes letters, digits, - and _ only", () => {
        for (const ok of ["a", "main-view_2", "A".repeat(64)]) checkGoldenName(ok);
        for (const bad of ["", "a/b", "..\\x", "a.b", "-a", "A".repeat(65), "a b"]) assert.throws(() => checkGoldenName(bad), e => e.code === "bad-input", bad);
    });

    test("percentOf rounds to four decimals", () => {
        assert.equal(percentOf(3, 8, 6), 6.25);
        assert.equal(percentOf(1, 960, 540), 0.0002);
        assert.equal(percentOf(0, 8, 6), 0);
    });

    test("comparePerf: exact counts, 1 % VRAM, times may rise by the tolerance and never fail by falling", () => {
        const base = { meanMs: 2, p95Ms: 4, drawCalls: 10, triangles: 500, textures: 4, vramMb: 100 };
        const ok = (actual, tol) => comparePerf(base, { ...base, ...actual }, tol, 0).filter(r => !r.ok).map(r => r.name);
        assert.deepEqual(ok({}), []);
        assert.deepEqual(ok({ meanMs: 2.5, p95Ms: 5 }), []);
        assert.deepEqual(ok({ meanMs: 2.6 }), ["meanMs"]);
        assert.deepEqual(ok({ meanMs: 2.6 }, 30), []);
        assert.deepEqual(ok({ meanMs: 0.1, p95Ms: 0.1 }), []);
        assert.deepEqual(ok({ drawCalls: 11, triangles: 501, textures: 5 }), ["drawCalls", "triangles", "textures"]);
        assert.deepEqual(ok({ vramMb: 100.9 }), []);
        assert.deepEqual(ok({ vramMb: 98.9 }), ["vramMb"]);
        assert.deepEqual(comparePerf(base, base).map(r => r.name), ["meanMs", "p95Ms", "drawCalls", "triangles", "textures", "vramMb"]);
        assert.deepEqual(comparePerf({ ...base, vramMb: 0 }, { ...base, vramMb: 0 }).find(r => r.name === "vramMb"), { name: "vramMb", baseline: 0, actual: 0, ok: true });
    });

    test("perfMetrics folds profile and memory into the baseline shape; a report without a renderer reads as zero", () => {
        assert.deepEqual(perfMetrics(PROFILE, MEMORY), { meanMs: 2, p95Ms: 3, drawCalls: 10, triangles: 500, textures: 4, vramMb: 8 });
        assert.equal(perfMetrics(PROFILE, {}).textures, 0);
    });

    test("parsePerfBaseline refuses text that is not JSON and a missing or mistyped field", () => {
        const good = { build: null, frames: 30, meanMs: 1, p95Ms: 2, drawCalls: 3, triangles: 4, textures: 5, vramMb: 6 };
        assert.deepEqual(parsePerfBaseline(JSON.stringify(good)), good);
        assert.throws(() => parsePerfBaseline("{"), e => e.code === "bad-input" && /not valid JSON/.test(e.message));
        assert.throws(() => parsePerfBaseline(JSON.stringify({ ...good, drawCalls: "3" })), e => e.code === "bad-input" && /drawCalls/.test(e.message));
        assert.throws(() => parsePerfBaseline(JSON.stringify({ ...good, frames: 0 })), e => e.code === "bad-input");
        assert.throws(() => parsePerfBaseline("null"), e => e.code === "bad-input");
    });

    test("buildNote is null for equal or unknown builds, a sentence for a different one", () => {
        const a = { version: "1", builtAt: 5 };
        assert.equal(buildNote(a, { ...a }, "golden"), null);
        assert.equal(buildNote(null, a, "golden"), null);
        assert.equal(buildNote(a, null, "golden"), null);
        assert.match(buildNote(a, { version: "2", builtAt: 6 }, "golden"), /golden was recorded on engine build 1 \(5\), this is 2 \(6\)/);
    });

    test("frameNames and ffmpegLine", () => {
        assert.deepEqual(frameNames(3), ["frame-0001.png", "frame-0002.png", "frame-0003.png"]);
        assert.equal(frameNames(300).at(-1), "frame-0300.png");
        assert.match(ffmpegLine("C:\\a b\\frames", 2), /^ffmpeg -framerate 30 -i "C:\/a b\/frames\/frame-%04d\.png" /);
        assert.match(ffmpegLine("x", 600), /-framerate 1 /);
    });
});

/** A fake toolbox with the groups on and the `folder` scenario open. */
async function opened(sessionOver = {}, src = "folder") {
    const t = fakeToolbox({ caps: ["control", "test", "profile"] }, { answers: { profile: { ok: true, value: PROFILE }, memory: { ok: true, value: MEMORY } }, ...sessionOver });
    assert.equal(parse(await t.toolbox.call("scenario_open", { src })).status, "open");
    const session = t.sessions[0];
    return { ...t, session, golden: join(t.root, "folder", "tests", "__golden__"), bridged: name => session.calls.filter(c => c[0] === name) };
}
const run = async (t, tool, args) => parse(await t.toolbox.call(tool, args));
const fails = async (t, tool, args) => {
    const r = await t.toolbox.call(tool, args);
    assert.equal(r.isError, true, `${tool} ${JSON.stringify(args)} should fail`);
    return parse(r);
};

describe("DW-5.1 screenshot_compare over a fake session", () => {
    test("DW-5.1 update writes the golden PNG and a sidecar {build, renderer, size}; the same frame then passes with 0 pixels and no files", async () => {
        const t = await opened();
        const updated = await run(t, "screenshot_compare", { name: "main", update: true });
        assert.deepEqual([updated.status, updated.updated, updated.diffPixels], ["pass", true, 0]);
        assert.deepEqual(readFileSync(join(t.golden, "main.png")), PNG);
        assert.deepEqual(JSON.parse(readFileSync(join(t.golden, "main.json"), "utf8")), { build: { version: "test", builtAt: 1 }, renderer: "software", size: { width: 8, height: 6 } });
        const same = await run(t, "screenshot_compare", { name: "main" });
        assert.deepEqual([same.status, same.diffPixels, same.diffPercent, same.files, same.note], ["pass", 0, 0, undefined, undefined]);
    });

    test("DW-5.1 a changed frame fails with the pixel count and writes <name>.actual.png and <name>.diff.png; maxDiffPercent above the diff passes and clears them", async () => {
        const t = await opened();
        await run(t, "screenshot_compare", { name: "main", update: true });
        t.session.answers.capture = dataUrl(OTHER);
        const failed = await run(t, "screenshot_compare", { name: "main" });
        assert.deepEqual([failed.status, failed.diffPixels, failed.diffPercent], ["fail", 3, 6.25]);
        assert.deepEqual(readFileSync(failed.files.actual), OTHER);
        assert.deepEqual(readFileSync(failed.files.diff), PNG);
        assert.deepEqual(readdirSync(t.golden).sort(), ["main.actual.png", "main.diff.png", "main.json", "main.png"]);
        const under = await run(t, "screenshot_compare", { name: "main", maxDiffPercent: 6.25 });
        assert.equal(under.status, "pass");
        assert.deepEqual(readdirSync(t.golden).sort(), ["main.json", "main.png"]);
        assert.equal((await run(t, "screenshot_compare", { name: "main", maxDiffPercent: 6 })).status, "fail");
        assert.equal((await run(t, "screenshot_compare", { name: "main", maxDiffPercent: 0 })).status, "fail");
    });

    test("DW-5.1 a golden from another build prints a note; so does another renderer", async () => {
        const t = await opened();
        await run(t, "screenshot_compare", { name: "main", update: true });
        const sidecar = join(t.golden, "main.json");
        writeFileSync(sidecar, JSON.stringify({ build: { version: "old", builtAt: 0 }, renderer: "gpu", size: { width: 8, height: 6 } }));
        const r = await run(t, "screenshot_compare", { name: "main" });
        assert.equal(r.status, "pass");
        assert.match(r.note, /golden was recorded on engine build old \(0\), this is test \(1\)/);
        assert.match(r.note, /rendered with gpu rendering, this is software/);
        writeFileSync(sidecar, "{not json");
        assert.match((await run(t, "screenshot_compare", { name: "main" })).note, /not valid JSON/);
    });

    test("DW-5.1 the first run without update is not-found, naming update, and takes no picture", async () => {
        const t = await opened();
        const e = await fails(t, "screenshot_compare", { name: "main" });
        assert.equal(e.code, "not-found");
        assert.match(e.message, /update: true/);
        assert.equal(t.bridged("capture").length, 0);
        assert.equal(existsSync(t.golden), false);
    });

    test("a golden of another size fails with both sizes, a full-frame count and the actual PNG only", async () => {
        const t = await opened();
        await run(t, "screenshot_compare", { name: "main", update: true });
        t.session.diffImages = async () => ({ ok: true, value: { width: 8, height: 6, black: false, sizeMismatch: { expected: { width: 4, height: 3 }, actual: { width: 8, height: 6 } } } });
        const r = await run(t, "screenshot_compare", { name: "main", maxDiffPercent: 100 });
        assert.deepEqual([r.status, r.diffPixels, r.diffPercent], ["fail", 48, 100]);
        assert.match(r.note, /golden is 4x3, the frame is 8x6/);
        assert.deepEqual(Object.keys(r.files), ["actual"]);
    });

    test("name with a path separator, a ZIP source and a missing session are refused before any picture", async () => {
        const t = await opened();
        for (const name of ["a/b", "..\\x", "../up", ""]) assert.equal((await fails(t, "screenshot_compare", { name, update: true })).code, "bad-input", name);
        const zip = await opened({}, "ok.zip");
        const e = await fails(zip, "screenshot_compare", { name: "main", update: true });
        assert.deepEqual([e.code, /scenario folder/.test(e.message)], ["bad-input", true]);
        assert.equal(zip.bridged("capture").length, 0);
        const none = fakeToolbox({ caps: ["test"] });
        assert.equal(parse(await none.toolbox.call("screenshot_compare", { name: "main" })).code, "no-session");
        assert.equal(existsSync(t.golden), false);
    });

    test("camera and object reach the bridge capture; a ref the session never saw is not-found; threshold is passed to the diff", async () => {
        const t = await opened();
        await run(t, "screenshot_compare", { name: "cam", camera: "Camera", threshold: 0.3, update: true });
        const [, options] = t.bridged("capture")[0];
        assert.deepEqual([options.camera, options.type, options.width], ["Camera", "png", 2048]);
        assert.deepEqual(JSON.parse(readFileSync(join(t.golden, "cam.json"), "utf8")).camera, "Camera");
        assert.equal((await fails(t, "screenshot_compare", { name: "o", object: "n99", update: true })).code, "not-found");
        assert.equal((await fails(t, "screenshot_compare", { name: "main", threshold: 2 })).code, "bad-input");
        assert.equal((await fails(t, "screenshot_compare", { name: "main", maxDiffPercent: 101 })).code, "bad-input");
    });

    test("P5 fix: the budget is checked on the exact share, not the rounded diffPercent", async () => {
        const t = await opened();
        await run(t, "screenshot_compare", { name: "main", update: true });
        // 10001 of 10 000 000 pixels is 0.10001%: it rounds to 0.1 for display but is over the 0.1 budget.
        t.session.diffImages = async () => ({ ok: true, value: { width: 4000, height: 2500, black: false, diffPixels: 10001, diffPng: PNG.toString("base64") } });
        const over = await run(t, "screenshot_compare", { name: "main" });
        assert.deepEqual([over.status, over.diffPercent], ["fail", 0.1]);
        t.session.diffImages = async () => ({ ok: true, value: { width: 4000, height: 2500, black: false, diffPixels: 10000, diffPng: PNG.toString("base64") } });
        assert.equal((await run(t, "screenshot_compare", { name: "main" })).status, "pass");
    });

    test("P5 fix: a tests/ link that leaves the scenario folder is refused before any folder is created behind it", async () => {
        const t = await opened();
        const target = join(t.outside, "elsewhere");
        mkdirSync(target);
        symlinkSync(target, join(t.root, "folder", "tests"), process.platform === "win32" ? "junction" : "dir");
        const e = await fails(t, "screenshot_compare", { name: "main", update: true });
        assert.equal(e.code, "bad-input");
        assert.match(e.message, /outside the scenario folder/);
        assert.deepEqual(readdirSync(target), []);
    });

    test("a golden path that is a folder is refused", async () => {
        const t = await opened();
        mkdirSync(join(t.golden, "main.png"), { recursive: true });
        const e = await fails(t, "screenshot_compare", { name: "main" });
        assert.equal(e.code, "bad-input");
        assert.match(e.message, /not a file/);
    });
});

describe("DW-5.2 an all-black capture is taken again once", () => {
    /** diffImages that calls the first `blackFor` captures black. */
    const blackFirst = blackFor => {
        let n = 0;
        return async (expected, actual) => ({ ok: true, value: { width: 8, height: 6, black: ++n <= blackFor, ...(expected === null ? {} : { diffPixels: 0 }) } });
    };

    test("DW-5.2 black then a real frame: two captures, the second is kept, a note says so", async () => {
        const t = await opened({ diffImages: blackFirst(1) });
        const r = await run(t, "screenshot_compare", { name: "main", update: true });
        assert.equal(t.bridged("capture").length, 2);
        assert.match(r.note, /first capture was all black and was taken again/);
        assert.equal(existsSync(join(t.golden, "main.png")), true);
    });

    test("DW-5.2 black twice: still only one retry, and the note says the frame is black", async () => {
        const t = await opened({ diffImages: blackFirst(5) });
        const r = await run(t, "screenshot_compare", { name: "main", update: true });
        assert.equal(t.bridged("capture").length, 2);
        assert.match(r.note, /all black, also after one retry/);
    });

    test("DW-5.2 a retry waits two frames on a running loop and none on a paused one; a normal frame is captured once", async () => {
        const running = await opened({ diffImages: blackFirst(1) });
        await run(running, "screenshot_compare", { name: "main", update: true });
        assert.deepEqual(running.session.calls.filter(c => c[0] === "frames"), [["frames", 2]]);
        const paused = await opened({ diffImages: blackFirst(1) });
        await run(paused, "pause", {});
        await run(paused, "screenshot_compare", { name: "main", update: true });
        assert.equal(paused.session.calls.filter(c => c[0] === "frames").length, 0);
        const fine = await opened();
        await run(fine, "screenshot_compare", { name: "main", update: true });
        assert.equal(fine.bridged("capture").length, 1);
    });

    test("a page that cannot decode the picture is not-supported; a lost browser is session-lost", async () => {
        const t = await opened({ diffImages: async () => ({ ok: false, code: "error", message: "diffImages failed: cannot decode the image" }) });
        assert.equal((await fails(t, "screenshot_compare", { name: "main", update: true })).code, "not-supported");
        const slow = await opened({ diffImages: async () => ({ ok: false, code: "error", message: "diffImages did not answer within 5 ms" }) });
        assert.equal((await fails(slow, "screenshot_compare", { name: "main", update: true })).code, "timeout");
        const lost = await opened({ diffImages: async () => ({ ok: false, code: "error", message: "page closed" }) });
        assert.equal((await fails(lost, "screenshot_compare", { name: "main", update: true })).code, "session-lost");
    });
});

describe("DW-5.3 perf_check over a fake session", () => {
    const answers = over => ({ answers: { profile: { ok: true, value: { ...PROFILE, ...over } }, memory: { ok: true, value: MEMORY } } });
    const baselineFile = t => join(t.root, "folder", "tests", "perf.baseline.json");
    const closed = () => fakeToolbox({ caps: ["profile"] }, answers({}));

    test("DW-5.3 update writes the baseline; the same numbers pass; one more draw call fails naming drawCalls", async () => {
        const t = closed();
        const wrote = parse(await t.toolbox.call("perf_check", { src: "folder", update: true }));
        assert.deepEqual([wrote.status, wrote.updated], ["pass", true]);
        assert.deepEqual(JSON.parse(readFileSync(baselineFile(t), "utf8")), { build: { version: "test", builtAt: 1 }, frames: 300, meanMs: 2, p95Ms: 3, drawCalls: 10, triangles: 500, textures: 4, vramMb: 8 });
        const same = parse(await t.toolbox.call("perf_check", { src: "folder" }));
        assert.equal(same.status, "pass");
        assert.deepEqual(same.metrics.map(m => m.name), ["meanMs", "p95Ms", "drawCalls", "triangles", "textures", "vramMb"]);
        assert.ok(same.metrics.every(m => m.ok));
        t.sessions[0].answers.profile = { ok: true, value: { ...PROFILE, drawCalls: 11 } };
        const worse = parse(await t.toolbox.call("perf_check", { src: "folder" }));
        assert.deepEqual([worse.status, worse.failed], ["fail", ["drawCalls"]]);
        assert.deepEqual(worse.metrics.find(m => m.name === "drawCalls"), { name: "drawCalls", baseline: 10, actual: 11, ok: false });
    });

    test("frames default to the baseline's, an explicit count differs with a note, tolerancePercent loosens the times", async () => {
        const t = closed();
        await t.toolbox.call("perf_check", { src: "folder", update: true, frames: 30 });
        const profileCalls = () => t.sessions[0].calls.filter(c => c[0] === "profile").map(c => c[1]);
        await t.toolbox.call("perf_check", { src: "folder" });
        assert.deepEqual(profileCalls(), [30, 30]);
        const other = parse(await t.toolbox.call("perf_check", { src: "folder", frames: 10 }));
        assert.match(other.note, /baseline measured 30 frames, this run 10/);
        t.sessions[0].answers.profile = { ok: true, value: { ...PROFILE, frameMs: { mean: 2.6, p95: 3 } } };
        assert.deepEqual(parse(await t.toolbox.call("perf_check", { src: "folder", floorMs: 0 })).failed, ["meanMs"]);
        assert.equal(parse(await t.toolbox.call("perf_check", { src: "folder", floorMs: 0, tolerancePercent: 40 })).status, "pass");
    });

    test("a frame time passes on the absolute floor (2 ms default, floorMs sets it) even beyond the percent tolerance", async () => {
        const t = closed();
        await t.toolbox.call("perf_check", { src: "folder", update: true });
        const slower = mean => { t.sessions[0].answers.profile = { ok: true, value: { ...PROFILE, frameMs: { mean, p95: 3 } } }; };
        slower(3.9);
        assert.equal(parse(await t.toolbox.call("perf_check", { src: "folder" })).status, "pass", "+1.9 ms is within the 2 ms floor");
        slower(4.1);
        assert.deepEqual(parse(await t.toolbox.call("perf_check", { src: "folder" })).failed, ["meanMs"]);
        assert.equal(parse(await t.toolbox.call("perf_check", { src: "folder", floorMs: 3 })).status, "pass");
        assert.deepEqual(parse(await t.toolbox.call("perf_check", { src: "folder", floorMs: 0 })).failed, ["meanMs"]);
        const cold = actual => comparePerf({ meanMs: 0.3, p95Ms: 0.5 }, actual).filter(m => !m.ok && m.name.endsWith("Ms")).map(m => m.name);
        assert.deepEqual(cold({ meanMs: 1.4, p95Ms: 2.4 }), [], "a sub-millisecond baseline tolerates 2 ms of noise");
        assert.deepEqual(cold({ meanMs: 1.4, p95Ms: 5.9 }), ["p95Ms"], "a real spike still fails")
    });

    test("a baseline from another build prints a note", async () => {
        const t = closed();
        await t.toolbox.call("perf_check", { src: "folder", update: true });
        const file = baselineFile(t);
        writeFileSync(file, readFileSync(file, "utf8").replace('"version": "test"', '"version": "older"'));
        assert.match(parse(await t.toolbox.call("perf_check", { src: "folder" })).note, /baseline was recorded on engine build older/);
    });

    test("no baseline is not-found and opens no browser; a ZIP, a bad baseline path and a corrupt file are bad-input", async () => {
        const t = closed();
        const missing = parse(await t.toolbox.call("perf_check", { src: "folder" }));
        assert.equal(missing.code, "not-found");
        assert.match(missing.message, /update: true/);
        assert.equal(t.sessions.length, 0);
        const zip = parse(await t.toolbox.call("perf_check", { src: "ok.zip", update: true }));
        assert.deepEqual([zip.code, t.sessions.length], ["bad-input", 0]);
        for (const baseline of ["../x.json", "/etc/x.json", "C:\\x.json", "tests/x.txt", "a/../../b.json"]) {
            assert.equal(parse(await t.toolbox.call("perf_check", { src: "folder", baseline, update: true })).code, "bad-input", baseline);
        }
        mkdirSync(join(t.root, "folder", "tests"), { recursive: true });
        writeFileSync(baselineFile(t), '{"frames": 1}');
        assert.equal(parse(await t.toolbox.call("perf_check", { src: "folder" })).code, "bad-input");
        assert.equal(t.sessions.length, 0);
        assert.equal(parse(await t.toolbox.call("perf_check", { src: "../outside" })).code, "bad-input");
    });

    test("a named baseline file is used; a scenario that fails to load answers its failure", async () => {
        const t = closed();
        await t.toolbox.call("perf_check", { src: "folder", update: true, baseline: "perf/ci.json" });
        assert.equal(existsSync(join(t.root, "folder", "perf", "ci.json")), true);
        assert.equal(parse(await t.toolbox.call("perf_check", { src: "folder", baseline: "perf/ci.json" })).status, "pass");
        const broken = fakeToolbox({ caps: ["profile"] }, { loadResult: { ok: false, code: "load-error", message: "boom" } });
        const r = parse(await broken.toolbox.call("perf_check", { src: "folder", update: true }));
        assert.deepEqual([r.status, r.message], ["load-failed", "boom"]);
    });

    test("perf_check cannot run inside a batch", async () => {
        const t = closed();
        const r = await t.toolbox.call("batch", { calls: [{ tool: "perf_check", args: { src: "folder", update: true } }] });
        assert.equal(r.isError, true);
        assert.match(parse(r).message, /perf_check/);
        assert.equal(t.sessions.length, 0);
    });
});

describe("DW-5.4 capture_frames over a fake session", () => {
    const pausedToolbox = async over => {
        const t = await opened(over);
        await run(t, "pause", {});
        return t;
    };
    const stepCalls = t => t.session.calls.filter(c => c[0] === "step").map(c => c[1]);

    test("DW-5.4 5 frames at every=2: 5 numbered files, the loop advanced by 10, an ffmpeg line", async () => {
        const t = await pausedToolbox();
        const r = await run(t, "capture_frames", { every: 2, count: 5, dir: "frames" });
        assert.deepEqual(readdirSync(join(t.root, "frames")), ["frame-0001.png", "frame-0002.png", "frame-0003.png", "frame-0004.png", "frame-0005.png"]);
        assert.deepEqual([r.files, r.dir], [5, join(t.root, "frames")]);
        assert.deepEqual(stepCalls(t), [0, 2, 2, 2, 2, 2]);
        assert.equal(t.bridged("capture").length, 5);
        assert.match(r.ffmpeg, /^ffmpeg -framerate 30 -i ".*\/frames\/frame-%04d\.png"/);
        assert.deepEqual(readFileSync(join(t.root, "frames", "frame-0003.png")), PNG);
    });

    test("DW-5.4 count 301 is bad-input and nothing runs; 300 is accepted by the schema", async () => {
        const t = await pausedToolbox();
        const e = await fails(t, "capture_frames", { every: 1, count: 301, dir: "f" });
        assert.equal(e.code, "bad-input");
        assert.match(e.message, /1\.\.300/);
        assert.equal(stepCalls(t).length, 0);
        assert.equal((await run(t, "capture_frames", { every: 1, count: 300, dir: "f" })).files, 300);
        assert.equal((await fails(t, "capture_frames", { every: 0, count: 1, dir: "f" })).code, "bad-input");
    });

    test("a running loop is not-supported, naming pause; no session is no-session", async () => {
        const t = await opened();
        const e = await fails(t, "capture_frames", { every: 1, count: 1, dir: "f" });
        assert.equal(e.code, "not-supported");
        assert.match(e.message, /pause/);
        const none = fakeToolbox({ caps: ["control"] });
        assert.equal(parse(await none.toolbox.call("capture_frames", { every: 1, count: 1, dir: "f" })).code, "no-session");
    });

    test("a dir outside the roots, with .., or an existing frame is bad-input before any frame runs", async () => {
        const t = await pausedToolbox();
        for (const dir of ["../escape", t.outside, "a/../../b", "C:\\x"]) assert.equal((await fails(t, "capture_frames", { every: 1, count: 2, dir })).code, "bad-input", dir);
        mkdirSync(join(t.root, "taken"));
        writeFileSync(join(t.root, "taken", "frame-0002.png"), "x");
        const e = await fails(t, "capture_frames", { every: 1, count: 3, dir: "taken" });
        assert.equal(e.code, "bad-input");
        assert.match(e.message, /already exists/);
        assert.equal(stepCalls(t).length, 0);
        assert.deepEqual(readdirSync(join(t.root, "taken")), ["frame-0002.png"]);
    });

    test("a frame that throws ends the run with what was written and the error", async () => {
        let n = 0;
        const t = await pausedToolbox();
        const original = t.session.bridge;
        t.session.bridge = async (method, ...args) => (method === "step" && args[0] > 0 && ++n === 3 ? { ok: true, value: { frame: 12, ran: 1, error: { frame: 12, message: "boom" } } } : original(method, ...args));
        const r = await run(t, "capture_frames", { every: 2, count: 5, dir: "frames" });
        assert.deepEqual([r.files, r.error.message, r.frame], [2, "boom", 12]);
        assert.equal(readdirSync(join(t.root, "frames")).length, 2);
    });

    test("capture_frames runs inside a batch and the file answer carries no image", async () => {
        const t = await pausedToolbox();
        const r = parse(await t.toolbox.call("batch", { calls: [{ tool: "capture_frames", args: { every: 1, count: 2, dir: "b" } }] }));
        assert.deepEqual([r.results[0].ok, r.results[0].result.files, r.results[0].images], [true, 2, undefined]);
    });
});
