import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";

import { parsePackJson, planTargets } from "../lib/release-targets.mjs";

const parent = join("ws");
const TGZ = "WebEngineTS-0.1.0.tgz";

test("DW-4.1 the standalone bundle and its typings are delivered into WebEngineTS-Agent/engine", () => {
    const agent = planTargets(parent, TGZ).bundleConsumers.find(c => c.name === "WebEngineTS-Agent");
    assert.ok(agent, "WebEngineTS-Agent is a bundle consumer");
    assert.equal(agent.dir, join(parent, "WebEngineTS-Agent"));
    assert.equal(agent.dest, join(parent, "WebEngineTS-Agent", "engine"));
    assert.deepEqual(agent.files, ["WebEngineTS.standalone.js", "WebEngineTS.d.ts"]);
});

test("the Benchmarks target is unchanged and the Agent is not a tarball consumer", () => {
    const plan = planTargets(parent, TGZ);
    assert.equal(plan.bundleConsumers[0].name, "WebEngineTS-Benchmarks");
    assert.equal(plan.bundleConsumers[0].dest, join(parent, "WebEngineTS-Benchmarks", "engine"));
    assert.ok(!plan.consumers.some(c => c.name === "WebEngineTS-Agent"));
});

test("parsePackJson skips a prepack hook's stdout before the JSON array", () => {
    const json = JSON.stringify([{ filename: "a.tgz", files: [{ path: "x" }] }], null, 2);
    assert.deepEqual(parsePackJson(`docs:ai wrote docs/ai/{api.json}: 3 exports\n${json}\n`)[0].filename, "a.tgz");
    assert.deepEqual(parsePackJson(json)[0].files, [{ path: "x" }]);
});
