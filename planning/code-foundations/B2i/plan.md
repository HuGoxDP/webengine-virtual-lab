# Plan: B2i — Scene view honours eye and pick: hidden objects are not drawn, locked ones not picked

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Serial with C4r9a Phase 1 and C4r16 Phase 8 (`viewport.service.ts`), after C4r9a.
> 2. Overview amendments of B2 apply.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M (≈ 200 lines + check). **Base:** `origin/ms/2` with B2d. Read first: `code-foundations/B2/research.md` facts 12, 14 and D5–D7; constraints in
`code-foundations/B2/plan.md`.
---
## Context
**Problem:** the flags of B2d have no effect in the Scene view. **Success:** drawing and picking follow them; the scene itself is untouched.
## Constraints
- Nothing enters the engine scene; every changed `visible` is back before `draw()` returns. No per-frame allocation when no object is hidden.
## Chosen Approach
**Hooks around the one engine render**, as the lighting override does. **Fallback:** none needed.
## Rejected Approaches
- **`setActive(false)`:** it would be saved and would run script callbacks.
- **three layers:** the engine's own layers would collide.

---
## Implementation Phases

### Phase 1: drawing
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/scene-view/scene-visibility.ts, app/src/app/scene-view/scene-view-renderer.ts, app/src/app/scene-view/component-gizmos.ts, app/src/app/viewport.service.ts
**AC:** MS-3 (to be assigned): a hidden object is not drawn in the Scene view and nothing about the scene changes
**Risk:** normal

**Goal:** hidden objects, their gizmos, icons and outline disappear.

**Scope:**
- IN: `class SceneVisibility`: `hide(roots: readonly THREE.Object3D[]): void` (traverse; each visible `isMesh`, `isLine`, `isPoints` or `isSprite` is remembered
  in a reused array and set `visible = false`) and `restore(): void`.
- IN: `SceneViewRenderer.sceneFilter: { before(): void; after(): void } | null`. In `draw()` the existing `try` starts with `before()`, directly ahead of
  `r.render(engineScene, cam)`; `after()` is the first statement of the existing `finally`.
- IN: `ViewportService` gets `HierarchyStateService` by `inject()`, sets the filter in `attach`, null in `detach`. It keeps one reused list of hidden objects
  (`_internalObject3D` of those with `isHidden`), rebuilt when `state.revision()` or `scene.revision()` changed since the last frame, emptied in `detach`.
- IN: `ComponentGizmos.skip: ((go: GameObject) => boolean) | null`, tested next to `activeInHierarchy`; the same test in `_placeIcons`. The selection effect
  leaves hidden objects out of `setTargets` and also reads `state.revision()`.
- OUT: the transform handles (Unity keeps them), lights, `threeInfo`.

**Edge cases:** a hidden parent with a light child (it still lights); inactive and hidden; destroyed while hidden; wireframe and lighting-off modes; the render
throws (restored by `finally`); detach.

**Done when:**
- [ ] DW-1.1: with key `Cube` in `hidden` the cube's screen rectangle has the empty scene's `pixelStats` (± 2 %); its twin beside it is drawn.
- [ ] DW-1.2: hidden parent: its child cube is not drawn; a directional light under it still lights the other cube (pixel unchanged ± 2 %).
- [ ] DW-1.3: after a frame every `visible` flag of the engine three scene (walked through `window.__wetsEngine`) is as before.
- [ ] DW-1.4: `iconCounts()` and `gizmoInfo()` leave a hidden camera out.

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json && npx ng build --base-href /editor/`

### Phase 2: picking and the check
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/scene-view/scene-picker.ts, app/src/app/viewport.service.ts, app/e2e/checks/B2i.mjs
**AC:** MS-3 (to be assigned): a click goes through a locked, hidden or inactive object to what is behind it
**Risk:** normal

**Goal:** one predicate for click, rectangle and drag start.

**Scope:**
- IN: `ScenePicker.selectable: (go: GameObject) => boolean`, default `go => go.activeInHierarchy`; the viewport sets `activeInHierarchy && !isHiddenInScene &&
  !isLockedInScene`. `pick` and `pickRect` use it. `_pickAt` uses `this._picker.pick` (after `Transform._syncAllDirty()`); `_firstOwner` and `_buildObjectMap`
  are removed. `_objectMap` loses its static cache and is built per call (fact 12). `screenRect` (probe) is not filtered.
- OUT: handles, gizmo icons.

**Edge cases:** two overlapping cubes with the near one locked; a rectangle over a locked and a free cube; a child of a locked parent; an object created after the
first pick; a locked object selected from the Hierarchy (works).

**Done when:**
- [ ] DW-2.1: a click on the near locked cube selects the far cube; with both locked the selection clears.
- [ ] DW-2.2: a rectangle selects only the free cube; a child of a locked parent is not picked.
- [ ] DW-2.3: an inactive cube is not picked.
- [ ] DW-2.4 (dirty): after one Scene-view click create a cube and press on it: it is selected and `.vp-rect` is not displayed during the press.
- [ ] DW-2.5: `B2i.mjs` covers DW-1.1–1.4 and 2.1–2.4 with a seeded `.editor/hierarchy.json`. Must fail on base: DW-1.1, 2.1, 2.3.
- [ ] DW-2.6: the frozen suite's selection, gizmo and lighting scenarios (`npm run e2e` on the built bundle) are as green as on the base.

**Done when (command):** `cd app && npx ng build --base-href /editor/ && ONLY=B2i npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100% of the behaviours above.
## Test Plan
- [ ] `B2i.mjs`. Integration: DW-2.6. Manual: none.
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `inject(HierarchyStateService)` in `ViewportService` makes no DI circle | high (it depends on SceneService and ProjectService only) | 1 | pass it to `attach` |
## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Inactive objects are not pickable | keep today's accident | they are not drawn, Unity does not pick them | 2 |
---
## Notes
- Runs beside B2e and B2f (no shared file). No other row of this stage edits `viewport.service.ts` or `scene-view/`.
