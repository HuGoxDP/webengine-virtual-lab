# Plan: C4r9a — nothing from the played world reaches the scene file, the project or the undo stack

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. In `stop()` the scene-identity step gets its own `try/catch`; it must run even when `_scene.clear()` throws.
> 2. `stop()` must not lose the pre-Play scene when `loadFromJSON` throws (a script constructor): keep `_snapshot` until the restore succeeded, and on a throw log the error and leave the snapshot available for a second Stop or a reload. The full recovery is C4r10's helper (C4r11 plan Phase 4), which `stop()` calls once it lands.
> 3. Notes: 'C4r20 Phase 2' means C4r16 Phase 6.
> 4. The check clicks `.ctx-item` hasText `Create Empty` with `.last()`, never `menu(page, "GameObject", "Create Empty")`: B2h adds similar menu items and this check is frozen once it lands.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S–M (≈ 190 non-test lines, 2 phases). **Base:** `origin/ms/2` (C4r9, C4r13, C4r15 landed, `14e00ec`). Covers ROADMAP row **C4r9a**.
---
## Context
**Problem:** saving, opening, switching, undoing, editing or refocusing the window during Play writes played-world state into
the scene file, the next scene's file, or the undo stack. Ten such paths: facts 5–14 of `code-foundations/C4r9a/research.md`
(decisions D1–D10). **Read it first.**
**Success:** Save in Play writes nothing and says why; replacing the scene or the project leaves Play first; after Stop
the scene, its name, the unsaved mark and the undo stack are what they were before Play.

## Constraints
- **Test guard:** no existing file under `app/e2e/` is modified, deleted or renamed; new checks only. No `package.json` change.
- Engine consumed as released (committed tarball); no engine change.
- Not touched: `scene.service.ts`, `document.service.ts`, `code-editor.service.ts`, `script-runtime.service.ts`, `library.service.ts`,
  `shortcuts.service.ts`, `toolbar.component.ts`, `menu-model.service.ts`.
- Browser checks run inside `editor-e2e.lock` against `ng serve` (`npm start`), Playwright through `E2E_PLAYWRIGHT_DIR`,
  `E2E_BROWSER_CHANNEL=chromium`. Every wait has a timeout ≤ 30 s.
- risk (serialization) → a line in `premerge-queue.md`.

## Chosen Approach
**`PlayModeService` owns the rule; two services enforce it** — `HistoryService` for edits and undo, `CommandsService` for files and
projects. **Fallback:** if injecting `PlayModeService` into `HistoryService` makes a DI cycle, stop and park it in ATTENTION.

## Rejected Approaches
- **A guard at each caller:** 14 call sites, and the next one forgets it.
- **A guard in `SceneService.loadFromJSON`:** Stop and the script rebuild load during a switch legitimately.
- **Stop Play and then save:** a reflex Ctrl+S would end the author's run.

---
## Implementation Phases

### Phase 1: Undo stack, unsaved mark and scene identity survive Play
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/play-mode.service.ts, app/src/app/services/history.service.ts, app/src/app/viewport.service.ts, app/e2e/checks/C4r9a-history.mjs
**AC:** MS-3 (to be assigned): after Play with edits and Stop, the undo stack, the unsaved mark, the scene name and its objects equal those before Play.
**Risk:** risk

**Goal:** edits made in Play leave no trace in history, and Stop always lands on the one pre-Play scene.

**Scope:**
- IN, `play-mode.service.ts`:
  - `private _session = 0; public get session(): number { return this._session; }`, incremented in `play()` right after
    `isPlaying.set(true)` and in `stop()` right after `isPlaying.set(false)`.
  - `play()` remembers, beside the snapshot, `this._playScene = SceneManager.activeScene` and `this._sceneName = SceneManager.activeScene.name`.
  - `stop()`, inside the existing `try`, after `this._scene.clear()`: if `SceneManager.sceneCount !== 1 || SceneManager.activeScene !== this._playScene`,
    call `SceneManager.createScene(this._sceneName)` and then `this._scene.clear()` again.
  - `stop()`, in `finally`, before `Application.enterEditMode()`: `SceneManager.activeScene.name = this._sceneName; this._playScene = null;`.
  - Class doc comment: the D1 rule in three sentences, naming the two enforcing services.
- IN, `history.service.ts`:
  - `private readonly _play = inject(PlayModeService)`.
  - `canUndo`/`canRedo` become `computed`: private depth signals set in `_refreshFlags`; value = `depth() > 0 && !this._play.isPlaying()`.
  - `record`: first statement `if (this._play.isPlaying()) { action(); return; }`.
  - `undo` and `redo`: first statement `if (this._play.isPlaying()) return;`.
  - `export interface HistorySnapshot { readonly session: number; readonly scene: SerializedScene | null }`.
  - `takeSnapshot(): HistorySnapshot` — `scene` is null while playing (nothing is serialized then).
  - `pushSnapshot(label: string, snapshot: HistorySnapshot): void` — no push and no revision when playing, when `snapshot.scene` is
    null, or when `snapshot.session !== this._play.session`.
- IN, `viewport.service.ts`, `bindDrag` only: `takeSnapshot: () => this._history.takeSnapshot()` and
  `pushUndo: (label, snapshot) => this._history.pushSnapshot(label, snapshot as HistorySnapshot)`; remove imports that become unused.
- OUT: any other line of `viewport.service.ts`; `transform-handles.ts`; the Play loop (EdInput); Phase 2's files.

**Edge cases:**
- an action that throws in Play → the error reaches the caller, the stack is unchanged;
- a drag begun in Play and released after Stop → no undo entry (the session differs);
- Play with an empty undo stack; the same label before and after Play inside 500 ms → coalesces with the pre-Play entry (valid);
- a script that calls `SceneManager.loadScene("Other")`, loads additively, or marks a root `DontDestroyOnLoad`;
- a script that writes `SceneManager.activeScene.name`.

**Produces:** `PlayModeService.session: number`; `HistoryService.takeSnapshot(): HistorySnapshot`, `pushSnapshot(label, HistorySnapshot)`.

**Done when:**
- [ ] DW-1.1 `edits:` save the project; Play; menu GameObject → Create Empty, and rename the seeded root in the inspector's
  `.name-input`; Stop → root names as before, `document.title` has no `●`, `.tb-btn[title^='Undo']` is disabled.
- [ ] DW-1.2 `undo:` with one pre-Play edit (a created object): in Play the Undo button is disabled and `Control+z` removes
  nothing; after Stop one `Control+z` removes exactly that object and a second one changes nothing.
- [ ] DW-1.3 `awake:` a script counting `awake`: `Control+z` in Play leaves the count unchanged.
- [ ] DW-1.4 `scene:` a script whose `awake` calls `SceneManager.loadScene("PlayedScene")`: after Stop `sceneCount === 1`, `activeScene.name` is
  the pre-Play name, the roots are the seeded ones, and a Save writes that name.
- [ ] DW-1.5 `persist:` a script whose `awake` marks a new `Kept` object with `EngineObject.DontDestroyOnLoad` and calls
  `SceneManager.loadScene("Extra", LoadSceneMode.Additive)`: after Stop there is no `Kept` root and `sceneCount === 1`.
- [ ] DW-1.6 (dirty) `drag:` in Play a mouse drag of the selected object's handle moves it; after Stop the Undo button is disabled and
  the pose is the pre-Play one (read through `transformOf` after re-selecting; page opened with `probe: true`).
- [ ] DW-1.7: `npx tsc -p tsconfig.app.json --noEmit` exits 0 in `app`; the `C4r9`, `C4r15` and `EdE2E` checks are green.
**Done when (command):** `ONLY=C4r9 node e2e/run-checks.mjs http://localhost:4200/`

**Difficulty:** MEDIUM · **Uncertainty:** low.

### Phase 2: Save refuses in Play; every replacement leaves Play first
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/commands.service.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C4r9a.mjs, README.md
**AC:** MS-3 (to be assigned): no command or window event during Play writes the played world to disk or loads a scene that Stop then overwrites.
**Risk:** risk

**Goal:** the scene file and the open project are only ever touched from the edit world.

**Scope:**
- IN, `commands.service.ts`:
  - `private readonly _play = inject(PlayModeService)`.
  - `private async _refuseInPlay(): Promise<boolean>` — false when not playing; otherwise awaits `this._dialog.alert(...)` with
    `scene.playingTitle`, `scene.playingMessage`, `dialog.ok` and returns true. First statement of `saveNow` (`return false`), of `saveAs`
    (`return`) and of `_writeScene` (`return false`, before `serialize`).
  - `private _diskCheckPending = false` and `private async _leavePlay(): Promise<void>`: `this._play.stop()`, then
    `if (this._diskCheckPending) await this._checkDisk()`.
  - `_confirmDiscard`: first statement `await this._leavePlay();`.
  - `_resetScene`: first statement `this._play.stop();`. `_loadSceneText`: `this._play.stop();` immediately before `this._selection.clear()`
    (after every validation, so a bad file does not end Play by itself).
  - `_checkDisk`: first statement `if (this._play.isPlaying()) { this._diskCheckPending = true; return; }`; set it to false once the existing
    guard line has passed; repeat the playing test (set pending, return) after the `changedOnDisk` await and after `readText`.
  - constructor: `effect(() => { if (!this._play.isPlaying()) untracked(() => { if (this._diskCheckPending) void this._checkDisk(); }); });`.
  - `addLibrary`: `const session = this._play.session;` beside `path`; right before its final `this._history.record(...)`:
    `if (this._play.session !== session) return;`.
- IN, i18n, right after `scene.saved`: en `scene.playingTitle` = `The scene is playing`, `scene.playingMessage` =
  `Stop Play to save. Changes made during Play are temporary and are not saved.`; uk `scene.playingTitle` = `Триває гра`,
  `scene.playingMessage` = `Зупиніть гру, щоб зберегти сцену. Зміни, зроблені під час гри, тимчасові й не зберігаються.`
- IN, `README.md` "Edit mode and Play": one paragraph with the D1 rule and the two check names.
- OUT: `openRecent` (start screen only); script reload and Project-panel file operations in Play (D9); disabled Save buttons.

**Edge cases:**
- "Cancel" in the unsaved question → Play stays stopped, the edit scene is intact;
- an outside change seen in Play while the scene has unsaved edits → after Stop, the existing Reload / Keep mine question;
- `effect` and `_leavePlay` on the same Stop → one check (`pending` is already false);
- Play pressed while `openProjectEntry` awaits `readText` → the load stops Play synchronously, the new scene wakes nothing;
- `createProject` writes its first scene after `_settle`: not playing, so `_writeScene` does not refuse;
- an invalid scene file opened in Play → error dialog; Play was stopped by the question; the edit scene is there.

Check fixture: `assets/scenes/main.scene.json` with root `Holder` and a script whose `awake` creates `Spawned` and whose
`update` moves it; `assets/scenes/other.scene.json` with root `OtherRoot`.

**Done when:**
- [ ] DW-2.1 `save:` in Play `Control+s`, the toolbar Save and File → `Save As…` each show a dialog titled `The scene is playing`, ask nothing
  else and leave the file byte-identical; Play is still running.
- [ ] DW-2.2 `open:` in Play a double-click on `other.scene.json` → Play stopped, hierarchy shows `OtherRoot` only; after `Control+s`
  `other.scene.json` has the single root `OtherRoot` and `main.scene.json` is byte-identical.
- [ ] DW-2.3 `new:` in Play File → `New Scene` → not playing, hierarchy empty, and still empty after 1 s.
- [ ] DW-2.4 `close:` in Play File → `Close Project` → start screen and `__wetsEngine.Application.isPlaying === false`; reopening from the
  recents list adds no `awake` mark and the Play button is enabled.
- [ ] DW-2.5 `switch:` in Play File → `Open Project…` to a second seeded project → its root only, not playing, its script's `awake` count is 0.
- [ ] DW-2.6 `unsaved:` a pre-Play edit, Play, open the other scene: the question appears with Play stopped; "Save" writes the edit
  and no `Spawned`; in a second run "Cancel" keeps the edited scene in memory, not playing.
- [ ] DW-2.7 (dirty) `disk:` in Play rewrite `main.scene.json` from outside (`seed`) with root `FromDisk`, dispatch `focus` on `window`: still playing
  and roots unchanged after 2 s; after Stop the hierarchy shows `FromDisk` within 10 s and the file is unchanged.
- [ ] DW-2.8 (dirty) `library:` select `Holder`, Play, click `Rotator` in the Library list with `slowLibraryWrite(page, "Rotator.ts", 1500)` active, Stop
  during the wait: after 4 s `Holder` in the edit world has no `Rotator`, and `scripts/library/Rotator.ts` exists.
- [ ] DW-2.9: `npx tsc -p tsconfig.app.json --noEmit` exits 0 in `app`; every `e2e/checks/*.mjs` is green; `npm run e2e` is green
  against the production build.
**Done when (command):** `node e2e/run-checks.mjs http://localhost:4200/`

**Difficulty:** MEDIUM · **Uncertainty:** low.

---
## Test Coverage
**Level:** Per-phase. The editor has no unit runner; every changed branch has a browser leg above.
## Test Plan
- [ ] `C4r9a-history.mjs` (DW-1.1…1.6) and `C4r9a.mjs` (DW-2.1…2.8), each self-contained, importing only `../lib/harness.mjs`; fixtures inline.
- [ ] Must fail on the base (record "fails on base: yes" with the FAIL lines in the commit body): DW-1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.4, 2.7.
- [ ] Dirty: DW-1.6, 2.7, 2.8. Integration: all checks and `npm run e2e` (frozen, byte-identical). Manual: none.
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `effect()` in the `CommandsService` constructor has an injection context (root provider) | high | 2 | pass `{ injector }` |
| `SceneManager.createScene` while playing wakes nothing of its own | high | 1 | park in ATTENTION |
| No `run.mjs` scenario saves, opens or edits during Play (research fact 27) | high | 2 | stop, ATTENTION (frozen suite) |
## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Edits in Play leave no history | a Play-only undo stack | a snapshot undo would wake every script again | 1 |
| Save refuses, replacement stops Play | one answer for both | a reflex Ctrl+S must not end a run; an open is an intent to leave | 2 |
| Outside changes wait for Stop | reload in Play | Stop would overwrite them | 2 |
---
## Notes
- **Serial files:** `play-mode.service.ts`: C4r9a → EdInput → C4r20 Phase 2 → C5. `commands.service.ts`: C4r9a (data loss, first) → C4r11 Phase 2 → C4r17 Phase 4;
  all three touch `_settle`/`closeProject`/`addLibrary` in different lines, rebase keeps both. `viewport.service.ts`: also C4r5 (other lines). `en.ts`/`uk.ts`: also
  C4r11, C4r17, C4r20 (keep both). `README.md`: C4r9a → EdInput. `history.service.ts`: none. C4r12a, C4r8b and C4r15a are disjoint.
- Pre-merge review: the order inside `stop()` (the restore always runs), every await in `_checkDisk`, and that no path reaches
  `_writeScene`'s `project.write` without the playing test.
- The two follow-ups of research.md go to ROADMAP (a C4r10 note; C5 loop parity).
