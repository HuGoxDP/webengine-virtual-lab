# Plan: C4r16 script errors in the Console with jump-to-line; C4r19 swap advisory; C4r20 dropped C4 items; C4r5 reload pin (editor)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Predecessors: C4r11 Phases 1, 3, 4 before Phase 2; C4r9a Phase 1 and EdInput Phase 1 before Phase 6; C4r9a Phase 1 before Phase 8 (`viewport.service.ts`); C4r9a Phase 2 and C4r11 Phase 1 before Phase 5 (`en.ts`, `uk.ts`).
> 2. Phase 5: the existence test is `await project.modifiedAt(path) !== null`, not `project.exists` (cached and case-sensitive: on Windows `spinner` would replace `Spinner.ts`). Refuse also when `TypeRegistry.get(name)` is non-null (`Rigidbody` would replace the built-in).
> 3. Phase 6: `errorCount` is the size of a sticky set of failed source paths: added on failure, removed on success or when the file leaves the project (a failed module is already in `_loaded`, so counting the rows of the last pass drops to 0 at the next save).
> 4. Phase 2: scan the compiled code for missing siblings, test against `present`, use the source text only for `findSpecifierLine` (source text hits type-only imports and comments).
> 5. Phase 4: import in link order (`blobs` key order filtered by `fresh`); `fresh` itself is not topological, so B could evaluate inside A's scope and still log red.
> 6. DW-3.1: read `.monaco-editor .line-numbers.active-line-number`; the editor has no `Ln` status text.
> 7. Phases 1 and 2: delete the sentence 'Phase 2 replaces that line'; `C4r16.mjs` is guarded by then. Write a new check file instead.
> 8. Phase 2: clear `_origins` in `resetForProject()`.
> 9. Phase 7: `docs/unity-editor-plan.md` has no checkbox; edit rows 300 and 322.
> 10. Builders do not write `planning`: the ENGINE-GAPS row G7 is added by the Claude pass, the CHANGELOG entry by the lead's report.
> 11. Every check command passes the URL: `npm run e2e:checks -- http://localhost:4200/`.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (8 phases, each ≤ 250 changed lines, ≈ 1000 lines with checks). **Base:** `ms/2` at WebEngineTSEditor `14e00ec`. Covers rows **C4r16, C4r19, C4r20, C4r5**.
---
## Context
**Problem:** an import-time throw, a missing sibling and a lifecycle exception never reach the Console as an error with a jump to the script line; the engine's reload advisory is red on every save; five C4 items were dropped silently; the single-flight reload has no direct pin.
**Success:** facts 1-16 and decisions D1-D9 in `code-foundations/C4r16/research.md`. **Read it first.** Type errors (D6) are explicitly not covered: row **C4r16c** is proposed, owner decides.

## Constraints
- **Test guard:** no existing test or e2e file is edited. `app/e2e/run.mjs` and `app/e2e/scenariocreator-check.mjs` stay untouched (their whitelists only filter, so removing the advisory is safe). New checks: `app/e2e/checks/<ID>.mjs` (contract: `app/e2e/run-checks.mjs`, helpers `app/e2e/lib/harness.mjs`, neither edited), run inside `editor-e2e.lock` against `ng serve`. The gate itself only type-checks.
- Pure logic sits in modules with **erasable TypeScript only** (no enum, no parameter properties, no extensionless relative import), so a check can `import` the `.ts` file under plain `node` (v24 strips types) and test it before it opens a browser.
- `app/package.json` and the tarball are not touched; `TypeRegistry.replace` exists in the committed tarball (fact 12). No engine change, no `release:local`.
- No `skip`/`todo`; no date or version literal; nothing depends on `planning`.

## Chosen Approach
Source maps from Babel plus a registry of every blob URL minted, decoded by a small pure module; one locator hook in `ConsoleService` so every error source (console.error, window error, rejection) gets a jump the same way. C4r19 is fixed host-side by scoping `TypeRegistry.register` to the module being imported.
## Rejected Approaches
- Wrapping `console.error` in the runtime: a second patcher of the same global.
- Hiding the advisory by text in `ConsoleService`: also hides a real duplicate typeName.
- Monaco type diagnostics now: the worker has no engine typings, all noise (fact 10).

## Implementation Phases

### Phase 1: Pure stack and source-map module
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/script-stack.ts, app/e2e/checks/C4r16.mjs
**AC:** MS-3 (to be assigned): a blob-URL stack frame maps to the script path and its source line.
**Risk:** normal

**Goal:** a dependency-free module that decodes a Babel `mappings` string and locates a stack.

**Scope:**
- IN: exports `decodeMappings(mappings: string): number[][][]` (per generated line, segments `[genCol, srcIdx, srcLine0, srcCol]`, absolute, 0-based); `sourceLineOf(lines: number[][][] | null, genLine: number, genCol: number): number` (1-based in and out; last segment with `genCol <= col` on that line; empty line: source line of the nearest earlier mapped line; none, or `lines` null: `genLine`); `parseFrames(stack: string): { url: string; line: number; column: number }[]` (regex `/(blob:\S+?):(\d+):(\d+)/g`, V8 and Firefox shapes); `locateStack(stack, lookup)` where `lookup(url)` returns `{ path: string; lines: number[][][] | null } | undefined`, result `{ path, line } | null` from the first known frame; `findSpecifierLine(source: string, specifier: string): number` (1-based first line containing `"spec"` or `'spec'`, else 1).
- OUT: any Angular import, any service wiring.

**Edge cases:** empty stack; `lines` null (a `.js` file); a frame URL with a port; an unknown URL; negative or `NaN` input.

**Done when:**
- [ ] DW-1.1: in `C4r16.mjs` (pure part, before any browser): `decodeMappings("AAAA;AACA;AACA")` equals `[[[0,0,0,0]],[[0,0,1,0]],[[0,0,2,0]]]`; `sourceLineOf` of `decodeMappings(";;AAIA")` at line 3, column 0 is `5`; at line 2 (empty) is `2`.
- [ ] DW-1.2: `locateStack("    at C.update (blob:http://localhost:4200/abc-123:3:9)", lookup)` with `abc-123` known as `scripts/a.ts` and mappings `;;AAIA` returns `{ path: "scripts/a.ts", line: 5 }`; the Firefox form `update@blob:http://localhost:4200/abc-123:3:9` returns the same.
- [ ] DW-1.3 (dirty): an unknown blob URL, an empty string, and editor-only frames (`at x (http://localhost:4200/main.js:1:1)`) all return `null`; `sourceLineOf(null, 7, 3)` is `7`; `findSpecifierLine("a\nimport x from './m';\n", "./m")` is `2`, a missing specifier gives `1`.
**Done when (command):** `cd WebEngineTSEditor/app && node e2e/checks/C4r16.mjs` (pure part exits 0 before it needs a browser; the file's browser part arrives in Phase 2, so Phase 1 ends the file with `process.exit(0)`, Phase 2 replaces that line); `npx tsc --noEmit -p tsconfig.app.json`.

### Phase 2: Runtime records origins; Console locates; import failures are error rows
**Skills:** code-foundations:aposd-designing-deep-modules, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/script-runtime.service.ts, app/src/app/services/console.service.ts, app/e2e/checks/C4r16b.mjs
**AC:** MS-3 (to be assigned): a script that throws on import, imports a missing sibling or throws in `update()` shows a Console error row that opens the script at the right line.
**Risk:** normal
**Predecessors:** C4r12a edits `library.service.ts` only; no overlap. `script-runtime.service.ts` is serial with Phases 4, 6, 8 of this plan.

**Goal:** D1-D5.

**Scope:**
- IN: `_compile` passes `sourceMaps: true` and returns `{ code, lines }` (`decodeMappings(out.map.mappings)`; `.js` file: `lines: null`). `_link` / `relink` register `url → { path, lines }` in a private `Map` (cap 400, oldest dropped, cleared when a project switch empties `scriptFiles()` — use the existing "present" set: clear when `present.size === 0`). Public `locate(stack: string): { path: string; line: number } | null` = `locateStack(stack, url => this._origins.get(url))`. Constructor calls `this._console.setLocator(s => this.locate(s))`. Import failure: replace the note-only branch at the `catch` by `notes.push(...)` (kept, same text) **plus** `this._console.push({ level: 'error', message: '[Script] <path> could not be imported: <first line of message>', jump: this.locate(String((err as Error).stack ?? '')) ?? { path: <source path of the key>, line: 1 } })`. Missing sibling: before linking, for each compiled file scan `RELATIVE_IMPORT_RE` on the **source text** (keep source text in a pass-local `Map`); a specifier whose `resolveRelative` target is not in `compiled` pushes one error row `[Script] <path> imports "<spec>" which is not in the project` with `jump { path, line: findSpecifierLine(text, spec) }`. `ConsoleService`: `setLocator(fn: (stack: string) => { path: string; line: number } | null): void`; in `_patchConsole.push` pass the first `Error` argument's `stack` for `level === 'error'`; `window 'error'` uses `e.error?.stack ?? `at (${e.filename}:${e.lineno}:${e.colno})``; `unhandledrejection` uses the reason's stack. A hit sets `jump` and `source = "<path>:<line>"` in `_push`. The locator is optional; absent or throwing means no jump (wrap the call in try/catch).
- OUT: type errors (D6); the Code tab reveal (Phase 3); the swap advisory (Phase 4).

**Edge cases:** an error without a stack; a revoked URL still in a stack; a missing sibling inside an unchanged module (re-reported every pass, collapsed by the Console's duplicate counter); `.js` script with an error (identity mapping).

**Done when:**
- [ ] DW-2.1: `C4r16b.mjs`: project with `scripts/components/Boom.ts` containing a top-level `throw new Error("boom")` on source line 6 (a decorator and a field above it, so Babel shifts lines). After open, a `.cons-list .log.error` row text contains `could not be imported` and its `.src.jump` button text is `scripts/components/Boom.ts:6`.
- [ ] DW-2.2: `Missing.ts` with `import { x } from "./nothing";` on line 2: error row `imports "./nothing" which is not in the project`, jump text `scripts/components/Missing.ts:2`.
- [ ] DW-2.3: a component whose `update()` throws on source line 9, placed on an object, Play: after one frame an error row whose jump text is `…:9` (not a blob URL, not an editor bundle name).
- [ ] DW-2.4 (dirty): a fine project produces no error row and `notes: none` in the `module(s) loaded` info row; an `Error` thrown by editor code (`page.evaluate(() => console.error(new Error("x")))`) has no jump.
**Done when (command):** `cd WebEngineTSEditor/app && npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r16 npm run e2e:checks` (inside `editor-e2e.lock`, `ng serve` on :4200).

### Phase 3: Console jump works when the file is already open
**Skills:** none -- one effect in one component
**Model:** haiku
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/panels/code/code.component.ts, app/e2e/checks/C4r16jump.mjs
**AC:** MS-3 (to be assigned): clicking a Console row for the file that is already shown moves the cursor to the row's line.
**Risk:** normal

**Goal:** fact 9. In the constructor add an `effect` reading `this.code.jumpTo()`; when the editor exists, `_ready()` is true and `jump.path === this.code.file()?.path`, call the same four lines `_mount` uses (`revealLine`, `setPosition`, `focus`, `jumpTo.set(null)`). Move those lines into one private `_applyJump()` used by both.

**Scope:** IN: that effect and helper. OUT: the service (`reveal` is unchanged).
**Edge cases:** jump for another path (left set until that file mounts); editor not yet ready (the `_mount` path still consumes it).

**Done when:**
- [ ] DW-3.1: `C4r16jump.mjs`: open `Long.ts` (30 lines) in the Code tab; two seeded error rows of a script with errors at lines 25 and 3 are clicked in turn while the tab stays open. After each click the Monaco cursor line equals the row line; read it from the editor status bar text `Ln 25` / `Ln 3` (`.monaco-editor` is not exposed globally).
- [ ] DW-3.2 (dirty): a row for a different file opens that file at its line and leaves no pending `jumpTo` (a later mount of the first file does not jump).
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r16jump npm run e2e:checks`.

### Phase 4: The reload swap is no longer an error (C4r19)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** WebEngineTSEditor: app/src/app/services/registry-scope.ts, app/src/app/services/script-runtime.service.ts, app/e2e/checks/C4r19.mjs; planning: ENGINE-GAPS.md
**AC:** MS-3 (to be assigned): saving a script shows no red `[TypeRegistry]` row, and a true duplicate typeName still shows it.
**Risk:** risk (the registry is global; restore must be certain)

**Goal:** D7.

**Scope:**
- IN: new pure `registry-scope.ts` exporting `withReloadScope<T>(registry: { register: Function; replace: Function; get: Function }, owns: (typeName: string) => boolean, run: () => Promise<T>): Promise<T>`: sets `registry.register` to a wrapper `(name, ctor, meta) => { const e = registry.get(name); if (e && e !== ctor && owns(name)) registry.replace(name, ctor, meta); else original.call(registry, name, ctor, meta); }`; restores the original in `finally`, also when `run` rejects. In the runtime, the `import()` of module `P` runs inside `withReloadScope(TypeRegistry, n => (this._classes.get(P) ?? []).includes(n), …)`. `_register` stays (it still handles a class exported but registered earlier). `planning/ENGINE-GAPS.md`: one row **G7** under Open: "No host-declared reload scope in `TypeRegistry`: a host reloading a script gets the duplicate-name error from `register` before it can call `replace`; the editor wraps `register` during import (`registry-scope.ts`)", found in WebEngineTSEditor, against the committed tarball, detail `code-foundations/C4r16/research.md` fact 11. (Full entry in the editor's own list: none exists; this research file is it.)
- OUT: any engine change; editing the whitelists in `run.mjs`.

**Edge cases:** `run` throws (restore); nested call (not possible: one pass at a time, assert by a module-level guard that throws "scope already open" in development: no, keep a plain `if (active) return run()`); a name owned by another file.

**Done when:**
- [ ] DW-4.1: `C4r19.mjs` pure part with a fake registry: owned name → `replace` called once, original `register` not called; unowned name with a different ctor → original called; after `run` resolves and after it rejects, `registry.register` is the original function (`===`).
- [ ] DW-4.2: browser: open the Rotator project, save the script twice with a changed default: no `.cons-list .log.error` row contains `already registered to a different class` and `page.logs` has none either; the class token changes (`__wetsProbe.scriptClass("Rotator").token`).
- [ ] DW-4.3 (dirty): two files `A.ts`, `B.ts` declaring `@Serializable({ typeName: "Dup" })`: exactly one error row containing `already registered to a different class` after open.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r19 npm run e2e:checks`.

### Phase 5: Create → Script (C4r20 a)
**Skills:** none -- one menu item and one template
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/panels/project/project.component.ts, app/src/app/services/script-templates.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C4r20.mjs
**AC:** MS-3 (to be assigned): the Project panel menu creates a script from a template and opens it.
**Risk:** normal

**Goal:** D8 (a). Context menu entry `proj.newScriptMenu` ("New Script…" / Ukrainian "Новий скрипт…") above New Folder. A prompt (same `_dialog.prompt` shape as `onNewFolder`) validates `/^[A-Za-z_][A-Za-z0-9_]*$/` (else `proj.invalidName`). It writes `scripts/components/<Name>.ts` from `componentTemplate(name)` in the new `script-templates.ts` (same shape as `MOVER_SOURCE`: imports `ScriptableBehaviour, Serializable` from `"WebEngineTS"`, `@Serializable({ typeName: "<Name>" }) export default class <Name> extends ScriptableBehaviour { public override update(): void {} }`), refuses to overwrite an existing file (error row, nothing written), then `CodeEditorService.reveal(path, 1)` after a `reloadScripts()` so Add Component offers it.
**Scope:** IN: the above, i18n keys in both files. OUT: a ScenarioBehaviour template (the entry exists), the Assets panel.
**Edge cases:** name already exists; name with a dot or slash; cancel.

**Done when:**
- [ ] DW-5.1: `C4r20.mjs`: right-click the project panel, "New Script…", type `Spinner`: `scripts/components/Spinner.ts` exists on the seeded disk with `typeName: "Spinner"`, the Code tab shows it, `__wetsProbe.scriptClass("Spinner")` is not null.
- [ ] DW-5.2 (dirty): a second `Spinner` leaves the file text byte-identical and shows an error row; the name `a/b` is rejected by the dialog.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r20 npm run e2e:checks`.

### Phase 6: Play is told the project has errors (C4r20 b)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 4
**File scope:** WebEngineTSEditor: app/src/app/services/script-runtime.service.ts, app/src/app/services/play-mode.service.ts, app/e2e/checks/C4r20play.mjs
**AC:** MS-3 (to be assigned): pressing Play with a broken script writes one warning row and still plays.
**Risk:** normal

**Goal:** D8 (b). Runtime: `public readonly errorCount = signal(0)`, set at the end of each pass to the number of error rows that pass pushed (compile, read, import, missing sibling). `PlayModeService.play()` gets the runtime lazily with `inject(Injector).get(ScriptRuntimeService)` (a constructor injection would be circular: the runtime injects Play); when `errorCount() > 0` it calls `console.warn("[Play] N script(s) have errors; Play runs the last version that loaded")` once, then plays as before.
**Scope:** IN: the above. OUT: blocking Play; a dialog.
**Edge cases:** runtime not yet constructed (treat as 0); count reset by a clean pass.

**Done when:**
- [ ] DW-6.1: `C4r20play.mjs`: a project with `Boom.ts` (Phase 2's throw) → Play → one `.log.warn` row containing `[Play] 1 script(s) have errors`; `isPlaying` true.
- [ ] DW-6.2 (dirty): fix the script, save, Play: no such row.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r20play npm run e2e:checks`.

### Phase 7: Config and records (C4r20 c, d, e)
**Skills:** none -- config and prose
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 5, Phase 6
**File scope:** WebEngineTSEditor: app/angular.json, docs/unity-editor-plan.md, app/e2e/checks/C4r20cfg.mjs; planning: CHANGELOG.md
**AC:** MS-3 (to be assigned): the build config no longer carries the import-map leftover and the C4 records are complete.
**Risk:** normal

**Goal:** delete the line `"preloadInitial": false` from `app/angular.json` (keep `"input"`; remove the trailing comma on it); in `docs/unity-editor-plan.md` tick the scripts-stage box (find it with `grep -n -i script docs/unity-editor-plan.md`) and add one line naming "type errors: not checked here, ScenarioCreator `--strict` is the gate (C4r16c)"; add a C4 entry at the top of the `## WebEngineTSEditor — the editor` section of `planning/CHANGELOG.md` (dated 2026-11-30, one bullet: scripts compile, link, reload, Library, errors with jump, New Script, Play warning).
**Scope:** IN: those three files. OUT: any other doc.
**Edge cases:** the JSON must stay valid.

**Done when:**
- [ ] DW-7.1: `C4r20cfg.mjs` (node only, no browser): parses `app/angular.json` and asserts `projects.*.architect.build.options.index` has no key `preloadInitial`.
- [ ] DW-7.2 (dirty): the same file asserts the parsed JSON still has `index.input === "src/index.html"`.
**Done when (command):** `node app/e2e/checks/C4r20cfg.mjs`; `cd app && npx tsc --noEmit -p tsconfig.app.json`.

### Phase 8: Pin the single-flight reload (C4r5)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 6
**File scope:** WebEngineTSEditor: app/src/app/services/script-runtime.service.ts, app/src/app/scene-view/debug-probe.ts, app/src/app/viewport.service.ts, app/e2e/checks/C4r5.mjs
**AC:** MS-3 (to be assigned): three concurrent reload callers produce exactly two passes and the late library class loads.
**Risk:** normal

**Goal:** D9. Runtime: `public passes = 0`, incremented at the top of `_reloadPass`. Probe: `scriptPasses(): number` and `reloadScripts(): Promise<unknown>` added to the interface and implementation, fed from the runtime through the existing deps the way `viewport.service.ts` already builds them (follow `installProbe` there). Both exist only behind the probe flag.
**Scope:** IN: the above. OUT: any change to `reload()` logic.
**Edge cases:** the probe flag off (methods absent, production unchanged).

**Done when:**
- [ ] DW-8.1: `C4r5.mjs`: open a project; `p0 = scriptPasses()`; in one `page.evaluate` call `reloadScripts()` three times without awaiting between and `Promise.all`; `scriptPasses() - p0 === 2`.
- [ ] DW-8.2: start a save of `Rotator.ts` and, before it settles, click Library → add `Mover` (helpers copied from `run.mjs:750-780` into the new file, not imported): afterwards `scriptClass("Mover")` is not null, no `.log.error` row, `notes: none` in every `module(s) loaded` row, and the pass delta is at most 2.
- [ ] DW-8.3 (dirty, the mutation): the plan's note below records that removing `this._rerun = true` in the in-flight branch makes DW-8.2 fail (Mover missing); the builder checks this once by hand and does not commit the mutation.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r5 npm run e2e:checks`.

## Test Coverage
Pure logic (Phases 1, 4) under plain node inside the check files; every browser phase has one positive and one dirty check. No existing test file changes. Coverage target: every DW item has a check.

## Test Plan
Unit (pure): Phase 1 DW-1.1..1.3, Phase 4 DW-4.1, Phase 7 DW-7.1/7.2. E2E: Phases 2, 3, 4, 5, 6, 8. On the base all fail: the module, the hook, the menu item and the probe methods do not exist. Manual: none.

## Decision Log
D1-D9 in `research.md`. The order puts Phase 2 first because Phases 4, 6, 8 edit the same service.

## Notes
- Serial files across rows: `script-runtime.service.ts` (this plan: Phases 2, 4, 6, 8 in that order); `code-editor.service.ts` is untouched here (C4r12a/C4r8b do not edit this plan's files; `app/e2e/scenariocreator-components.mjs` is not touched).
- Row corrections: C4r16 line numbers moved (`:261/:283` → `:267/:289`), its "transpile error" part and "read error" part were already done; the jump click does nothing for an already-open file (new finding, Phase 3). C4r19 row's `:410-417` is now `:404-424`; `TypeRegistry.replace` already exists in the tarball. C4r20 (c): the doc has no "Stage 12" string.
- New rows proposed: **C4r16c** (type errors in the Console, owner decides ~0.5 MB bundle cost).
