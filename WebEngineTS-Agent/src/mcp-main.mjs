// webengine-mcp: serve the tools over stdio. stdout belongs to the protocol; diagnostics go to stderr.
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./mcp.mjs";
import { COMMON_OPTIONS, COMMON_USAGE, commonOptions } from "./options.mjs";
import { exitOnSignals } from "./session.mjs";
import { createToolbox } from "./toolbox.mjs";

const USAGE = `usage: webengine-mcp [--root <dir>]... [--timeout ms] [--caps a,b]
Stdio MCP server (id "webengine"): see docs/tools.md.
${COMMON_USAGE}`;

/** Starts the server; resolves with an exit code when the client goes away. */
export async function main(argv, { stderr = process.stderr, env = process.env, stdin = process.stdin, stdout = process.stdout, proc = process, createToolboxFn = createToolbox } = {}) {
    let toolbox;
    try {
        const { values } = parseArgs({ args: argv, options: { ...COMMON_OPTIONS, help: { type: "boolean" } } });
        if (values.help) {
            stderr.write(`${USAGE}\n`);
            return 0;
        }
        toolbox = createToolboxFn({ ...commonOptions(values, env), env });
    } catch (e) {
        stderr.write(`webengine-mcp: ${e.message}\n${USAGE}\n`);
        return 2;
    }
    const offSignals = exitOnSignals(proc);
    const server = createMcpServer(toolbox);
    const done = new Promise(resolve => { server.onclose = resolve; });
    const hangUp = () => { server.close().catch(() => {}); }; // the SDK transport ignores a closed stdin
    stdin.once("end", hangUp);
    stdin.once("close", hangUp);
    await server.connect(new StdioServerTransport(stdin, stdout));
    stderr.write("webengine-mcp: ready\n");
    await done;
    await toolbox.close();
    offSignals();
    return 0;
}
