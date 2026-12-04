# BH1-Ed3 research: Play is sealed (AC-33, risk: data loss)

Base: `origin/ms/3` WebEngineTSEditor, `app/src/app/`.

## Root causes
- Ed2-r1-0: `CommandsService.save/saveNow/saveAs` (commands.service.ts:609-650), `deleteObjects` (:288), `duplicate` (:323) and `HistoryService.undo/redo` (history.service.ts:126/136) never read `PlayModeService.isPlaying()`. `saveNow -> _writeScene` serializes the live simulated scene and marks the doc clean; Stop later restores the snapshot, so disk and editor disagree.
- Menu (`menu-model.service.ts:_file/_edit`, :62-95), toolbar undo/redo (`shell/toolbar.component.ts:20-25`) and `shortcuts.service.ts:_onKeyDown/_withModifier` (:35-96) call those methods directly, so a gate inside the commands/history is the single choke point; the UI additionally shows the disabled state.
- Ed2-r1-1: `closeProject` (:496), `createProject` (:396), `openProject` (:450), `openRecent` (:484), `openProjectEntry` (:663) and `newScene` (:603) never stop Play. `PlayModeService.stop()` later does `scene.clear()` + `loadFromJSON(this._snapshot)` into the NEW project.
- `PlayModeService.stop()` is synchronous and idempotent (`if (!isPlaying()) return`), and `isPlaying` is already a signal read as `isPlaying()`: the spec's "one signal" exists. "Await stop()" is a no-op await; fine.

## Fix
- Gate: first line of `save`, `saveNow` (return false), `saveAs`, `deleteObjects`, `duplicate`, `cut`, `paste` in CommandsService: `if (this._play.isPlaying()) return`. `HistoryService.undo/redo` likewise (inject PlayModeService; it depends only on SceneService and SelectionService, so no DI cycle, but confirm at build).
- UI: menu `disabled` adds `|| this._play.isPlaying()` for Save, Save As, Undo, Redo, Cut, Paste, Duplicate, Delete; toolbar undo/redo `[disabled]`.
- Stop first: `CommandsService._stopPlay()` calls `this._play.stop()`; invoked at the start of `closeProject`, `createProject`, `openProject`, `openRecent`, `openProjectEntry` and `newScene`, BEFORE `_confirmDiscard()` so the discard prompt judges the restored edit scene. Stop restores the snapshot into the OLD project first; the later `_resetScene` then leaves the new project clean.
- Rejected: gating only the UI (shortcut and `run()` paths would still write); letting Save in Play write the snapshot (silent, surprising).

## Risks
- U-7: `app/e2e/run.mjs` flows that Save or Undo while Play is on: grep `play` in app/e2e; re-run at close.
- Autosave already skips Play (document.service.ts:139).
- Unity: Save during Play is allowed there and play changes are discarded; the spec chose disabled, follow the spec.
