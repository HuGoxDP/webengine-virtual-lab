# Plan: C4r11 fresh script registry per project; C4r6 Code tab cleared on switch; C4r10 throwing script constructor; six Code-tab / Library debts (MS-3)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Predecessor of Phase 2: C4r9a Phase 2 (`commands.service.ts`).
> 2. Phase 3, replaces the 'at its end skips' rule: `resetForProject(): Promise<void>` bumps `_resetGen`, then `await this._reloading?.catch(() => [])`, then clears. `_reloadPass` compares the generation after the read loop, before the first `_link`, and before and after every `import()`, and returns on a mismatch. Callers await it. (An in-flight pass of project A would otherwise register A's classes after the clear, and B's identical `Scenario.ts` would never be imported.)
> 3. Phase 4, replaces the quarantine stub: the serializer reads fields from the prototype's decorators, so a stub class has none and the next save would delete the author's values. Instead unregister: copy all `(name, ctor, meta)`, `_clear()`, re-register all but the bad names, load again; the engine then uses `MissingComponent`, which keeps `originalFields`. DW-4.3 adjusted. New DW: the bad component's fields are unchanged in the saved file.
> 4. Phase 4: the recovery is one helper used by `_rebuildScene`, by `PlayModeService.stop()` (C4r9a) and by `_loadSceneText`. File scope of Phase 4 also has `app/src/app/services/play-mode.service.ts` and `app/src/app/services/commands.service.ts`; predecessors C4r9a and Phase 2.
> 5. DW-4.1 as written cannot pass (the open itself throws first). Seed a working `Bad.ts` and let an edit introduce the throw.
> 6. Phase 4 culprit search: stacks hold blob URLs, not module paths. Match `_loaded.get(key).url` in the stack over all `_classes`; no match → the names of this pass; still throws → every project class. The console jump path is the source path (map the `.js` key back).
> 7. Phase 1 DEBT-3: after awaiting `_checkRun` add `if (this._saving || this.file()?.path !== file.path || !this._dirty()) return false; text = current?.() ?? text;`. Otherwise a queued Ctrl+S overwrites an outside edit the author has just accepted, or writes A's path into B's store.
> 8. Every check command passes the URL: `npm run e2e:checks -- http://localhost:4200/` (without it the harness targets another host).
> 9. DW-1.2: put an own `getFile` hold into the check; `holdStampRead` needs a file name and stalls only a read after a write.
> 10. Phase 2: `createProject`'s browser branch calls `_resetScene()` before `_settle` too.
> 12. Research fact 5 and D4 are false: `_confirmDiscard` asks only for the scene. Phase 2 makes it ask for a dirty script buffer too (C4r17a amendment 1 has the exact rule and the DW).
> 11. Builders do not write `planning` (the ENGINE-GAPS rows G8 and G9 exist already).

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (about 450 non-test lines, 5 phases, 3 can start at once). **Base:** `ms/2`, WebEngineTSEditor `14e00ec3d2aa`.
Covers ROADMAP rows **C4r11** (this folder), **C4r6**, **C4r10**, and six unnamed debt items, called DEBT-1..6 below.
---
## Context
**Problem:** a project switch keeps the old project's classes, open Code-tab file and stamps; a script constructor that throws during the save rebuild deletes the world; Save can silently recreate a deleted file, is dropped during a focus check, and asks falsely for a file outside `scripts/`; `addLibrary` writes a file when its target is gone; AC-11 and AC-12 have no committed e2e.
**Success:** the DEBT and AC items below hold in `app/e2e/checks/*.mjs`. Facts 1-14 and decisions D1-D11: `code-foundations/C4r11/research.md`. **Read it first.**
- DEBT-1 = dirty Code-tab buffer/`file` kept on switch (same fix as C4r6).
- DEBT-2 = Save recreates a file deleted or renamed outside. DEBT-3 = Ctrl+S lost during a focus check.
- DEBT-4 = missing stamp counts as "changed" outside `scripts/**`. DEBT-5 = `addLibrary` writes with a null target path.
- DEBT-6 = no e2e for AC-11 / AC-12.

## Constraints
- **Test guard:** no existing file under `app/e2e/` is edited (`run.mjs`, `run-checks.mjs`, `lib/harness.mjs` stay as they are). New checks are `app/e2e/checks/<name>.mjs`, run inside `editor-e2e.lock` against `ng serve`; the gate only type-checks.
- Engine API: the tarball offers `TypeRegistry.register/replace/get/has/getMeta/all/_clear`, no unregister. Nothing may call an API the tarball lacks, and no tarball is changed.
- English UI keys go to both `app/src/app/i18n/en.ts` and `uk.ts`.
- Nothing in `planning` is written by builders.

## Chosen Approach
Reset on the editor side (D1, D4): one `resetForProject()` per service, one wiring point in `CommandsService`. Quarantine a throwing class with a stub carrying its meta (D9). Small data-safety fixes inside `CodeEditorService` (D5-D7) and `addLibrary` (D8). Checks only add files.

## Rejected Approaches
Page reload per switch; waiting for engine `unregister`; second-scene swap for C4r10; silent recreate on Save (see D1, D9, D5 in research).

## Implementation Phases

### Phase 1: Code-tab state reset and Save safety (DEBT-1 service half, DEBT-2, DEBT-3, DEBT-4)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/code-editor.service.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C4r11s.mjs
**AC:** MS-3 (to be assigned): Save never recreates a vanished file or loses a press to a focus check, and no false "changed" question appears for a file outside `scripts/`.
**Risk:** risk

**Goal:** `CodeEditorService` has `resetForProject()` and a Save that cannot lose or invent data.

**Scope:**
- IN: new `public resetForProject(): void` sets `file` to null, `_dirty` false, clears `_stamps`, bumps `_revision` and `diskReload`. In `save()`: after the `_changedOnDisk` test, if `modifiedAt(file.path)` is null, ask with `code.recreateTitle` ('Recreate the missing file?') and `code.recreateMessage` ('{path} was deleted or renamed outside the editor. Saving writes it again.'), confirm label `scene.replace` key reused; decline returns false and leaves the buffer dirty. A press while `_checking` awaits a stored `_checkRun: Promise<void> | null` (set in `checkOutsideEdits`, cleared in its `finally`) and then continues; `_saving` still blocks a second save. `_changedOnDisk`: no stamp means changed only when `path.startsWith('scripts/')`; `reloadScripts()` re-stamps the open file after its re-seed. Ukrainian strings in `uk.ts`.
- OUT: the call sites (Phase 2); the panel; the runtime.

**Edge cases:** the file reappears between the ask and the write (write proceeds); the check throws (the `finally` still clears `_checkRun`); the open file is `scripts/` and unstamped (still "changed", C4r18 stays); no open file (`resetForProject` is a no-op beyond the stamps).

**Produces:** `CodeEditorService.resetForProject(): void` (Phase 2 calls it); keys `code.recreateTitle`, `code.recreateMessage` in en and uk.

**Done when:**
- [ ] DW-1.1: check `C4r11s.mjs` (DEBT-2): open `scripts/Scenario.ts`, type, delete the file on disk with `seed`-style OPFS removal inside the page, Ctrl+S: dialog titled `Recreate the missing file?` appears; Cancel leaves no file and the `.dot.unsaved` mark; Ctrl+S again and the confirm button recreates it with the typed text.
- [ ] DW-1.2: same check (DEBT-3): `holdStampRead(page)` stalls a focus check, Ctrl+S is pressed, the stall is released: the file on disk contains the typed text and the mark is gone.
- [ ] DW-1.3 (DEBT-4): same check: an edited `scripts/Scenario.ts`, saved and reloaded, does not ask on the next Save. The non-`scripts/` branch cannot be reached from the UI today; the type-check is its only evidence and the report says so.
- [ ] DW-1.4 (dirty): Save with the file present and unchanged writes without any dialog (`dialog count 0`).
**Done when (command):** `cd WebEngineTSEditor/app && npx tsc --noEmit -p tsconfig.app.json`; checks run by the verifier: `ONLY=C4r11s node e2e/run-checks.mjs`.

### Phase 2: Wire the reset, null-target add (C4r6, DEBT-1, DEBT-5)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1, Phase 3
**File scope:** WebEngineTSEditor: app/src/app/services/commands.service.ts, app/e2e/checks/C4r6.mjs, app/e2e/checks/C4r11.mjs, app/e2e/checks/C4r11n.mjs
**AC:** MS-3 (to be assigned): after a project switch or close, the Code tab, the registry and the Add Component list show only the new project.
**Risk:** risk

**Goal:** every switch and close resets the Code tab and the script registry once; a gone target adds nothing.

**Scope:**
- IN: `CommandsService` injects `ScriptRuntimeService`. At the start of `_settle` (before `reloadScripts()`, `:539`) and in `closeProject` (after `_resetScene()`): `this._code.resetForProject(); this._runtime.resetForProject();`. `addLibrary`: right after `const path = this._pathOf(target);` add `if (!path) return;`.
- OUT: the runtime method itself (Phase 3); changing the guard order of `_confirmDiscard`.

**Edge cases:** `_settle` returns early when the project is locked elsewhere (reset has already run: harmless, the project is closed); `closeProject` declined at the discard question (no reset); a null path after the target was destroyed (nothing written, no history entry).

**Produces:** none.

**Done when:**
- [ ] DW-2.1: `C4r6.mjs`: project A with `scripts/components/Pickme.ts`; open it in the Code tab; switch to B (recipe `run.mjs:2614-2654`: `pick`, `menu(page,"File","Open Project")`); the Code tab shows its empty state; open `scripts/Scenario.ts` of B and its text is B's. Dirty variant: type in A first, the switch asks about unsaved changes, Discard, the Code tab is empty afterwards, B's file is untouched.
- [ ] DW-2.2: `C4r11.mjs`: A has `Enemy` (field `speed`), B has a scene object with an `Enemy` component (field `hp: 7`) and no `Enemy.ts`. Open A, switch to B with the probe enabled: `__wetsProbe.scriptClass("Enemy") === null`; the inspector of the B object shows the Missing script section and `hp` 7; save, `readDisk` of B's scene still has `hp` 7; Add Component in B does not list `Enemy`.
- [ ] DW-2.3: `C4r11.mjs` (close): close the project from the menu, open A again: `Enemy` registers again and a built-in (`Rigidbody`) is still addable.
- [ ] DW-2.4 (dirty, `C4r11n.mjs`): `slowLibraryWrite(page, ...)` holds the add; the target is deleted in the hierarchy before the first await resolves: afterwards `scripts/library/<Name>.ts` does not exist on disk when the path was null at click time. If the delete cannot be timed before the click handler, select-then-delete-then-trigger the command through the menu and assert no file and no history entry.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r6 node e2e/run-checks.mjs`; `ONLY=C4r11 node e2e/run-checks.mjs`.

### Phase 3: Script runtime reset (C4r11 core)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/script-runtime.service.ts
**AC:** MS-3 (to be assigned): the registry holds only the engine's built-ins until the new project's scripts load.
**Risk:** risk

**Goal:** `ScriptRuntimeService.resetForProject(): void`, the registry back to its start state.

**Scope:**
- IN: constructor snapshot `_builtins: Array<[string, AnyCtor, ClassMeta]>` from `TypeRegistry.all` with `get` and `getMeta` (skip a name whose meta is null). `resetForProject()`: `URL.revokeObjectURL` every `_loaded` url, `_loaded.clear()`, `_classes.clear()`, `TypeRegistry._clear()`, `TypeRegistry.register(...)` for every snapshot entry, then `moduleCount.set(0)`, `classNames.set([])`, `notes.set([])`. Set a flag `_resetGen++`; at its end `_reloadPass` skips `_rebuildScene` and the registration of a pass that began before the reset (compare the generation read at the pass start).
- OUT: `component-registry.service.ts` (it reads the registry, so it needs no change); any engine change.

**Edge cases:** reset while a pass is in flight (generation test); a second reset in a row; a snapshot name whose class shares a prototype chain with a script (never: scripts load later).

**Produces:** `ScriptRuntimeService.resetForProject(): void` (Phase 2 calls it).

**Done when:**
- [ ] DW-3.1: `npx tsc --noEmit -p tsconfig.app.json` is clean.
- [ ] DW-3.2: reading the file, the snapshot is taken in the constructor before any `reload()`, and `resetForProject` calls `_clear()` only together with the re-registration loop (reviewer greps both in one function).
- [ ] DW-3.3 (dirty, proven by Phase 2's `C4r11.mjs` DW-2.3): after reset the number of names in `TypeRegistry.all` equals the number before the first script loaded.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`.

### Phase 4: A throwing constructor keeps the world (C4r10)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 3
**File scope:** WebEngineTSEditor: app/src/app/services/script-runtime.service.ts, app/e2e/checks/C4r10.mjs
**AC:** MS-3 (to be assigned): a script whose constructor throws during the rebuild costs no object and no field, and the Console names the script.
**Risk:** risk

**Goal:** `_rebuildScene` survives a throwing class.

**Scope:**
- IN: wrap `this._scene.loadFromJSON(saved)` in `try`; in `catch (err)`: for each name in the classes this pass registered (`imported`, passed in as a parameter), build `class Quarantined extends Component {}`, `TypeRegistry.replace(name, Quarantined, meta)` with the `getMeta` of the failed class; `console.error('[Script] ' + name + ' threw while the scene was rebuilt: ' + message)` with `this._console.push({level:'error', message, jump:{path, line:1}})` where `path` is the key of `_classes` that holds the name; then `this._scene.loadFromJSON(saved)` again; if that also throws, log once and leave the scene as the engine left it. Remove nothing from `_loaded` (the file stays "loaded" until its code changes).
- OUT: `scene.service.ts` stays as it is (decision D9); no engine change (D10).

**Edge cases:** two classes, one throws (the other keeps its real class: replace only the one that threw, found by testing `new ctor` is not possible, so replace all classes registered by the same pass whose module path appears in the error stack; if none matches, replace all of this pass's classes); a field initializer `target = GameObject.find("P")!.transform`; a pass whose `saved` is empty (no rebuild runs, unchanged).

**Done when:**
- [ ] DW-4.1: `C4r10.mjs`: project with a scene of three objects (one named `P`, one with a Rotator field set, one child) and a script `Bad.ts` whose field initializer is `target = GameObject.find("Nope")!.transform` on a `@Serializable` component; the scene also holds a `Bad` component. Open, edit `Bad.ts` to add a comment, Ctrl+S: all three objects and the Rotator field are still in the hierarchy, `readDisk` of the scene after the editor save still lists them, the Console row contains `Bad` and `threw`.
- [ ] DW-4.2 (dirty): a second Ctrl+S with the same broken file keeps the world (no second quarantine error is required, no crash).
- [ ] DW-4.3: fixing `Bad.ts` and saving again registers the real class: `__wetsProbe.scriptClass("Bad")` returns a parent that is not `Component`'s stub (token changes).
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; `ONLY=C4r10 node e2e/run-checks.mjs`.

### Phase 5: AC-11 and AC-12 checks (DEBT-6)
**Skills:** none -- tests only, behaviour exists
**Model:** sonnet
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTSEditor: app/e2e/checks/C4r12.mjs
**AC:** MS-3 (to be assigned): AC-11 and AC-12 of MS-2 are pinned by a committed check.
**Risk:** normal

**Goal:** committed e2e for the two spec items.

**Scope:**
- IN: AC-11: project with `scripts/library/Rotator.ts` holding `// my own draft\n` (non-empty, does not compile); select an object, Add Component, Library, Rotator: a dialog titled by `insp.libraryReplaceTitle` appears (read the exact text with `dialogTitle`), its message contains `scripts/library/Rotator.ts`; Cancel: file byte-identical via `readDisk`, no Rotator on the object. Then a zero-byte file and a missing file: written without a dialog, Rotator attached. AC-12: scene with two roots both named `Twin`; select the second, add Rotator: the second has the component, the first has none, after the rebuild (hierarchy shows the same order), and after `save(page)` plus reopening the project through `menu "File"` Open Project of the same folder.
- OUT: the case-variant file name (C4r12a); no source change.

**Edge cases:** Windows-style case (not tested here); the dialog being the native one (`page.nativeDialogs` must stay 0).

**Done when:**
- [ ] DW-5.1: the AC-11 legs above pass on the base build (this check pins existing behaviour and cannot fail on the base; a mutant that skips the confirm makes the Cancel leg fail, which the builder shows once by reading the code path, not by editing it).
- [ ] DW-5.2: AC-12 legs pass, including after reopen.
- [ ] DW-5.3 (dirty): the Cancel leg asserts the file bytes, not only the absence of the component.
**Done when (command):** `ONLY=C4r12 node e2e/run-checks.mjs`.

## Test Coverage
Behavioural, e2e only (the editor has no unit harness). Every code phase has a dirty path (decline, null target, stalled check, second broken save).

## Test Plan
Per phase, `npx tsc --noEmit -p tsconfig.app.json`; the new checks run by the verifier in `editor-e2e.lock`. Phase 5 and phase 2 checks run on the base to show Phase 2's fail there (DW-2.1, DW-2.2 fail before the change). The full existing suite (`npm run e2e`) must stay green after Phase 2 and 4 (they touch the settle and rebuild paths).

## Assumptions
- `holdStampRead` and `slowLibraryWrite` can be armed as their names suggest; if not, the builder uses the nearest seam in `harness.mjs` and notes it.
- `TypeRegistry._clear` is public in the tarball typings (d.ts:12671); if a type error says otherwise, cast through `unknown`, do not edit the tarball.

## Decision Log
D1-D11 in research.md; here: the reset call lives in `CommandsService` because it already owns the switch order (`_resetScene`, `_settle`).

## Notes
- Phases 1, 3, 5 are file-disjoint and can run at once; Phase 2 after 1 and 3; Phase 4 after 3 (same file as Phase 3).
- Serial files: `commands.service.ts` is also touched by C4r12a if it reaches `addLibrary` (predecessor: C4r12a, `library.service.ts` first); `script-runtime.service.ts` by C4r8b only through e2e, no conflict. `code-editor.service.ts`: no other row.
- Lead action: add ENGINE-GAPS rows (D10): `TypeRegistry.unregister`, and per-component construction isolation in `SceneSerializer`.
- Unfixed by design: old project's module-level timers (D3).
