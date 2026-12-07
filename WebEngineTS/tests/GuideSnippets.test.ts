import { describe, expect, it } from "vitest";
import path from "node:path";
import ts from "typescript";

// DW-6.2: the example scenario's files, which the AI guide embeds, compile against the engine source.
describe("DW-6.2 AI guide example scenario", () => {
    it("typechecks every example-scenario script with strict settings", () => {
        const root = path.resolve(__dirname, "..");
        const dir = path.join(root, "docs", "ai", "example-scenario", "scripts");
        const files = ["Scenario.ts", "Controls.ts"].map(f => path.join(dir, f));
        const options: ts.CompilerOptions = {
            target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
            strict: true, noImplicitOverride: true, noEmit: true, skipLibCheck: true, experimentalDecorators: true,
            lib: ["lib.es2021.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], baseUrl: root,
            paths: { WebEngineTS: ["src/engine/index.ts"] }, allowImportingTsExtensions: true,
        };
        const program = ts.createProgram(files, options);
        const errors = ts.getPreEmitDiagnostics(program).filter(d => d.file && files.includes(path.normalize(d.file.fileName)));
        const text = errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
        expect(text).toEqual([]);
    });
});
