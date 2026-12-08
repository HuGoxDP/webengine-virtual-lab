// DW-6.1: `wetools doctor` over temp folders and a fake chromium; no real browser needed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import { formatDoctor, readBuildInfo, runDoctor } from "../src/doctor.mjs";
import { findPlaywright } from "../src/playwright.mjs";
import { main } from "../src/wetools.mjs";

const temp = () => realpathSync.native(mkdtempSync(join(tmpdir(), "wetools-doctor-test-")));
const BUNDLE = 'const vf="1.2.3-local.9",xf=!vf.startsWith("__"),Sf=Object.freeze({version:xf?vf:"0.0.0-source",builtAt:xf?"2026-01-02T03:04:05.000Z":null,isBuild:xf});';

/** An engine folder holding a bundle and its d.ts. */
function engineDir(bundle = BUNDLE) {
    const dir = temp();
    writeFileSync(join(dir, "WebEngineTS.standalone.js"), bundle);
    writeFileSync(join(dir, "WebEngineTS.d.ts"), "");
    return dir;
}

/** An e2e folder that findPlaywright accepts, a ScenarioCreator with --with-tests and an api.json: a healthy environment. */
function healthyEnv() {
    const e2e = temp();
    mkdirSync(join(e2e, "node_modules", "playwright"), { recursive: true });
    writeFileSync(join(e2e, "node_modules", "playwright", "package.json"), "{}");
    const creator = temp();
    writeFileSync(join(creator, "build-package.mjs"), "// flags: --with-tests");
    const api = join(temp(), "api.json");
    writeFileSync(api, "{}");
    return { PLAYWRIGHT_E2E_DIR: e2e, WETOOLS_SCENARIO_CREATOR: creator, WETOOLS_API_JSON: api };
}

/** A chromium whose launches succeed (or all fail with `failure`). */
const chromium = failure => ({
    async launchPersistentContext() {
        if (failure) throw new Error(`${failure}\n  detail`);
        return { close: async () => {} };
    },
});
const byId = report => Object.fromEntries(report.checks.map(c => [c.id, c]));

describe("readBuildInfo", () => {
    test("reads version and builtAt from the minified BuildInfo literal", () => {
        assert.deepEqual(readBuildInfo(BUNDLE), { version: "1.2.3-local.9", builtAt: "2026-01-02T03:04:05.000Z" });
        assert.deepEqual(readBuildInfo(BUNDLE.replaceAll("vf", "$v")), { version: "1.2.3-local.9", builtAt: "2026-01-02T03:04:05.000Z" });
    });

    test("a bundle without the literal gives nulls", () => {
        assert.deepEqual(readBuildInfo("console.log(1)"), { version: null, builtAt: null });
    });
});

describe("DW-6.1 doctor", () => {
    test("healthy install: every check passes, the bundle's version and build time are reported", async () => {
        const report = await runDoctor({ env: healthyEnv(), engineDir: engineDir(), loadPlaywrightFn: () => ({ chromium: chromium() }) });
        assert.equal(report.ok, true);
        assert.deepEqual(report.checks.map(c => c.ok), report.checks.map(() => true));
        assert.match(byId(report).engine.detail, /version 1\.2\.3-local\.9, built 2026-01-02T03:04:05\.000Z/);
        assert.match(byId(report).browser.detail, /starts/);
        assert.match(formatDoctor(report), /doctor: ready/);
    });

    test("DW-6.1 no engine bundle: names the missing file and `npm run release:local`, not ok", async () => {
        const empty = temp();
        const report = await runDoctor({ env: healthyEnv(), engineDir: empty, loadPlaywrightFn: () => ({ chromium: chromium() }) });
        const engine = byId(report).engine;
        assert.deepEqual([report.ok, engine.ok, engine.blocking], [false, false, true]);
        assert.ok(engine.detail.includes(join(empty, "WebEngineTS.standalone.js")));
        assert.match(engine.fix, /npm run release:local/);
        assert.match(formatDoctor(report), /FAIL engine:[^\n]*\n {5}fix: cd WebEngineTS && npm run release:local/);
    });

    test("DW-6.1 no browser starts: the three remedies, not ok", async () => {
        const report = await runDoctor({ env: healthyEnv(), engineDir: engineDir(), loadPlaywrightFn: () => ({ chromium: chromium("Executable doesn't exist") }) });
        const browser = byId(report).browser;
        assert.deepEqual([report.ok, browser.ok, browser.blocking], [false, false, true]);
        assert.match(browser.detail, /Executable doesn't exist/);
        for (const remedy of [/Microsoft Edge/, /npx playwright install chromium/, /WETOOLS_BROWSER_PATH/]) assert.match(browser.fix, remedy);
    });

    test("--no-launch skips the probe and never loads Playwright", async () => {
        const report = await runDoctor({ env: healthyEnv(), engineDir: engineDir(), launch: false, loadPlaywrightFn: () => { throw new Error("must not load"); } });
        assert.equal(report.ok, true);
        assert.match(byId(report).browser.detail, /skipped/);
    });

    test("a playwright that cannot load is reported as a launch failure, not thrown", async () => {
        const report = await runDoctor({ env: healthyEnv(), engineDir: engineDir(), loadPlaywrightFn: () => { throw new Error("cannot load playwright"); } });
        assert.deepEqual([report.ok, byId(report).browser.ok], [false, false]);
        assert.match(byId(report).browser.detail, /cannot load playwright/);
    });

    test("missing ScenarioCreator, one without --with-tests, and a missing api.json are warnings: ok stays true, each with a fix", async () => {
        const env = healthyEnv();
        const noCreator = await runDoctor({ env: { ...env, WETOOLS_SCENARIO_CREATOR: temp(), WETOOLS_API_JSON: join(temp(), "none.json") }, engineDir: engineDir(), launch: false });
        assert.equal(noCreator.ok, true);
        assert.deepEqual([byId(noCreator)["scenario-creator"].ok, byId(noCreator)["api-json"].ok], [false, false]);
        assert.match(byId(noCreator)["scenario-creator"].fix, /WETOOLS_SCENARIO_CREATOR/);
        assert.match(byId(noCreator)["api-json"].fix, /docs:ai/);
        const old = temp();
        writeFileSync(join(old, "build-package.mjs"), "// old packer");
        const oldPacker = await runDoctor({ env: { ...env, WETOOLS_SCENARIO_CREATOR: old }, engineDir: engineDir(), launch: false });
        assert.match(byId(oldPacker)["scenario-creator"].detail, /no build-package --with-tests/);
        assert.equal(oldPacker.ok, true);
        assert.match(formatDoctor(oldPacker), /warn scenario-creator/);
    });

    test("findPlaywright with nothing installed answers dir null and the places it looked", () => {
        const found = findPlaywright(temp(), {});
        assert.equal(found.dir, null);
        assert.ok(found.dirs.length > 0);
    });
});

describe("DW-6.1 wetools doctor", () => {
    const run = async argv => {
        let out = "";
        const code = await main(argv, { stdout: { write: s => { out += s; } }, stderr: { write: s => { out += s; } }, env: healthyEnv() });
        return { code, out };
    };

    test("an empty --engine-dir exits 1 and prints the release command", async () => {
        const { code, out } = await run(["doctor", "--no-launch", "--engine-dir", temp()]);
        assert.equal(code, 1);
        assert.match(out, /FAIL engine/);
        assert.match(out, /fix: cd WebEngineTS && npm run release:local/);
    });

    test("a healthy engine dir with --no-launch exits 0", async () => {
        const { code, out } = await run(["doctor", "--no-launch", "--engine-dir", engineDir()]);
        assert.equal(code, 0);
        assert.match(out, /doctor: ready/);
    });

    test("doctor takes no further arguments: it is treated as a tool name", async () => {
        const { code } = await run(["doctor", "{}"]);
        assert.equal(code, 1);
    });
});
