// The engine's AI docs as MCP resources, plus the `write-scenario` prompt.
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

export const WRITE_SCENARIO_PROMPT = {
    name: "write-scenario",
    description: "Instructions for writing, building and testing a WebEngineTS scenario.",
};

const PROMPT_TEXT = `Write a WebEngineTS scenario. Read these resources first:
- webengine://docs/scenario-guide: layout, rules, a runnable example, controls and tests
- webengine://docs/llms: the whole API (look up one symbol with the api_lookup tool)
- webengine://docs/unity-map: Unity names and their equivalents
- webengine://docs/known-issues: engine gaps and their workarounds
- webengine://docs/tools: how each tool is called

Loop: write scripts/Scenario.ts (and tests/*.ts) in a scenario folder, then scenario_build until it compiles,
scenario_run or scenario_open to see it (scene_tree, inspect, logs, screenshot), and scenario_test to run its tests.
Fix every diagnostic before moving on; never work around an engine gap silently.`;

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
        prompt(name) {
            if (name !== WRITE_SCENARIO_PROMPT.name) throw new McpError(ErrorCode.InvalidParams, `unknown prompt ${JSON.stringify(name)}`);
            return { description: WRITE_SCENARIO_PROMPT.description, messages: [{ role: "user", content: { type: "text", text: PROMPT_TEXT } }] };
        },
    };
}
