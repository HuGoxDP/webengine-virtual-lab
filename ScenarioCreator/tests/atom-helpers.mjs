// Shared test plumbing for the AtomStructure scenario: compiles its TypeScript
// with the repo's own tsc — the way `helpers.mjs` does it for Circuits — and
// loads the result under a `WebEngineTS` stub.
//
// `elements.ts` imports `Color` from the engine, and a temp outDir cannot
// resolve that module, so `Module._load` answers it with a stub. Only that one
// name is intercepted; every other module is loaded normally, so a genuine
// missing dependency still fails loudly.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import Module from "node:module";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

export const rootDir = path.resolve(import.meta.dirname, "..");
export const atomScriptsDir = path.join(rootDir, "Scenarios", "AtomStructure", "scripts");
export const atomDataDir = path.join(atomScriptsDir, "data");

/** The one class the scenario's data module actually uses. */
class Color {
    constructor(r = 0, g = 0, b = 0, a = 1) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
    }
}

/** Stands in for anything else the engine would export. */
class Harmless {}

/** A minimal `WebEngineTS`: `Color` is the real stub above, every other name is
 *  a harmless class, so an unexpected import is answered rather than fatal. */
function stubWebEngine() {
    return new Proxy({}, {
        get(_target, prop) {
            return prop === "Color" ? Color : Harmless;
        },
        has() {
            return true;
        },
    });
}

/** Resolves a scenario module name — `elements`, `data/elements`,
 *  `helpers/AtomBuilder` — to its `.ts` source. */
function resolveAtomScript(name) {
    const candidates = [
        path.join(atomScriptsDir, `${name}.ts`),
        path.join(atomDataDir, `${name}.ts`),
        path.join(atomScriptsDir, "helpers", `${name}.ts`),
        path.join(atomScriptsDir, "components", `${name}.ts`),
    ];
    for (const candidate of candidates) {
        const stat = statSync(candidate, { throwIfNoEntry: false });
        if (stat?.isFile()) return candidate;
    }
    return null;
}

/** tsc mirrors the directory tree, so the emitted file is found by basename. */
function findCompiled(dir, baseName) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            const found = findCompiled(full, baseName);
            if (found) return found;
        } else if (entry.name === `${baseName}.js`) {
            return full;
        }
    }
    return null;
}

/**
 * Compiles and loads one module of the AtomStructure scenario.
 *
 * @param {string} name module path relative to `scripts/`, with or without the
 *   `data/`/`helpers/` prefix and without the `.ts` extension.
 * @returns {any} the module's exports.
 */
export function loadAtomModule(name) {
    const source = resolveAtomScript(name);
    if (!source) throw new Error(`no AtomStructure script named "${name}"`);
    const out = mkdtempSync(path.join(tmpdir(), "atom-structure-"));
    try {
        execFileSync(process.execPath, [
            path.join(rootDir, "node_modules", "typescript", "lib", "tsc.js"),
            "--ignoreConfig", "--target", "ES2020", "--module", "commonjs", "--strict",
            "--skipLibCheck", "--experimentalDecorators", "--outDir", out, source,
        ], { stdio: "inherit" });
        const compiled = findCompiled(out, path.basename(name));
        if (!compiled) throw new Error(`tsc emitted no "${path.basename(name)}.js"`);
        const require = createRequire(path.join(out, "x.js"));
        const originalLoad = Module._load;
        Module._load = function loadAtom(request, parent, isMain) {
            if (request === "WebEngineTS") return stubWebEngine();
            return originalLoad.call(this, request, parent, isMain);
        };
        try {
            return require(compiled);
        } finally {
            Module._load = originalLoad;
        }
    } finally {
        rmSync(out, { recursive: true, force: true });
    }
}