# BH1-DEd plan: Code tab hygiene

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. **Spec:** MS-3 AC-35 (DEBT D-20261130T1030Z-74, -75, -77). New check files only under `app/e2e/checks/`; no engine tarball change.
Hub: `commands.service.ts` (BH1-Ed3 play gate and `_stopPlay` in close/open; BH1-Ed4 duplicate). Keep edits to the `addLibrary` head and one call line in `closeProject` and `_enter`.

## Phase 1: Library add with no target writes nothing (-74)
**File scope:** `app/src/app/services/commands.service.ts`
**AC:** AC-35 (2). **Risk:** normal.
Steps: in `addLibrary`, after `const path = this._pathOf(target);` add `if (!path) return;`; keep the later `go` resolve.
New check `app/e2e/checks/BH1DEd1.mjs` (model on `checks/C4r12a.mjs`): make the selected object's path unresolvable (remove it between select and add via the harness), invoke the add; assert the library file is absent (`diskState`).
**Done when:** `cd app && npx tsc -p tsconfig.json`; `MSYS_NO_PATHCONV=1 npx ng build --base-href /editor/`; `node e2e/checks/BH1DEd1.mjs <url>` and `node e2e/checks/C4r12a.mjs <url>` exit 0.
- [ ] DW-1.1 no file written with a null path
- [ ] DW-1.2 normal add still passes

## Phase 2: Code tab reset on project switch (-75); stamp-less non-script file (-77)
**File scope:** `app/src/app/services/code-editor.service.ts`, `services/commands.service.ts` (two call lines)
**AC:** AC-35 (1), (3). **Risk:** normal.
Steps:
1. `CodeEditorService.reset()`: `file.set(null); _dirty.set(false); jumpTo.set(null); _stamps.clear(); diskReload.update(n => n + 1); _revision.update(n => n + 1)`.
2. Call `this._code.reset()` in `closeProject` (before `_resetScene`) and `_enter` (before `_settle`), after Ed3's `_stopPlay`.
3. `_changedOnDisk`: `if (stamp === undefined) return path.startsWith('scripts/');`.
New check `app/e2e/checks/BH1DEd2.mjs`: project A, open a script, edit (dirty), switch to project B: Code tab empty, no dirty mark, Ctrl+S writes nothing into B; open `assets/readme.txt`, trigger window focus and Ctrl+S: no "changed outside" dialog (`dialogTitle` null).
**Done when:** tsc clean; build; `node e2e/checks/BH1DEd2.mjs <url>`, `C4r7.mjs`, `C4r18.mjs` exit 0.
- [ ] DW-2.1 no file or dirty buffer after a switch
- [ ] DW-2.2 no prompt for a stamp-less non-script file (focus and save)
- [ ] DW-2.3 C4r18 new-script offer unchanged

## Phase 3: Integrator
tsc, production build, `node e2e/run.mjs <url>` inside `editor-e2e.lock`.
- [ ] DW-3.1 run.mjs green

Parallelism: phases 1 and 2 are independent (same file at different lines); either order.
