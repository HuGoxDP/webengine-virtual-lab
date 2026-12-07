import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { generate } from "../llms.mjs";
import {
    collectExports, describeExport, staleKnownIssues, oneLineDoc, renderLlms, renderLlmsFull, signatureToString, slimProject, typeToString,
} from "../llms-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const aiDir = path.join(root, "docs", "ai");
const read = file => readFileSync(path.join(aiDir, file), "utf8");

const text = s => ({ summary: [{ kind: "text", text: s }] });
const num = { type: "intrinsic", name: "number" };
const str = { type: "intrinsic", name: "string" };
const classDecl = (name, children, comment) => ({ name, kind: 128, comment, children, sources: [{ fileName: "core/Thing.ts" }] });
const method = (name, comment) => ({
    name, kind: 2048, flags: {},
    signatures: [{ name, comment, parameters: [{ name: "x", type: num }], type: str }],
});

test("typeToString renders unions, arrays, generics, function types and object literals", () => {
    assert.equal(typeToString({ type: "union", types: [num, { type: "literal", value: null }] }), "number | null");
    assert.equal(typeToString({ type: "array", elementType: { type: "union", types: [num, str] } }), "(number | string)[]");
    assert.equal(typeToString({ type: "reference", name: "Promise", typeArguments: [str] }), "Promise<string>");
    assert.equal(typeToString({ type: "literal", value: "log" }), "\"log\"");
    const fn = { type: "reflection", declaration: { signatures: [{ parameters: [{ name: "a", type: num, flags: { isOptional: true } }], type: str }] } };
    assert.equal(typeToString(fn), "(a?: number) => string");
    const obj = { type: "reflection", declaration: { children: [{ name: "ok", type: num, flags: { isOptional: true } }] } };
    assert.equal(typeToString(obj), "{ ok?: number }");
});

test("typeToString degrades to a name, never throws, on a node kind it does not know", () => {
    assert.equal(typeToString({ type: "someFutureKind", name: "Odd" }), "Odd");
    assert.equal(typeToString({ type: "someFutureKind" }), "unknown");
    assert.equal(typeToString(undefined), "unknown");
});

test("signatureToString lists type parameters, rest and optional parameters", () => {
    const sig = {
        typeParameters: [{ name: "T" }],
        parameters: [{ name: "a", type: num }, { name: "rest", type: { type: "array", elementType: str }, flags: { isRest: true } }],
        type: { type: "intrinsic", name: "void" },
    };
    assert.equal(signatureToString("f", sig), "f<T>(a: number, ...rest: string[]): void");
});

test("oneLineDoc keeps the first sentence, flattens whitespace and caps the length", () => {
    assert.equal(oneLineDoc(text("Does a thing.\r\nAnd more text.")), "Does a thing.");
    assert.equal(oneLineDoc(text("First paragraph\nwraps here\n\nSecond paragraph.")), "First paragraph wraps here");
    assert.equal(oneLineDoc(text("   ")), null);
    assert.equal(oneLineDoc(undefined), null);
    assert.ok(oneLineDoc(text("x".repeat(500))).length <= 200);
});

test("DW-3.4: an undocumented export and undocumented members are listed with (undocumented), not dropped", () => {
    const project = {
        children: [
            classDecl("Documented", [method("run", text("Runs it."))], text("A documented class.")),
            classDecl("Bare", [method("hidden")]),
            { name: "bareFn", kind: 64, signatures: [{ name: "bareFn", parameters: [], type: str }] },
        ],
    };
    const { text: out, total, undocumentedExports, undocumentedMembers } = renderLlmsFull(project);
    assert.match(out, /class Bare — \(undocumented\)/);
    assert.match(out, /Bare\.hidden\(x: number\): string — \(undocumented\)/);
    assert.match(out, /function bareFn\(\): string — \(undocumented\)/);
    assert.match(out, /class Documented — A documented class\./);
    assert.equal(total, 3);
    assert.equal(undocumentedExports, 2);
    assert.equal(undocumentedMembers, 1);
    assert.match(out, /Undocumented exports: 2\./);
});

test("describeExport flags undocumented only on the export that lacks a doc", () => {
    assert.equal(describeExport(classDecl("A", [], text("Doc."))).undocumented, false);
    assert.equal(describeExport(classDecl("B", [])).undocumented, true);
});

test("members are qualified, private and inherited members are skipped, protected and static are marked", () => {
    const decl = classDecl("Owner", [
        { ...method("pub", text("P.")), flags: {} },
        { ...method("priv", text("Q.")), flags: { isPrivate: true } },
        { ...method("base", text("R.")), flags: {}, inheritedFrom: { name: "Base.base" } },
        { ...method("prot", text("S.")), flags: { isProtected: true } },
        { ...method("stat", text("T.")), flags: { isStatic: true } },
    ], text("Owner."));
    const lines = describeExport(decl).lines.join("\n");
    assert.match(lines, /Owner\.pub\(/);
    assert.match(lines, /protected Owner\.prot\(/);
    assert.match(lines, /static Owner\.stat\(/);
    assert.doesNotMatch(lines, /priv|base/);
});

test("a type alias declared as an object literal keeps its fields", () => {
    const decl = { name: "Entry", kind: 2097152, comment: text("One entry."), children: [{ name: "seq", type: num, flags: {} }] };
    assert.equal(describeExport(decl).lines[0], "type Entry = { seq: number } — One entry.");
});

test("an empty project is an error, not an empty doc", () => {
    assert.throws(() => collectExports({ children: [] }), /no exports/);
    assert.throws(() => collectExports(undefined), /no exports/);
});

test("renderLlms groups exports by source folder and links the guides", () => {
    const project = { children: [classDecl("Zed", [], text("z.")), classDecl("Alpha", [], text("a."))] };
    const out = renderLlms(project, { guides: [{ file: "g.md", about: "a guide" }] });
    assert.match(out, /- core: Alpha, Zed/);
    assert.match(out, /- g\.md: a guide/);
});

test("slimProject drops source links and grouping tables but keeps the declarations", () => {
    const slim = slimProject({ children: [{ name: "A", sources: [{ url: "x" }], groups: [1], comment: text("d.") }], symbolIdMap: { 1: {} } });
    assert.deepEqual(Object.keys(slim), ["children"]);
    assert.deepEqual(Object.keys(slim.children[0]).sort(), ["comment", "name"]);
});

// The generator runs against the real engine source: DW-3.1 to DW-3.3.
test("DW-3.1/3.2: npm run docs:ai writes all three files with the required exports and the undocumented count", () => {
    const result = generate();
    for (const file of ["api.json", "llms.txt", "llms-full.txt"]) assert.ok(existsSync(path.join(aiDir, file)), file);

    const full = read("llms-full.txt");
    for (const needle of ["Debug", "RuntimeBridge", "GameObject", "Transform", "Application.loadScenarioFromBuffer"]) {
        assert.ok(full.includes(needle), `llms-full.txt lacks ${needle}`);
    }
    assert.match(full, new RegExp(`Undocumented exports: ${result.undocumentedExports}\\.`));
    assert.ok(result.total > 100);

    const api = JSON.parse(read("api.json"));
    assert.ok(api.children.some(c => c.name === "GameObject"));
    assert.match(read("llms.txt"), /unity-map\.md/);
});

test("DW-3.1: the package ships docs/ai and builds it on prepack", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    assert.ok(pkg.files.includes("docs/ai"));
    assert.equal(pkg.scripts["docs:ai"], "node scripts/llms.mjs");
    assert.equal(pkg.scripts.prepack, "npm run docs:ai");
    assert.doesNotMatch(readFileSync(path.join(root, "scripts", "release-local.mjs"), "utf8"), /docs:ai/);
});

test("DW-3.3: unity-map.md covers the required Unity types", () => {
    const map = read("unity-map.md");
    for (const name of ["GameObject", "Transform", "Component", "MonoBehaviour", "Time", "Input", "Resources", "Debug", "SceneManager", "Physics", "Material", "Camera", "Light"]) {
        assert.match(map, new RegExp(`\\| \`${name}\``), `unity-map.md has no row for ${name}`);
    }
});

test("every WebEngineTS name unity-map.md claims as an equivalent is a real export", () => {
    const full = read("llms-full.txt");
    const equivalents = ["GameObject", "Transform", "Component", "ScriptableBehaviour", "ScenarioBehaviour", "EngineObject", "Time", "Input", "KeyCode",
        "Resources", "Debug", "SceneManager", "Physics", "Rigidbody", "BoxCollider", "Material", "StandardMaterial", "Camera", "Light", "DirectionalLight",
        "Mesh", "UIText", "UIImage", "WaitForSeconds", "Gamepad", "Touch"];
    for (const name of equivalents) assert.match(full, new RegExp(`^(class|enum) ${name}[ <]`, "m"), `${name} is not an export`);
});

test("the scenario guide embeds the example scenario files verbatim", () => {
    const guide = read("scenario-guide.md");
    for (const file of ["example-scenario/scripts/Scenario.ts", "example-scenario/scenario.meta.json"]) {
        assert.ok(guide.includes(read(file).trimEnd()), `${file} drifted from scenario-guide.md`);
    }
    assert.equal((read("example-scenario/scripts/Scenario.ts").match(/extends ScenarioBehaviour/g) ?? []).length, 1);
});

/** Every identifier unity-map.md says is missing: rows whose WebEngineTS cell is `missing`, and `missing:` notes. */
function claimedMissing(map) {
    const names = new Set();
    for (const line of map.split(/\r?\n/).filter(l => l.startsWith("|"))) {
        const cells = line.split("|").slice(1, -1).map(c => c.trim());
        const ticks = c => [...c.matchAll(/`([A-Za-z_][\w]*)(?:\([^`]*\))?`/g)].map(m => m[1]);
        if (cells[1] === "missing") cells[0].split(",").flatMap(ticks).forEach(n => names.add(n));
        const note = cells[2]?.match(/missing:(.*)$/)?.[1];
        if (note) ticks(note).forEach(n => names.add(n));
    }
    return names;
}

function sourceFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
        e.isDirectory() ? sourceFiles(path.join(dir, e.name)) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []);
}

test("nothing unity-map.md calls missing is defined in src/ (as a class, function or member)", () => {
    const names = claimedMissing(read("unity-map.md"));
    assert.ok(names.size >= 15, `parsed only ${names.size} missing names`);
    const source = sourceFiles(path.join(root, "src", "engine")).map(f => readFileSync(f, "utf8")).join("\n");
    for (const name of names) {
        const variants = [name, name[0].toLowerCase() + name.slice(1)];
        for (const v of variants) {
            const definition = new RegExp(`(class|enum|interface|function|export const|static|public|protected|readonly|async)\\s+${v}\\b|^\\s+${v}\\s*[(:]`, "m");
            assert.doesNotMatch(source, definition, `unity-map.md says ${name} is missing but src/ defines ${v}`);
        }
    }
});

test("prepack keeps `npm pack --json` stdout pure JSON and the tarball lists docs/ai", () => {
    const run = spawnSync("npm pack --dry-run --json", { cwd: root, encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 });
    assert.equal(run.status, 0, run.stderr);
    const [pack] = JSON.parse(run.stdout);
    const files = pack.files.map(f => f.path);
    for (const file of ["docs/ai/api.json", "docs/ai/llms.txt", "docs/ai/llms-full.txt", "docs/ai/unity-map.md", "docs/ai/scenario-guide.md"]) {
        assert.ok(files.includes(file), `${file} missing from the tarball`);
    }
});

test("DW-6.2: known-issues.json is well formed, no longer names the closed G10 and every symbol exists in api.json", () => {
    const { version, issues } = JSON.parse(read("known-issues.json"));
    assert.equal(version, 1);
    for (const i of issues) for (const k of ["symbol", "gap", "summary", "workaround"]) assert.equal(typeof i[k], "string", `${i.symbol}.${k}`);
    assert.ok(!issues.some(i => i.gap === "G10"));
    if (!existsSync(path.join(aiDir, "api.json"))) generate();
    const stale = staleKnownIssues(JSON.parse(read("api.json")), issues);
    assert.deepEqual(stale, [], `known-issues.json names symbols missing from api.json: ${stale.join(", ")}`);
});

test("DW-6.2: a stale known-issue symbol is reported, not dropped", () => {
    const api = { children: [{ name: "Input", children: [{ name: "getAxis" }] }] };
    const issues = [{ symbol: "Input.getAxis" }, { symbol: "Input.gone" }, { symbol: "Ghost" }, { symbol: "Input.getAxis.x" }];
    assert.deepEqual(staleKnownIssues(api, issues), ["Input.gone", "Ghost", "Input.getAxis.x"]);
});

test("DW-6.2: the guide embeds Controls.ts verbatim and covers the Slider/Toggle, plane, setActive and driving follow-ups", () => {
    const lf = text => text.replace(/\r\n/g, "\n");
    const guide = lf(read("scenario-guide.md"));
    assert.ok(guide.includes(lf(read("example-scenario/scripts/Controls.ts")).trimEnd()), "Controls.ts drifted from scenario-guide.md");
    assert.equal((read("example-scenario/scripts/Controls.ts").match(/extends ScenarioBehaviour/g) ?? []).length, 0);
    for (const phrase of ["is 1 x 1 (width, height)", "setActive(false)", "activeInHierarchy", "setValueWithoutNotify", "setIsOnWithoutNotify", "--caps control", "scenario_test", "mutate"]) {
        assert.ok(guide.includes(phrase), "scenario-guide.md lacks " + phrase);
    }
    assert.ok(!/cannot inject/i.test(guide), "the stale 'cannot inject input' line is back");
});
