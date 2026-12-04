# Research: C4r15a — Library `ToggleVisibility` restores only what it hid

**One line:** the second press must enable only the renderers the first press disabled.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (checkpoints delegated). **Still open:** nothing.
**Base read:** WebEngineTSEditor `ms/2` `14e00ec`.

## Facts
1. The row is right: `app/src/app/library/ToggleVisibility.ts:9-20` writes `renderer.enabled = !this._hidden` to every renderer of the object and its children,
   so a press after a hide also enables one the author had disabled.
2. The source is a string copied into `scripts/library/ToggleVisibility.ts` when the author adds it; files already in projects keep the old text.
   It is compiled by the editor's Babel (legacy decorators, class properties) and by ScenarioCreator's strict `tsc`.
3. `getComponentsInChildren(Renderer, true)` includes inactive children; `EngineObject.exists()` is false for a destroyed renderer.
4. Only `@SerializedField` members are saved, so a private list never reaches the scene file.
5. `app/e2e/checks/C4r15.mjs` (frozen) has two enabled renderers: hide both, show both. It drives `Input` itself; the same driving works after EdInput.
6. `app/src/app/library/ToggleVisibility.ts` imports under plain `node` 24 (`TOGGLE_VISIBILITY_SOURCE`).

## Decisions
- **D1** Keep `_hidden`; add `private _hid: Renderer[] = []`. On hide: the list of renderers with `enabled === true`, each set to false. On show: each listed one
  that still `exists()` is set to true, then the list is emptied. Rejected: a per-renderer map of states (the list already says it).
- **D2** A renderer another script enabled while hidden stays enabled; one added while hidden is not touched. Rejected: hiding late additions (per-frame work).
- **D3** No migration of copied files (they belong to the author, C4r12). A script rebuild during Play forgets the list: until Stop, as any private state.
- **D4** Own plan: no file shared with C4r9a or EdInput.
