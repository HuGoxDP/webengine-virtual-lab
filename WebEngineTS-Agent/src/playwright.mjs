// Finds a Playwright install without adding one: borrowed from virtual-lab/e2e like the engine's player smoke.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const LAYOUTS = ["virtual-lab/e2e", "testv/virtual-lab/e2e"];
const MANIFEST = join("node_modules", "playwright", "package.json");

/** Candidate e2e/ folders, `PLAYWRIGHT_E2E_DIR` first, then every ancestor of `startDir`, nearest first. */
export function candidateDirs(startDir, env = process.env) {
    const dirs = env.PLAYWRIGHT_E2E_DIR ? [resolve(env.PLAYWRIGHT_E2E_DIR)] : [];
    for (let dir = resolve(startDir), up = ""; dir !== up; up = dir, dir = dirname(dir)) {
        for (const layout of LAYOUTS) dirs.push(join(dir, layout));
    }
    return dirs;
}

/** Where Playwright lives: `dir` is the e2e/ folder that has it (null when none), `dirs` every place looked at. */
export function findPlaywright(startDir, env = process.env) {
    const dirs = candidateDirs(startDir, env);
    return { dir: dirs.find(dir => existsSync(join(dir, MANIFEST))) ?? null, dirs };
}

/** The `playwright` module, or throws an Error whose message carries the install hint. */
export function loadPlaywright(startDir, env = process.env) {
    const { dir, dirs } = findPlaywright(startDir, env);
    if (!dir) {
        throw new Error(
            "Playwright not found. Looked in:\n" + dirs.map(d => `  ${d}`).join("\n") +
            "\nClone virtual-lab next to this repo and run `npm ci` in virtual-lab/e2e, or set PLAYWRIGHT_E2E_DIR.");
    }
    return createRequire(join(dir, "package.json"))("playwright");
}
