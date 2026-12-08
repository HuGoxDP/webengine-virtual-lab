// The engine's AI docs as MCP resources, plus the task prompts.
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";

const AGENT_DOCS = resolve(dirname(fileURLToPath(import.meta.url)), "..", "docs");

/** Fixed name -> file. A URI is only ever looked up here, never joined into a path. */
const DOCS = [
    { name: "scenario-guide", engine: "scenario-guide.md", mimeType: "text/markdown", description: "How to write a scenario: layout, rules, a runnable example, controls, tests." },
    { name: "llms", engine: "llms-full.txt", mimeType: "text/plain", description: "Every public engine export with signature and one-line doc." },
    { name: "unity-map", engine: "unity-map.md", mimeType: "text/markdown", description: "Unity API to WebEngineTS equivalent, or missing." },
    { name: "known-issues", engine: "known-issues.json", mimeType: "application/json", description: "Open engine gaps by API symbol, each with a workaround." },
    { name: "tools", agent: "tools.md", mimeType: "text/markdown", description: "Reference of the webengine tools: arguments, results, error codes." },
];
const BY_URI = new Map(DOCS.map(doc => [`webengine://docs/${doc.name}`, doc]));

/** Resource names, also the topics of the `get_guide` tool. */
export const DOC_NAMES = DOCS.map(doc => doc.name);

/** Task prompts. Tool names are in backticks and nothing else is, so a test can check that each one exists. */
export const PROMPTS = [
    {
        name: "write-scenario",
        description: "Instructions for writing, building and testing a WebEngineTS scenario.",
        text: `Write a WebEngineTS scenario. Read these resources first:
- webengine://docs/scenario-guide: layout, rules, a runnable example, controls and tests
- webengine://docs/llms: the whole API (look up one symbol with \`api_lookup\`)
- webengine://docs/unity-map: Unity names and their equivalents
- webengine://docs/known-issues: engine gaps and their workarounds
- webengine://docs/tools: how each tool is called (\`get_guide\` returns the same text where resources are not available)

Loop: write scripts/Scenario.ts (and tests/*.ts) in a scenario folder, then \`scenario_build\` until it compiles,
\`scenario_run\` or \`scenario_open\` to see it (\`scene_tree\`, \`inspect\`, \`logs\`, \`screenshot\`), and \`scenario_test\` to run its tests.
Fix every diagnostic before moving on; never work around an engine gap silently.
Traps: \`scenario_build\` only packs and compiles, it never runs the scenario; \`scenario_run\` replaces the open session; a ref from \`query\` or \`scene_tree\` is only valid until the next \`scenario_open\`.`,
    },
    {
        name: "debug-invisible",
        description: "Find out why an object does not show up in the frame.",
        text: `An object is not visible. Work from the cheapest check to the dearest:
1. \`scenario_open\`, then \`wait_frames\` so Start and the first update have run; read \`logs\` for errors first.
2. \`query\` the object by name (match "contains" when unsure of the exact name) and keep its ref.
3. \`inspect\` the ref: activeInHierarchy (not the object's own active flag), world scale (a zero axis hides it), and a renderer component that is present and enabled.
4. \`visible\` lists what the main camera sees. The object missing from it while the checks above pass is outside the frustum, or on a layer the camera culls.
5. \`screenshot\` with the camera or object argument to look at it.
Traps: a ref is only valid in the session that issued it (query again after \`scenario_open\`); a scene without a camera tagged MainCamera renders black; a material with alpha 0 passes every check above.`,
    },
    {
        name: "frame-spike",
        description: "Find what makes frames slow or uneven.",
        text: `Frames are slow or spike. Measure before changing anything:
1. \`scenario_open\`, then \`wait_frames\` until the scene has settled (the first frames are always slower).
2. \`profile\` (needs --caps profile) for 60 frames: frameMs mean against p95 (a big gap is a spike, not a steady cost), then top for the costliest script callbacks and drawCalls / triangles for render cost.
3. To catch one spike, \`pause\`, run \`step\` in small batches and \`profile\` again; \`logs\` shows what the scenario printed around it.
4. \`memory\` shows the textures and geometry the renderer holds; \`visible\` shows how many objects are drawn.
Traps: software rendering makes every frame slow, so compare two profiles of the same build, never one against a GPU number; \`profile\` pauses the loop while it measures and puts it back; run it twice before believing one result.`,
    },
    {
        name: "leak-after-reload",
        description: "Check whether reloading a scenario leaves memory behind.",
        text: `Memory grows after reloading a scenario. Compare the counters between loads:
1. \`scenario_open\`, \`wait_frames\` 30, then \`memory\`: note objects, textures, geometries and the renderer counters.
2. \`scenario_open\` the same scenario again (it replaces the session), \`wait_frames\` 30, \`memory\` again.
3. Repeat twice more. A counter that rises on every reload is a leak; one that rises once and stays flat is a cache.
4. Narrow it: \`query\` for the component type that grew, \`inspect\` one of them for its owner, and read \`logs\` for dispose warnings.
Traps: compare after the same number of frames each time; \`session_close\` then \`scenario_open\` starts a new browser, which resets everything and hides the leak you are looking for.`,
    },
    {
        name: "write-test",
        description: "Write and run a scenario's own tests (tests/*.ts).",
        text: `Write tests for a scenario. Read the "Tests for a scenario" part of the scenario guide (\`get_guide\` with topic scenario-guide).
1. Put tests in the scenario's tests/ folder with ScenarioTest.define; look up any name with \`api_lookup\`.
2. \`scenario_build\` checks that the scenario compiles; \`scenario_test\` (needs --caps test) compiles tests/ too and runs them: a build-failed answer lists diagnostics with tests/<File>.ts locations.
3. Run one test by name while you work on it, all of them before you finish. A failure carries the expected and actual value and the source line.
4. To see why a test fails, \`scenario_open\` the scenario and use \`query\`, \`inspect\` and \`logs\` on the same state.
Traps: tests run in order on one loaded scenario, so a test sees what the earlier ones left; wait for a condition with t.waitFor and a frame budget, never a fixed frame count; a test with no expectation passes.`,
    },
    {
        name: "play-test",
        description: "Play the scenario by hand: seeded, stepped, with input.",
        text: `Play through a scenario deterministically (needs --caps control).
1. \`scenario_open\`, then \`pause\` so only \`step\` advances the clock.
2. \`seed\` before anything random happens: the same seed and the same inputs give the same run.
3. Drive it: \`input\` for keys (KeyCode values such as "Space" or "KeyW"), pointer and wheel; \`click\` for a UI element by path or ref; then \`step\`, because input is applied at the start of the next frame.
4. Read the result with \`query\`, \`inspect\`, \`logs\` and \`screenshot\` after every few steps; put several reads into one \`batch\` call to save round trips.
Traps: \`click\` and \`step\` need the loop paused, and \`wait_frames\` is refused while it is; a keydown stays held until its keyup; a refused click (clicked false) says why in reason.`,
    },
];
const BY_PROMPT = new Map(PROMPTS.map(prompt => [prompt.name, prompt]));

/** @param {string} apiJsonFile  the engine's api.json; the AI docs are in its folder */
export function createResources(apiJsonFile) {
    const engineDir = dirname(apiJsonFile);
    const fileOf = doc => doc.agent ? join(AGENT_DOCS, doc.agent) : join(engineDir, doc.engine);
    return {
        list: () => DOCS.map(({ name, mimeType, description }) => ({ uri: `webengine://docs/${name}`, name, mimeType, description })),
        async read(uri) {
            const doc = BY_URI.get(uri);
            if (!doc) throw new McpError(ErrorCode.InvalidParams, `unknown resource ${JSON.stringify(uri)}; list the resources to see the valid uris`);
            try {
                return { uri, mimeType: doc.mimeType, text: await readFile(fileOf(doc), "utf8") };
            } catch (e) {
                throw new McpError(ErrorCode.InternalError, `cannot read ${doc.name} (${e.code ?? e.message}). For engine docs run \`npm run docs:ai\` in WebEngineTS or set WETOOLS_API_JSON.`);
            }
        },
        prompts: () => PROMPTS.map(({ name, description }) => ({ name, description })),
        prompt(name) {
            const prompt = BY_PROMPT.get(name);
            if (!prompt) throw new McpError(ErrorCode.InvalidParams, `unknown prompt ${JSON.stringify(name)}; prompts: ${PROMPTS.map(p => p.name).join(", ")}`);
            return { description: prompt.description, messages: [{ role: "user", content: { type: "text", text: prompt.text } }] };
        },
    };
}
