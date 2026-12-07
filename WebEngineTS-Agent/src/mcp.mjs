// The stdio MCP adapter over a Toolbox. Uses the low-level Server so bad input stays a structured `bad-input` tool error.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, GetPromptRequestSchema, ListPromptsRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createResources, WRITE_SCENARIO_PROMPT } from "./resources.mjs";

/** @param {ReturnType<import("./toolbox.mjs").createToolbox>} toolbox */
export function createMcpServer(toolbox, { version = "0.1.0" } = {}) {
    const server = new Server({ name: "webengine", version }, { capabilities: { tools: {}, resources: {}, prompts: {} } });
    const docs = createResources(toolbox.apiJsonFile);
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: toolbox.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => toolbox.call(params.name, params.arguments));
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: docs.list() }));
    server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => ({ contents: [await docs.read(params.uri)] }));
    server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts: [WRITE_SCENARIO_PROMPT] }));
    server.setRequestHandler(GetPromptRequestSchema, async ({ params }) => docs.prompt(params.name));
    return server;
}
