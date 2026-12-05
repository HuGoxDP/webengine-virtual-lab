// The stdio MCP adapter over a Toolbox. Uses the low-level Server so bad input stays a structured `bad-input` tool error.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

/** @param {ReturnType<import("./toolbox.mjs").createToolbox>} toolbox */
export function createMcpServer(toolbox, { version = "0.1.0" } = {}) {
    const server = new Server({ name: "webengine", version }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: toolbox.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => toolbox.call(params.name, params.arguments));
    return server;
}
