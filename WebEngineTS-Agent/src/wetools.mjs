// wetools: the same tools as webengine-mcp for agents without MCP. JSON in, JSON out.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { formatDoctor, runDoctor } from "./doctor.mjs";
import { COMMON_OPTIONS, COMMON_USAGE, commonOptions } from "./options.mjs";
import { createToolbox, resultText } from "./toolbox.mjs";

const USAGE = `usage: wetools <tool> ['<json arguments>' | -] [--root <dir>]... [--timeout ms] [--caps a,b] [--out dir]
       wetools batch [options]        one JSON object per stdin line: {"tool": "...", "args": {...}}
                                       (with a JSON argument, wetools batch '{"calls":[...]}' is the batch tool)
       wetools doctor [--engine-dir dir] [--no-launch]
                                       checks engine bundle, Playwright, browser, ScenarioCreator, api.json; one fix line per failure
                                       (exit 1 when the engine bundle, Playwright or the browser is missing)
       wetools --list                 tool names and descriptions
Prints the tool's JSON (exit 0), or {"code","message"} (exit 1). Exit is also 1 when scenario_run/open/build
reports a status other than ok (error, timeout, load-failed, build-failed), or a gate fails: replay diverged,
perf_check / screenshot_compare / scenario_test not pass, scenario_lint with an error finding, explore with a finding or a failed load. batch stops at the first failing call. Images are saved into --out (default ./out).
Each wetools call is its own process, so a session tool such as scene_tree needs \`batch\`, which keeps one
session across all lines of stdin. Tools and arguments: docs/tools.md.
${COMMON_USAGE}
  --keep-going    batch: continue after a failing call (default: stop, exit 1)
  --full          scenario_run: full report instead of compact (same as {"detail":"full"})
  --out dir       where screenshots are written
  --engine-dir d  doctor: folder to look for WebEngineTS.standalone.js in (default: this repo's engine/)
  --no-launch     doctor: skip the browser start probe`;

const OPTIONS = { ...COMMON_OPTIONS, out: { type: "string" }, "engine-dir": { type: "string" }, "no-launch": { type: "boolean" }, list: { type: "boolean" }, full: { type: "boolean" }, "keep-going": { type: "boolean" }, help: { type: "boolean" } };
const EXT = { "image/png": "png", "image/jpeg": "jpg" };
const OK_STATUS = new Set(["ok", "open"]);
const STATUS_TOOLS = new Set(["scenario_build", "scenario_open", "scenario_run"]);
/** Gate tools: the verdict in `status` that does not fail the call. */
const GATE_PASS = { replay: "pass", perf_check: "pass", screenshot_compare: "pass", scenario_test: "pass" };
const failure = (code, message) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ code, message }, null, 2) }] });

async function readAll(stream) {
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
}

/** True for a tool error, a scenario tool whose answer says the scenario is not ok, or a gate with a failing verdict (data, but the exit code must not say 0). */
function failed(name, result) {
    if (result.isError) return true;
    const gate = name in GATE_PASS;
    if (!STATUS_TOOLS.has(name) && !gate && name !== "scenario_lint" && name !== "explore") return false;
    try {
        const data = JSON.parse(resultText(result));
        if (name === "explore") return Array.isArray(data.findings) ? data.findings.length > 0 : true;
        if (name === "scenario_lint") return Array.isArray(data.findings) && data.findings.some(f => f.severity === "error");
        return gate ? data.status !== GATE_PASS[name] : !OK_STATUS.has(data.status);
    } catch {
        return false;
    }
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
        if (!parsed.values.help) options = commonOptions(parsed.values, env);
    } catch (e) {
        stderr.write(`wetools: ${e.message}\n${USAGE}\n`);
        return 2;
    }
    const { values, positionals } = parsed;
    if (values.help) {
        stdout.write(`${USAGE}\n`);
        return 0;
    }
    if (positionals[0] === "doctor" && positionals.length === 1) {
        const report = await runDoctor({ env, launch: !values["no-launch"], ...(values["engine-dir"] && { engineDir: resolve(values["engine-dir"]) }) });
        stdout.write(formatDoctor(report));
        return report.ok ? 0 : 1;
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
        if (positionals[0] === "batch" && positionals.length === 1) return await batch(toolbox, stdin, stdout, saveImages, values["keep-going"]);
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
        return failed(name, result) ? 1 : 0;
    } finally {
        await toolbox.close();
    }
}

/** A batch row's result: the parsed JSON, or the plain string a `format: "text"` call prints. */
function rowResult(result, args) {
    const text = resultText(result);
    if (args?.format === "text") return text;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

async function batch(toolbox, stdin, stdout, saveImages, keepGoing = false) {
    let status = 0;
    let n = 0;
    for await (const line of createInterface({ input: stdin, crlfDelay: Infinity })) {
        if (line.trim() === "") continue;
        let name = null;
        let result;
        let args;
        try {
            const request = JSON.parse(line);
            if (typeof request?.tool !== "string") throw new Error('each line needs a string "tool"');
            name = request.tool;
            args = request.args;
            result = await toolbox.call(name, args);
        } catch (e) {
            result = failure("bad-input", `line ${n + 1} is not a valid request: ${e.message}`);
        }
        n++;
        const bad = failed(name, result);
        if (bad) status = 1;
        const images = saveImages(`${name ?? "line"}-${n}`, result);
        stdout.write(`${JSON.stringify({ tool: name, isError: Boolean(result.isError), result: rowResult(result, args), ...(images.length ? { images } : {}) })}\n`);
        if (bad && !keepGoing) break;
    }
    return status;
}
