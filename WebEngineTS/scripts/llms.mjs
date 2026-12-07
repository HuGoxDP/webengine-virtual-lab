// scripts/llms.mjs
// ============================================================================
// `npm run docs:ai` — writes docs/ai/api.json, llms.txt and llms-full.txt from
// TypeDoc's JSON. Runs from the `prepack` hook, so the files ship in the
// tarball; it needs no network and no build output, only src/.
// Formatting lives in llms-lib.mjs; this file does the I/O.
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderLlms, renderLlmsFull, slimProject } from "./llms-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "docs", "ai");

/** Hand-written guides that must sit beside the generated files. */
export const GUIDES = [
    { file: "scenario-guide.md", about: "folder layout, manifest and one minimal runnable scenario" },
    { file: "known-issues.json", about: "open engine gaps by API symbol, each with a workaround" },
    { file: "unity-map.md", about: "Unity API to WebEngineTS equivalent, or \"missing\"" },
];

function runTypedoc(jsonPath) {
    const bin = path.join(path.dirname(createRequire(import.meta.url).resolve("typedoc/package.json")), "bin", "typedoc");
    const run = spawnSync(process.execPath, [bin, "--options", path.join(root, "typedoc.ai.json"), "--json", jsonPath], {
        cwd: root, encoding: "utf8",
    });
    if (run.status !== 0 || !existsSync(jsonPath)) {
        throw new Error(`typedoc failed (exit ${run.status}):\n${run.stdout}\n${run.stderr}`);
    }
}

export function generate() {
    for (const g of GUIDES) {
        if (!existsSync(path.join(outDir, g.file))) throw new Error(`docs/ai/${g.file} is missing: it is hand-written and ships with the other docs.`);
    }
    const version = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
    const tmp = mkdtempSync(path.join(tmpdir(), "webengine-llms-"));
    try {
        const jsonPath = path.join(tmp, "api.json");
        runTypedoc(jsonPath);
        const project = JSON.parse(readFileSync(jsonPath, "utf8"));
        const full = renderLlmsFull(project, { version });
        mkdirSync(outDir, { recursive: true });
        writeFileSync(path.join(outDir, "api.json"), JSON.stringify(slimProject(project)));
        writeFileSync(path.join(outDir, "llms.txt"), renderLlms(project, { version, guides: GUIDES }));
        writeFileSync(path.join(outDir, "llms-full.txt"), full.text);
        return full;
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const { total, undocumentedExports, undocumentedMembers } = generate();
    // stderr: prepack runs this inside `npm pack --json`, whose stdout must stay pure JSON.
    console.error(`docs:ai wrote docs/ai/{api.json,llms.txt,llms-full.txt}: ${total} exports, ` +
        `${undocumentedExports} undocumented exports, ${undocumentedMembers} undocumented members`);
}
