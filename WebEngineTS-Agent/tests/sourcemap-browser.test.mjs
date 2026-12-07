// Real-browser check: a scenario folder's runtime exception is reported at scripts/<File>.ts:<line>.
// Needs a ScenarioCreator with `--source-maps` (WETOOLS_SCENARIO_CREATOR or the sibling folder).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";

import { createToolbox } from "../src/toolbox.mjs";
import { scenarioCreatorDir } from "../src/source.mjs";
import { NO_BROWSER, tempDir } from "./helpers.mjs";

const packer = join(scenarioCreatorDir(), "build-package.mjs");
const SKIP = NO_BROWSER || (!existsSync(packer) || !readFileSync(packer, "utf8").includes("--source-maps") ? "ScenarioCreator lacks build-package --source-maps" : false);

function scratch(awakeBody, extra = "") {
    const dir = join(tempDir(), "Scratch");
    mkdirSync(join(dir, "scripts"), { recursive: true });
    writeFileSync(join(dir, "scripts", "Scenario.ts"), `import { ScenarioBehaviour } from "WebEngineTS";
export default class Scenario extends ScenarioBehaviour {
    async awake(): Promise<void> {
${awakeBody}
    }
}
${extra}`);
    return dir;
}

describe("source-mapped errors in a real run", { skip: SKIP, timeout: 300000 }, () => {
    const call = async (box, name, args) => {
        const r = await box.call(name, args);
        assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
        return JSON.parse(r.content[0].text);
    };
    const open = dir => createToolbox({ roots: [dirname(dir)], timeoutMs: 120000 });

    test("DW-5.2 a null.boom() reports source.file scripts/Scenario.ts and its line", async () => {
        const dir = scratch(`        const nothing: any = null;
        setTimeout(() => {
            nothing.boom();
        }, 0);`);
        const box = open(dir);
        try {
            const report = await call(box, "scenario_run", { src: dir, frames: 10 });
            const hit = report.errors.find(e => e.source);
            assert.ok(hit, JSON.stringify(report.errors));
            assert.deepEqual([hit.source.file, hit.source.line], ["scripts/Scenario.ts", 6]);
            assert.match(hit.stack, /scripts\/Scenario\.ts:6:/);
            const logs = await call(box, "logs", { types: ["error", "exception"] });
            assert.ok(logs.entries.some(e => e.source?.file === "scripts/Scenario.ts"));
        } finally {
            await box.close();
        }
    });

    test("a throw while loading reports the line in the load-failed stack", async () => {
        const dir = scratch(`        const nothing: any = null;
        nothing.boom();`);
        const box = open(dir);
        try {
            const opened = await call(box, "scenario_open", { src: dir });
            assert.equal(opened.status, "load-failed");
            assert.deepEqual([opened.source?.file, opened.source?.line], ["scripts/Scenario.ts", 5]);
        } finally {
            await box.close();
        }
    });
});
