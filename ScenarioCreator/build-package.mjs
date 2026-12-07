import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { assetGuidFor, installedEngineVersion, isAssetMetaFile, readScenarioMeta } from "./scenario-meta.mjs";

const rootDir = process.cwd();
// Two sources, kept apart on purpose. `Scenarios/` is what students get;
// `TestScenarios/` holds the ones used for measurement and engine testing —
// benchmark scenes, feature demos — which must never reach the catalog by
// accident. The split is a directory rather than a flag inside each scenario
// so it is visible without opening anything.
const scenariosRoot = path.join(rootDir, "Scenarios");
const testScenariosRoot = path.join(rootDir, "TestScenarios");
const releaseRoot = path.join(rootDir, "ReleaseScenarios");

/** Test packages land in their own folder, so a stray upload cannot mix them in. */
const testReleaseRoot = path.join(releaseRoot, "test");

/** Scenario folders under one root. A folder without `scripts/` is not one. */
function discoverIn(root) {
    if (!existsSync(root)) return [];

    return readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(root, entry.name))
        .filter((dir) => existsSync(path.join(dir, "scripts")));
}

/**
 * Every scenario, keyed by name, carrying which root it came from.
 * A name may not appear in both roots — that would make `--scenario <name>`
 * ambiguous and, worse, make it unclear whether the result is publishable.
 */
function getScenarioMap() {
    const map = new Map();

    for (const dir of discoverIn(scenariosRoot)) {
        map.set(path.basename(dir), { dir, kind: "production" });
    }

    for (const dir of discoverIn(testScenariosRoot)) {
        const name = path.basename(dir);
        if (map.has(name)) {
            throw new Error(
                `Scenario '${name}' exists in both Scenarios/ and TestScenarios/. ` +
                `Rename one — a scenario is either published or it is not.`
            );
        }
        map.set(name, { dir, kind: "test" });
    }

    return map;
}

function parseArgs() {
    const args = process.argv.slice(2);
    const selected = [];
    let listOnly = false;
    let buildAll = false;
    let ktx2 = false;
    let strict = false;
    let sourceMaps = false;
    let includeTests = false;
    let withTests = false;
    let dir = null;
    let out = null;
    let engineTypes = null;

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--dir" || arg === "--out" || arg === "--engine-types") {
            const value = args[i + 1];
            if (!value || value.startsWith("--")) throw new Error(`Expected a path after ${arg}`);
            i += 1;
            if (arg === "--dir") dir = path.resolve(value);
            else if (arg === "--out") out = path.resolve(value);
            else engineTypes = path.resolve(value);
            continue;
        }
        if (arg === "--list") {
            listOnly = true;
            continue;
        }
        if (arg === "--all") {
            buildAll = true;
            continue;
        }
        if (arg === "--ktx2") {
            ktx2 = true;
            continue;
        }
        if (arg === "--strict") {
            strict = true;
            continue;
        }
        if (arg === "--source-maps") {
            sourceMaps = true;
            continue;
        }
        if (arg === "--tests") {
            includeTests = true;
            continue;
        }
        if (arg === "--with-tests") {
            withTests = true;
            continue;
        }
        if (arg === "--scenario") {
            const value = args[i + 1];
            if (!value || value.startsWith("--")) {
                throw new Error("Expected scenario name after --scenario");
            }
            i += 1;
            for (const name of value.split(",").map((v) => v.trim()).filter(Boolean)) {
                selected.push(name);
            }
            continue;
        }
        throw new Error(`Unknown argument: ${arg}`);
    }

    if (Boolean(dir) !== Boolean(out)) {
        throw new Error("--dir <scenario folder> and --out <zip path> go together.");
    }

    return {
        listOnly,
        buildAll,
        selected,
        ktx2,
        strict,
        sourceMaps,
        includeTests,
        withTests,
        dir,
        out,
        engineTypes,
    };
}

function findTsFiles(dir) {
    const stack = [dir];
    const files = [];

    while (stack.length > 0) {
        const current = stack.pop();
        const entries = readdirSync(current, { withFileTypes: true });

        for (const entry of entries) {
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) {
                stack.push(fullPath);
            } else if (entry.isFile() && fullPath.endsWith(".ts") && !fullPath.endsWith(".d.ts")) {
                files.push(fullPath);
            }
        }
    }

    return files;
}

function findJsFiles(dir) {
    const stack = [dir];
    const files = [];

    while (stack.length > 0) {
        const current = stack.pop();
        const entries = readdirSync(current, { withFileTypes: true });

        for (const entry of entries) {
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) {
                stack.push(fullPath);
            } else if (entry.isFile() && fullPath.endsWith(".js")) {
                files.push(fullPath);
            }
        }
    }

    return files;
}

function detectEntryPoint(scriptsDir) {
    const candidateFiles = findTsFiles(scriptsDir);
    const matches = [];

    for (const filePath of candidateFiles) {
        const source = readFileSync(filePath, "utf8");
        if (/class\s+[A-Za-z_$][A-Za-z0-9_$]*\s+extends\s+ScenarioBehaviour\b/.test(source)) {
            matches.push(filePath);
        }
    }

    if (matches.length !== 1) {
        const count = matches.length;
        throw new Error(
            `Expected exactly one class extending ScenarioBehaviour in ${scriptsDir}, found ${count}.`
        );
    }

    const relativeTsPath = path.relative(scriptsDir, matches[0]).replace(/\\/g, "/");
    return relativeTsPath.replace(/\.ts$/, ".js");
}

function compileScenarioTypescript(scenarioDir, scriptsDir, distDir, typings = null, sourceMaps = false, withTests = false) {
    const tscPath = path.join(rootDir, "node_modules", "typescript", "lib", "tsc.js");
    if (!existsSync(tscPath)) {
        throw new Error("TypeScript is not installed at root. Run: npm install");
    }

    const tsFiles = findTsFiles(scriptsDir);
    if (tsFiles.length === 0) {
        throw new Error(`No TypeScript files found in ${scriptsDir}`);
    }

    // --with-tests: `<scenario>/tests/*.ts` compile beside the scripts (rootDir moves up one level, so
    // `scripts/` and `tests/` keep their names inside dist); without the flag nothing changes.
    const testsDir = path.join(scenarioDir, "tests");
    const testFiles = withTests && existsSync(testsDir) ? findTsFiles(testsDir) : [];
    const outScriptsDir = path.join(distDir, "scripts");
    // `--dir` mode resolves "WebEngineTS" from a re-export of the chosen typings (the runtime import
    // is the host's import map), so a folder outside this repo compiles too. baseUrl is deprecated
    // in TS 6, hence ignoreDeprecations.
    const shimDir = typings ? mkdtempSync(path.join(tmpdir(), "scenario-shim-")) : null;
    if (shimDir) {
        const target = typings.replaceAll("\\", "/").replace(/\.d\.ts$/, "");
        writeFileSync(path.join(shimDir, "WebEngineTS.d.ts"), `export * from ${JSON.stringify(target)};\n`);
    }
    const tscArgs = [
        tscPath,
        "--pretty", "false",
        "--ignoreConfig",
        // Legacy decorators: the engine's serialization API (`@Serializable`,
        // `@SerializedField`, `@Range` ...) is the legacy kind, and `--ignoreConfig`
        // means no tsconfig may supply the flag for us. TypeScript 6 refuses the
        // decorator syntax outright without it (TS1219/TS1240), so one scenario
        // using the API would fail the whole build.
        "--experimentalDecorators",
        "--target", "ES2020",
        "--module", "ESNext",
        "--moduleResolution", "bundler",
        "--strict",
        "--declaration", "false",
        "--sourceMap", String(sourceMaps),
        "--outDir", testFiles.length > 0 ? distDir : outScriptsDir,
        "--rootDir", testFiles.length > 0 ? scenarioDir : scriptsDir,
        "--skipLibCheck",
        ...(shimDir ? ["--ignoreDeprecations", "6.0", "--baseUrl", shimDir] : []),
        ...tsFiles,
        ...testFiles,
    ];

    try {
        execFileSync(process.execPath, tscArgs, {
            cwd: scenarioDir,
            stdio: "inherit",
        });
    } finally {
        if (shimDir) rmSync(shimDir, { recursive: true, force: true });
    }
}

function findBash() {
    // Prefer Git Bash over PATH's `bash`: on Windows that is often
    // System32\bash.exe — the WSL relay, which fails ("execvpe(/bin/bash)")
    // when no WSL distro provides a usable /bin/bash. Set the BASH env var
    // to override.
    const candidates = [
        process.env.BASH,
        "C:\\Program Files\\Git\\bin\\bash.exe",
        "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
        "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
    ].filter(Boolean);

    // Git isn't always under Program Files (e.g. a per-user install under
    // C:\Users\<user>\Programs\Git). Derive candidates from wherever
    // git.exe actually is instead of hardcoding a username.
    try {
        const whereOut = execFileSync("where.exe", ["git.exe"], { encoding: "utf8" });
        for (const gitExe of whereOut.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
            let dir = path.dirname(gitExe);
            for (let i = 0; i < 3; i++) {
                candidates.push(path.join(dir, "bin", "bash.exe"), path.join(dir, "usr", "bin", "bash.exe"));
                dir = path.dirname(dir);
            }
        }
    } catch {
        // `where.exe` unavailable or git not on PATH — fall through to the other candidates.
    }

    for (const c of candidates) {
        if (existsSync(c)) return c;
    }
    return "bash";
}

function findTar() {
    // Windows ships bsdtar at System32\tar.exe: it understands `C:\...` paths
    // and `-a` (infer archive format from the extension). Git for Windows
    // ships GNU tar at usr\bin\tar.exe, which reads `C:\...` as a *remote host*
    // spec and dies with "Cannot connect to C: resolve failed". A bare
    // "tar.exe" picks whichever comes first on PATH, so which shell launched
    // the build silently decides whether packaging works. Resolve explicitly.
    const systemRoot = process.env.SystemRoot || process.env.windir;
    if (systemRoot) {
        const bsdtar = path.join(systemRoot, "System32", "tar.exe");
        if (existsSync(bsdtar)) return bsdtar;
    }
    return "tar.exe";
}

/**
 * Set from --strict. Module-level rather than threaded through buildScenario,
 * because the failure policy is a property of the run, not of any one scenario.
 */
let strictKtx2 = false;

function runKtx2Conversion(scenarioDir) {
    const script = path.join(scenarioDir, "convert_to_ktx2.sh");
    const scenarioName = path.basename(scenarioDir);
    if (!existsSync(script)) {
        console.log(`  [ktx2] ${scenarioName}: no convert_to_ktx2.sh — skipping (loose-texture scenes only)`);
        return;
    }
    console.log(`  [ktx2] ${scenarioName}: generating .ktx2 alongside originals...`);
    try {
        execFileSync(findBash(), ["convert_to_ktx2.sh"], {
            cwd: scenarioDir,
            stdio: "inherit",
            env: { ...process.env, INCLUDE_SKYBOX: process.env.INCLUDE_SKYBOX ?? "0" },
        });
    } catch (err) {
        const detail =
            `Needs Git Bash + KTX-Software on PATH; set BASH=<path-to-git-bash.exe> ` +
            `if not auto-found. ${err?.message ?? err}`;
        if (strictKtx2) {
            // Degrading to "packaging existing textures only" is right for a
            // routine build and wrong for a release. --ktx2 returning success
            // while producing no .ktx2 at all is exactly how an archive with a
            // stale or missing encode reaches a student, and the exit code gives
            // no hint at all. --strict turns that into a stop.
            throw new Error(
                `[ktx2] ${scenarioName}: conversion failed and --strict is set. ${detail}`
            );
        }
        console.warn(`  [ktx2] conversion failed — packaging existing textures only. ${detail}`);
    }
}

/**
 * @param scenarioDir absolute path to the scenario folder
 * @param ktx2 whether to also emit compressed textures
 * @param kind "production" or "test" — decides which release folder it lands in
 * @param zipOut explicit archive path (`--dir`/`--out`); replaces the release folder choice
 * @param typings `.d.ts` that "WebEngineTS" resolves to (`--dir` mode); null = node_modules as usual
 * @param withTests also compile `tests/*.ts` into the archive's `tests/` (`--with-tests`)
 */
function buildScenario(scenarioDir, ktx2, kind, zipOut, typings = null, sourceMaps = false, withTests = false) {
    const scenarioName = path.basename(scenarioDir);
    const scriptsDir = path.join(scenarioDir, "scripts");
    const distDir = path.join(scenarioDir, "dist");
    const assetsDir = path.join(scenarioDir, "assets");
    const entryPoint = detectEntryPoint(scriptsDir);
    const outRoot = kind === "test" ? testReleaseRoot : releaseRoot;
    const zipPath = zipOut ?? path.join(outRoot, `${scenarioName}.zip`);
    mkdirSync(path.dirname(zipPath), { recursive: true });

    console.log(`\n[build] ${scenarioName}`);

    rmSync(distDir, { recursive: true, force: true });
    compileScenarioTypescript(scenarioDir, scriptsDir, distDir, typings, sourceMaps, withTests);

    const compiledScriptsDir = path.join(distDir, "scripts");
    const scriptEntries = findJsFiles(compiledScriptsDir)
        .map((filePath) => `scripts/${path.relative(compiledScriptsDir, filePath).replace(/\\/g, "/")}`)
        .sort();

    if (ktx2) {
        runKtx2Conversion(scenarioDir);
    }

    if (existsSync(assetsDir)) {
        // `.meta` sidecars stay in the source tree: the manifest carries the
        // guid they state, so copying them would put the editor's bookkeeping
        // into an artifact that has no use for it.
        cpSync(assetsDir, path.join(distDir, "assets"), {
            recursive: true,
            filter: (src) => !isAssetMetaFile(src),
        });
    }

    // The manifest is written after the assets are staged, not before: --ktx2
    // generates textures during the step above, and an asset list built earlier
    // would omit exactly the files that run was for.
    const meta = readScenarioMeta(scenarioDir, scenarioName);
    const distAssetsDir = path.join(distDir, "assets");
    const assetEntries = existsSync(distAssetsDir)
        ? readdirSync(distAssetsDir, { recursive: true, withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => {
                const rel = path.relative(distAssetsDir, path.join(entry.parentPath, entry.name));
                return `assets/${rel.replace(/\\/g, "/")}`;
            })
            .sort()
            .map((assetPath) => ({ guid: assetGuidFor(scenarioDir, meta.id, assetPath), path: assetPath }))
        : [];

    if (meta.entryScene && !existsSync(path.join(distAssetsDir, meta.entryScene))) {
        throw new Error(
            `${scenarioName}: scenario.meta.json names entryScene "${meta.entryScene}", ` +
            `but assets/${meta.entryScene} does not exist.`
        );
    }

    const manifest = {
        manifestVersion: "1.0",
        id: meta.id,
        name: meta.name,
        version: meta.version,
        ...(meta.description ? { description: meta.description } : {}),
        ...(meta.category ? { category: meta.category } : {}),
        ...(meta.author ? { author: meta.author } : {}),
        ...(meta.graded ? { graded: true } : {}),
        engineVersion: installedEngineVersion(rootDir),
        entryPoint,
        ...(meta.entryScene ? { entryScene: meta.entryScene } : {}),
        // Stable identities, so a scene serialized while this ran from a ZIP
        // still resolves when the same scenario is served from a manifest —
        // build-manifest.mjs derives them the same way, from the same id.
        assets: assetEntries,
        metadata: {
            scripts: scriptEntries,
        },
    };

    writeFileSync(path.join(distDir, "manifest.json"), `${JSON.stringify(manifest, null, 4)}\n`, "utf8");

    rmSync(zipPath, { force: true });

    const archiveEntries = readdirSync(distDir);
    if (archiveEntries.length === 0) {
        throw new Error(`No files were produced for packaging in ${distDir}`);
    }

    execFileSync(findTar(), ["-a", "-c", "-f", zipPath, ...archiveEntries], {
        cwd: distDir,
        stdio: "inherit",
    });

    rmSync(distDir, { recursive: true, force: true });
    console.log(`[ok] Created ${zipPath}`);
}

const options = parseArgs();
strictKtx2 = options.strict;

// One folder to one chosen archive: no scenario roots, no release folder (used by WebEngineTS-Agent).
if (options.dir) {
    if (!existsSync(path.join(options.dir, "scripts"))) {
        throw new Error(`${options.dir} has no scripts/ folder, so it is not a scenario.`);
    }
    const typings = options.engineTypes ?? path.join(rootDir, "node_modules", "WebEngineTS", "dist", "WebEngineTS.d.ts");
    buildScenario(options.dir, options.ktx2, "test", options.out, typings, options.sourceMaps, options.withTests);
    process.exit(0);
}

if (!existsSync(scenariosRoot) && !existsSync(testScenariosRoot)) {
    throw new Error(
        `No scenario roots found. Expected ${scenariosRoot} or ${testScenariosRoot}.`
    );
}

mkdirSync(releaseRoot, { recursive: true });

const scenarioMap = getScenarioMap();
const availableNames = [...scenarioMap.keys()].sort();

if (availableNames.length === 0) {
    throw new Error(
        `No scenario folders with scripts/ were found in ${scenariosRoot} or ${testScenariosRoot}`
    );
}

if (options.listOnly) {
    const byKind = (kind) => availableNames.filter((n) => scenarioMap.get(n).kind === kind);

    console.log("Production scenarios (Scenarios/):");
    for (const name of byKind("production")) console.log(`- ${name}`);

    const tests = byKind("test");
    console.log("\nTest scenarios (TestScenarios/ — built only with --all --tests or by name):");
    if (tests.length === 0) console.log("- (none)");
    for (const name of tests) console.log(`- ${name}`);

    process.exit(0);
}

let namesToBuild;
if (options.buildAll) {
    // `--all` means "everything publishable". Test scenarios are opt-in via
    // --tests or by naming them, so a routine rebuild-and-publish cannot ship
    // a benchmark scene to students.
    namesToBuild = availableNames.filter(
        (n) => options.includeTests || scenarioMap.get(n).kind === "production"
    );
} else if (options.selected.length > 0) {
    namesToBuild = [...new Set(options.selected)];
} else {
    throw new Error(
        "No scenario selected. Use --scenario <name> (can repeat or comma-separate), --all, or --list."
    );
}

for (const name of namesToBuild) {
    if (!scenarioMap.has(name)) {
        throw new Error(`Unknown scenario '${name}'. Use --list to see valid names.`);
    }
}

for (const name of namesToBuild) {
    const entry = scenarioMap.get(name);
    buildScenario(entry.dir, options.ktx2, entry.kind, undefined, null, options.sourceMaps, options.withTests);
}

const builtTests = namesToBuild.filter((n) => scenarioMap.get(n).kind === "test");
console.log(`\nDone. Packages are in ${releaseRoot}`);
if (builtTests.length > 0) {
    console.log(`Test packages (${builtTests.join(", ")}) are in ${testReleaseRoot} — not for the catalog.`);
}
