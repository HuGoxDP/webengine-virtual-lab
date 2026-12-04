# Research: C4r9a — Play is a closed world: nothing played reaches the scene file, the project or the undo stack

**One line:** while Play runs, Save, undo/redo, edits, open/switch/close and the outside-change check must not mix the
played world with the edited document.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (checkpoints delegated; decided by recommendation).
**Still open:** nothing that blocks the plan. Two follow-up row texts at the end.
**Base read:** WebEngineTSEditor `ms/2` `14e00ec`; engine = the editor's committed `app/WebEngineTS-0.1.0.tgz`.
All paths below are in `WebEngineTSEditor/app/src/app/`.

## Facts — the owner
1. `services/play-mode.service.ts` is the only caller of `enterEditMode`/`enterPlayMode` (C4r9). `play()` takes
   `SceneService.serialize()` into `_snapshot` (`:60`), then sets `isPlaying`. `stop()` (`:76-97`) clears the world in play,
   enters edit mode, loads the snapshot. Only the toolbar calls them (`shell/toolbar.component.ts:34,39`); Play has no shortcut.
2. Today exactly one path asks `isPlaying()`: `DocumentService.autosaveNow` (`document.service.ts:139`). It is correct
   and stays: its serialize is synchronous after the test.
3. DI: `PlayModeService` needs `NgZone`, `SceneService`, `SelectionService`. `HistoryService` and `CommandsService` can inject it
   without a cycle (`DocumentService` and `ScriptRuntimeService` already do).
4. Teardown errors are safe: the engine's `GameObject.onDestroy` logs a component's throwing `onDisable`/`onDestroy` and goes on.

## Facts — every path that reads or writes scene/project state during Play (all read in code; the row is right but incomplete)
| # | Path | Today in Play | Loss? |
|---|---|---|---|
| 5 | Save, Save As (`commands.service.ts:603-644`, `_writeScene:796`) from Ctrl+S, Ctrl+Shift+S, toolbar, menu | writes the played world, marks it saved | **yes** (row) |
| 6 | New Scene, Open Scene file, double-click on a scene (`newScene`, `openSceneFile`, `openProjectEntry`) | B loads into the play world; Stop puts A back with `scenePath` = B: the next Save writes A into B's file | **yes** (row) |
| 7 | Create / Open / Close project | same; after Close `isPlaying` stays true on the start screen and the next project opens in play mode, so its scripts wake | **yes** (row) |
| 8 | `_confirmDiscard` → "Save" | saves the played world | **yes** |
| 9 | Undo / redo (`history.service.ts:126-143`) | `loadFromJSON` in play (every instance wakes again); the played world is pushed on the redo/undo stack and is reachable after Stop | **yes** (row) |
| 10 | Every edit through `history.record`: inspector fields and transform, rename, create, delete, paste, duplicate, reparent, add/remove/reset component | applied to the played world (right), but pushes a **played-world snapshot** and bumps `revision`: after Stop the scene is falsely "unsaved" and **Ctrl+Z loads the played world into the edit world** | **yes** (not in the row) |
| 11 | Gizmo drag: `viewport.service.ts:314-315` `takeSnapshot`/`pushSnapshot` | same as 10 | **yes** (not in the row) |
| 12 | Outside change seen on window focus (`_checkDisk`, `:820-852`) | loads the disk version into the play world; Stop restores the old one and the stamp says "seen": the next Save overwrites the outside edit | **yes** (not in the row) |
| 13 | `addLibrary` (`:228-280`) spanning Stop (it awaits a write and a reload) | `_resolveTarget` walks a played-world path in the edit world and attaches there | wrong object |
| 14 | A script calls `SceneManager.loadScene` / `createScene` in Play | Stop restores the snapshot into *that* scene: its runtime name is then written as the file's `name`; additive scenes and `DontDestroyOnLoad` roots stay loaded for the session | runtime value in the file |
| 15 | Autosave / recovery copy | skipped in Play | no |
| 16 | `beforeunload` | reads `dirty()`; right once 10 is fixed | no |
| 17 | Code tab save, script reload on focus (`_rebuildScene`) | rebuilds the **play** world; the snapshot is untouched | no (Unity's "recompile and continue playing") |
| 18 | Project panel: import, new folder, delete file; Library file write | change project files, which are not the scene | no (Unity: asset changes in Play are permanent) |
| 19 | Clipboard copy in Play, paste after Stop | an explicit new edit | no (Unity allows it) |
| 20 | Prefab operations | the editor has none yet (only a file icon for `.prefab.json`) | — |
| 21 | `openRecent` | start screen only; unreachable in Play once 7 is fixed | no |

22. `createProject`/`openProject` ask `_confirmDiscard` after the wizard/picker, so cancelling those does not touch the scene.
23. Async gaps: `openProjectEntry` awaits `readText` after `_confirmDiscard`; `_checkDisk` awaits three times; Play can be pressed
    in between. Only a synchronous `stop()` at the point of replacement closes them.
24. `toolbar.component.ts:21,26` and `menu-model.service.ts:83-85` read `history.canUndo()`/`canRedo()` as signals.
25. `transform-handles.ts:376-391` treats the snapshot as an opaque `unknown`; a `null` one also skips `onTargetsChanged`.
26. `Scene.name` is a public writable field; `SceneManager.createScene(name)` loads Single: destroys every loaded scene and
    moves persistent roots into the new one.
27. `app/e2e/run.mjs` presses Play in one scenario only (`:816-826`) and saves after Stop: no existing check edits or saves in Play.

## Decisions
- **D1 (the rule, Unity's).** *The document — scene file, project choice, undo stack, unsaved mark — belongs to the edit
  world. Edits made in Play are temporary. Save in Play does not write. An operation that replaces the scene leaves Play
  first.* Owner: `PlayModeService` (its doc comment states it; `isPlaying`, new `session`); enforced in exactly two services,
  `HistoryService` (edits, undo) and `CommandsService` (files, projects). Rejected: a guard in every caller (14 call
  sites); a guard inside `SceneService.loadFromJSON` (Stop and the script rebuild use it legitimately).
- **D2 Save and Save As refuse** with a dialog, before any other question, and again in `_writeScene` as the choke point.
  Rejected: stop and save (the author loses the run to a reflex Ctrl+S); disabled buttons (no reason is shown).
- **D3 Operations that replace the scene stop Play, then ask about unsaved changes** (`_confirmDiscard` starts with it), and
  `_resetScene` / `_loadSceneText` call `stop()` synchronously too (fact 23). Cancelling the question leaves Play stopped.
  Rejected: refuse as Unity does for Open Scene (one more dialog for no safety gain).
- **D4 Undo/redo are off in Play** (the methods return, `canUndo`/`canRedo` read false). Rejected: a Play-only stack, because
  a snapshot undo rebuilds every instance and wakes it again.
- **D5 `record` in Play runs the action only** (no snapshot, no revision); `pushSnapshot` drops a token of another session.
- **D6 Outside changes seen in Play wait** (`_diskCheckPending`) and are handled on Stop, before any unsaved question.
- **D7 `addLibrary` drops its attach when the session changed** while it waited; the copied file stays (fact 18).
- **D8 Stop restores the scene identity** (fact 14): one loaded scene, with the name it had before Play.
- **D9** Not changed: facts 2, 17, 18, 19. `scene.service.ts`, `document.service.ts`, `code-editor.service.ts` are not touched.
- **D10** Three separate plans. EdInput edits `play-mode.service.ts` too, so it comes after this one; C4r15a shares no file.

## Follow-up rows for the lead (not planned here)
- C4r10 (its plan covers `_rebuildScene` only) must also cover Stop: a script constructor that throws while the snapshot loads leaves a partial scene and the
  snapshot is gone; add it to C4r10 or as a new row.
- Play loop parity for C5: the loop lacks `Time._beginFixedUpdate/_endFixedUpdate`, `Gamepad`, `Animator`, `ParticleSystem`, timed
  destroys, audio and UI passes of `Application._loop`.
