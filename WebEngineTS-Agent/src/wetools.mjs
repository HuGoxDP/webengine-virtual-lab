// wetools: the same tools as webengine-mcp for agents without MCP. JSON in, JSON out.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { COMMON_OPTIONS, COMMON_USAGE, commonOptions } from "./options.mjs";
import { createToolbox, resultText } from "./toolbox.mjs";

const USAGE = `usage: wetools <tool> ['<json arguments>' | -] [--root <dir>]... [--timeout ms] [--out dir]
       wetools batch [options]        one JSON object per stdin line: {"tool": "...", "args": {...}}
       wetools --list                 tool names and descriptions
Prints the tool's JSON (exit 0), or {"code","message"} (exit 1). Images are saved into --out (default ./out).
Each wetools call is its own process, so a session tool such as scene_tree needs \`batch\`, which keeps one
session across all lines of stdin. Tools and arguments: docs/tools.md.
${COMMON_USAGE}
  --full          scenario_run: full report instead of compact (same as {"detail":"full"})
  --out dir       where screenshots are written`;

const OPTIONS = { ...COMMON_OPTIONS, out: { type: "string" }, list: { type: "boolean" }, full: { type: "boolean" }, help: { type: "boolean" } };
const EXT = { "image/png": "png", "image/jpeg": "jpg" };
const failure = (code, message) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ code, message }, null, 2) }] });

async function readAll(stream) {
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
}

/** Parses the JSON argument text; returns the value or a bad-input result. */
const parseArguments = raw => {
    try {
        return { args: raw.trim() === "" ? {} : JSON.parse(raw) };
    } catch (e) {
        return { error: failure("bad-input", `arguments are not valid JSON: ${e.message}`) };
    }
};

/** Runs the CLI; returns the exit code. */
export async function main(argv, { stdout = process.stdout, stderr = process.stderr, stdin = process.stdin, env = process.env, createToolboxFn = createToolbox } = {}) {
    let parsed;
    let options;
    try {
        parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
        if (!parsed.values.help && !parsed.values.list) options = commonOptions(parsed.values, env);
    } catch (e) {
        stderr.write(`wetools: ${e.message}\n${USAGE}\n`);
        return 2;
    }
    const { values, positionals } = parsed;
    if (values.help) {
        stdout.write(`${USAGE}\n`);
        return 0;
    }
    const outDir = resolve(values.out ?? "out");
    const saveImages = (name, result) => {
        const paths = [];
        for (const item of result.content.filter(c => c.type === "image")) {
            mkdirSync(outDir, { recursive: true });
            const file = join(outDir, `${name}-${paths.length}.${EXT[item.mimeType] ?? "bin"}`);
            writeFileSync(file, Buffer.from(item.data, "base64"));
            paths.push(file);
        }
        return paths;
    };

    let toolbox;
    try {
        toolbox = createToolboxFn({ ...(options ?? { roots: [process.cwd()] }), env });
    } catch (e) {
        stderr.write(`wetools: ${e.message}\n`);
        return 2;
    }
    try {
        if (values.list) {
            stdout.write(`${JSON.stringify(toolbox.tools.map(({ name, description }) => ({ name, description })), null, 2)}\n`);
            return 0;
        }
        if (positionals[0] === "batch") return await batch(toolbox, stdin, stdout, saveImages);
        if (positionals.length < 1 || positionals.length > 2) {
            stderr.write(`wetools: expected a tool name and at most one JSON argument\n${USAGE}\n`);
            return 2;
        }
        const [name, raw = ""] = positionals;
        const { args, error } = parseArguments(raw === "-" ? await readAll(stdin) : raw);
        if (values.full && name === "scenario_run" && !error) args.detail = "full";
        const result = error ?? await toolbox.call(name, args);
        stdout.write(`${resultText(result)}\n`);
        for (const file of saveImages(name, result)) stderr.write(`wetools: saved ${file}\n`);
        return result.isError ? 1 : 0;
    } finally {
        await toolbox.close();
    }
}

async function batch(toolbox, stdin, stdout, saveImages) {
    let status = 0;
    let n = 0;
    for await (const line of createInterface({ input: stdin, crlfDelay: Infinity })) {
        if (line.trim() === "") continue;
        let name = null;
        let result;
        try {
            const request = JSON.parse(line);
            if (typeof request?.tool !== "string") throw new Error('each line needs a string "tool"');
            name = request.tool;
            result = await toolbox.call(name, request.args);
        } catch (e) {
            result = failure("bad-input", `line ${n + 1} is not a valid request: ${e.message}`);
        }
        n++;
        if (result.isError) status = 1;
        const images = saveImages(`${name ?? "line"}-${n}`, result);
        stdout.write(`${JSON.stringify({ tool: name, isError: Boolean(result.isError), result: JSON.parse(resultText(result)), ...(images.length ? { images } : {}) })}\n`);
    }
    return status;
}
