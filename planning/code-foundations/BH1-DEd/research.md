# BH1-DEd research: Code tab hygiene (AC-35; DEBT -74, -75, -77)

## Root causes (base origin/ms/3)
- -74 `commands.service.ts:234 addLibrary`: `path = this._pathOf(target)` may be null, yet the library file is written first (`_project.write(file, entry.source)`) and only later `const go = path ? ... : null; if (!go) return;` aborts. Fix: `if (!path) return;` before `this.run(...)`.
- -75 `code-editor.service.ts`: `file`, `_dirty` and `jumpTo` survive a project switch; `reloadScripts()` clears only `_stamps`. A dirty buffer of A can be saved into the same path of B. Fix: `CodeEditorService.reset()` (file null, dirty false, jumpTo null, stamps cleared, `diskReload` and `_revision` bumped), called from `CommandsService.closeProject` and `_enter` before `_settle`. Not from `_resetScene`/`newScene` (same project keeps its tab).
- -77 `code-editor.service.ts` `_changedOnDisk` (~:283): `stamp === undefined` counts as changed. That is right for a new script under `scripts/**` (C4r18) but wrong for an open file outside it, which is never seeded, so focus and Save prompt "changed outside". Fix: `if (stamp === undefined) return path.startsWith('scripts/');`.

## Risks
- C4r18 (new script offered on focus) must stay: `checks/C4r18.mjs`, `C4r7.mjs`, `C4r12a.mjs` stay green.
- Hub: commands.service.ts with BH1-Ed3 (`_stopPlay` in the same methods; call reset after stop) and BH1-Ed4 (duplicate).
