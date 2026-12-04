# BH1-Ed3 plan: Play is sealed

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** risk (data loss). **Spec:** MS-3 AC-33 (Editor Play seal decision). No engine tarball change.
Rule: new files only under `app/e2e/checks/`; never edit `app/e2e/run.mjs`. Hub: `commands.service.ts` (BH1-Ed4 duplicate, BH1-DEd addLibrary/closeProject/_enter).

## Phase 1: gate commands, history, menus, toolbar
**File scope:** `app/src/app/services/commands.service.ts`, `services/history.service.ts`, `services/menu-model.service.ts`, `shell/toolbar.component.ts`
**AC:** AC-33 (1). **Risk:** risk.
Steps:
1. Inject `PlayModeService` into CommandsService and HistoryService.
2. Early return when `isPlaying()` at the top of `save`, `saveNow` (return false), `saveAs`, `deleteObjects`, `duplicate`, `cut`, `paste`; in HistoryService `undo`, `redo`.
3. `menu-model.service.ts`: `disabled` gains `|| this._play.isPlaying()` for Save, Save As, Undo, Redo, Cut, Paste, Duplicate, Delete. `toolbar.component.ts` undo/redo `[disabled]` gains `|| play.isPlaying()`.
New check `app/e2e/checks/BH1Ed3a.mjs` (model on `checks/C4r12a.mjs`, imports `../lib/harness.mjs`): open a seeded project, press Play, assert Ctrl+S, Ctrl+Z, Delete, Ctrl+D leave the hierarchy unchanged and the scene file bytes on disk (`readDisk`) are identical before and after; File>Save and Edit>Undo are disabled; after Stop they work again.
**Done when:** `cd app && npx tsc -p tsconfig.json`; `MSYS_NO_PATHCONV=1 npx ng build --base-href /editor/`; serve `dist` on a free port (not 8044); `node e2e/checks/BH1Ed3a.mjs http://localhost:<port>/editor/` exits 0.
- [ ] DW-1.1 seven commands plus undo/redo do nothing in Play
- [ ] DW-1.2 disk bytes identical after Ctrl+S in Play
- [ ] DW-1.3 menu and toolbar show disabled
- [ ] DW-1.4 edit-mode behaviour unchanged

## Phase 2: stop Play before project and scene switches
**File scope:** `app/src/app/services/commands.service.ts`
**AC:** AC-33 (2). **Risk:** risk.
Steps: add `private _stopPlay(): void { this._play.stop(); }`; call it first inside `closeProject`, `createProject`, `openProject`, `openRecent`, `openProjectEntry` and at the top of `newScene`, before `_confirmDiscard`.
New check `app/e2e/checks/BH1Ed3b.mjs`: project A with object `Marker`; Play; close, then open or create project B; assert not playing (status bar not live) and B's hierarchy has no `Marker`; Play then New Scene gives an empty scene and not playing.
**Done when:** tsc clean; build as above; `node e2e/checks/BH1Ed3b.mjs <url>` and `BH1Ed3a.mjs <url>` exit 0.
- [ ] DW-2.1 every switch path stops Play first
- [ ] DW-2.2 new project's scene never holds the old snapshot

## Phase 3: Integrator
Full gate: tsc, production build, `node e2e/run.mjs <url>` inside `editor-e2e.lock`. No CHANGELOG (editor has none); note behaviour in the report.
- [ ] DW-3.1 run.mjs green

Parallelism: phase 2 after phase 1 (same file). Keep edits to method heads so merges with Ed4/DEd are clean.
