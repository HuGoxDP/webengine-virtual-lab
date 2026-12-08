// `wetools doctor`: checks what a run needs and prints one fix line per failure.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchContext, NO_BROWSER_HELP } from "./launch.mjs";
import { findPlaywright, loadPlaywright } from "./playwright.mjs";
import { apiJsonPath, ENGINE_DIR, scenarioCreatorDir } from "./source.mjs";

const REPO = join(ENGINE_DIR, "..");
const BUNDLE = "WebEngineTS.standalone.js";
const RELEASE_FIX = "cd WebEngineTS && npm run release:local";

/** `{version, builtAt}` read from the minified bundle's BuildInfo literal; fields are null when not found. */
export function readBuildInfo(bundleText) {
    const builtAt = /builtAt:[\w$]+\?"([^"]+)"/.exec(bundleText)?.[1] ?? null;
    const constant = /version:[\w$]+\?([\w$]+):"0\.0\.0-source"/.exec(bundleText)?.[1];
    const version = constant ? new RegExp(`[^a-z0-9_$]${constant.replaceAll("$", "\\$")}="([^"]+)"`, "i").exec(bundleText)?.[1] ?? null : null;
    return { version, builtAt };
}

const check = (id, ok, detail, { blocking = false, fix } = {}) => ({ id, ok, blocking, detail, ...(!ok && fix ? { fix } : {}) });

function checkEngine(engineDir) {
    const bundle = join(engineDir, BUNDLE);
    if (!existsSync(bundle)) return check("engine", false, `no engine bundle at ${bundle}`, { blocking: true, fix: RELEASE_FIX });
    const { version, builtAt } = readBuildInfo(readFileSync(bundle, "utf8"));
    return check("engine", true, `${bundle} (version ${version ?? "unknown"}, built ${builtAt ?? "unknown"})`);
}

function checkTypes(engineDir) {
    const types = join(engineDir, "WebEngineTS.d.ts");
    return check("engine-types", existsSync(types), existsSync(types) ? types : `no ${types}; packing a scenario folder needs it`, { fix: RELEASE_FIX });
}

function checkCreator(env) {
    const creator = scenarioCreatorDir(env);
    const script = join(creator, "build-package.mjs");
    if (!existsSync(script)) {
        return check("scenario-creator", false, `no build-package.mjs at ${creator}; scenario folders cannot be packed (ZIPs still run)`,
            { fix: "git clone ScenarioCreator next to this repo, or set WETOOLS_SCENARIO_CREATOR=<its folder>" });
    }
    const withTests = readFileSync(script, "utf8").includes("--with-tests");
    return check("scenario-creator", withTests, withTests ? `${creator} (supports --with-tests)` : `${creator} has no build-package --with-tests; scenario_test cannot run`,
        { fix: `cd ${creator} && git pull` });
}

function checkApiJson(env) {
    const file = apiJsonPath(env);
    return check("api-json", existsSync(file), existsSync(file) ? file : `no api.json at ${file}; api_lookup and the engine docs resources fail`,
        { fix: "cd WebEngineTS && npm run docs:ai   (or set WETOOLS_API_JSON=<path to api.json>)" });
}

/** Starts and closes one headless browser; answers the name of the plan that worked. Throws the launch-failed AgentError. */
async function probeBrowser(playwright, env) {
    const dir = mkdtempSync(join(tmpdir(), "wetools-doctor-"));
    try {
        const { context, browser } = await launchContext(playwright.chromium, dir, { headless: true }, env);
        await context.close();
        return browser;
    } finally {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
}

/**
 * @param {{ env?: NodeJS.ProcessEnv, engineDir?: string, launch?: boolean, loadPlaywrightFn?: Function }} [options]
 *   `launch: false` skips the browser probe; `loadPlaywrightFn` is a test seam
 * @returns {Promise<{ ok: boolean, checks: Array<{ id: string, ok: boolean, blocking: boolean, detail: string, fix?: string }> }>}
 *   `ok` is false when a blocking check failed (engine bundle, Playwright, browser)
 */
export async function runDoctor({ env = process.env, engineDir = ENGINE_DIR, launch = true, loadPlaywrightFn = loadPlaywright } = {}) {
    const checks = [checkEngine(engineDir), checkTypes(engineDir)];
    const found = findPlaywright(REPO, env);
    const playwrightFix = "cd virtual-lab/e2e && npm ci   (or set PLAYWRIGHT_E2E_DIR=<an e2e folder with playwright>)";
    checks.push(found.dir
        ? check("playwright", true, found.dir)
        : check("playwright", false, `Playwright not found; looked in ${found.dirs.join(", ")}`, { blocking: true, fix: playwrightFix }));
    if (!launch) {
        checks.push(check("browser", true, "probe skipped (--no-launch)"));
    } else if (!found.dir) {
        checks.push(check("browser", false, "cannot probe the browser without Playwright", { blocking: true, fix: NO_BROWSER_HELP }));
    } else {
        try {
            checks.push(check("browser", true, `${await probeBrowser(loadPlaywrightFn(REPO, env), env)} starts`));
        } catch (e) {
            checks.push(check("browser", false, String(e.message).split("\n")[0], { blocking: true, fix: NO_BROWSER_HELP }));
        }
    }
    checks.push(checkCreator(env), checkApiJson(env));
    return { ok: !checks.some(c => c.blocking && !c.ok), checks };
}

/** The report as text: one line per check, `fix:` under each failure. */
export function formatDoctor({ ok, checks }) {
    const lines = checks.flatMap(c => [`${c.ok ? "ok  " : c.blocking ? "FAIL" : "warn"} ${c.id}: ${c.detail}`, ...(c.fix ? [`     fix: ${c.fix}`] : [])]);
    return `${lines.join("\n")}\n${ok ? "doctor: ready" : "doctor: a blocking check failed"}\n`;
}
