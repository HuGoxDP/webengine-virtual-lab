// MCP resources and the write-scenario prompt, over an in-memory client; no browser.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createMcpServer } from "../src/mcp.mjs";
import { createToolbox } from "../src/toolbox.mjs";
import { tempDir } from "./helpers.mjs";

const TOOLS_MD = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "docs", "tools.md"), "utf8");
const FILES = { "scenario-guide": "scenario-guide.md", llms: "llms-full.txt", "unity-map": "unity-map.md", "known-issues": "known-issues.json" };

function docsDir(skip = []) {
    const dir = tempDir();
    mkdirSync(dir, { recursive: true });
    for (const file of Object.values(FILES)) if (!skip.includes(file)) writeFileSync(join(dir, file), `content of ${file}`);
    return dir;
}

async function connect(dir, clientOptions = {}) {
    const toolbox = createToolbox({ roots: [tempDir()], apiJsonPath: join(dir, "api.json") });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" }, clientOptions);
    await Promise.all([createMcpServer(toolbox).connect(serverSide), client.connect(clientSide)]);
    return client;
}

describe("DW-6.1 MCP resources and prompts", () => {
    test("DW-6.1 lists 5 resources and the prompts", async () => {
        const client = await connect(docsDir());
        const { resources } = await client.listResources();
        assert.deepEqual(resources.map(r => r.uri), ["scenario-guide", "llms", "unity-map", "known-issues", "tools"].map(n => `webengine://docs/${n}`));
        for (const r of resources) assert.ok(r.description && r.mimeType, r.uri);
        const { prompts } = await client.listPrompts();
        assert.deepEqual(prompts.map(p => p.name), ["write-scenario", "debug-invisible", "frame-spike", "leak-after-reload", "write-test", "play-test"]);
    });

    test("DW-6.1 reading each resource returns the current doc", async () => {
        const dir = docsDir();
        const client = await connect(dir);
        for (const [name, file] of Object.entries(FILES)) {
            const { contents } = await client.readResource({ uri: `webengine://docs/${name}` });
            assert.equal(contents[0].text, `content of ${file}`);
        }
        writeFileSync(join(dir, "unity-map.md"), "edited");
        assert.equal((await client.readResource({ uri: "webengine://docs/unity-map" })).contents[0].text, "edited");
        assert.equal((await client.readResource({ uri: "webengine://docs/tools" })).contents[0].text, TOOLS_MD);
    });

    test("DW-6.1 a missing doc file is an MCP error and the server keeps working", async () => {
        const client = await connect(docsDir(["known-issues.json"]));
        await assert.rejects(client.readResource({ uri: "webengine://docs/known-issues" }), /cannot read known-issues/);
        assert.equal((await client.readResource({ uri: "webengine://docs/llms" })).contents.length, 1);
    });

    test("DW-6.1 an unknown name, a traversal uri and a foreign scheme are MCP errors", async () => {
        const dir = docsDir();
        writeFileSync(join(dir, "secret.txt"), "no");
        const client = await connect(dir);
        for (const uri of ["webengine://docs/nope", "webengine://docs/../secret.txt", "webengine://docs/..%2Fsecret.txt", "webengine://docs/llms/", "webengine://docs/", "file:///etc/passwd", "webengine://docs/LLMS"]) {
            await assert.rejects(client.readResource({ uri }), /unknown resource/, uri);
        }
    });

    test("DW-6.1 the write-scenario prompt points at every resource and the tool loop", async () => {
        const client = await connect(docsDir());
        const { messages } = await client.getPrompt({ name: "write-scenario" });
        const text = messages[0].content.text;
        for (const n of ["scenario-guide", "llms", "unity-map", "known-issues", "tools"]) assert.match(text, new RegExp(`webengine://docs/${n}:`));
        for (const tool of ["scenario_build", "scenario_run", "scenario_test"]) assert.match(text, new RegExp(tool));
        await assert.rejects(client.getPrompt({ name: "other" }), /unknown prompt/);
    });

    test("DW-6.1 a client that never asks for resources still lists and calls tools", async () => {
        const client = await connect(docsDir());
        const { tools } = await client.listTools();
        assert.ok(tools.some(t => t.name === "api_lookup"));
        const r = await client.callTool({ name: "api_lookup", arguments: { query: "x" } });
        assert.ok(r.content[0].text.length > 0);
    });
});
