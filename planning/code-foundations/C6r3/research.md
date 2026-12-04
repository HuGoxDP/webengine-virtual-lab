# Research: C6r3 — per-camera LOD selection for render targets (MS-2), with M0.2hr6

**One line:** a camera that renders into a texture selects its own LOD, and an on-demand render sees mesh edits of the
same frame.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed — requirements fixed by the MS-2 spec (AC-6, U-5, shared decision
"C6r3"). **Still open:** nothing.
**Base read:** WebEngineTS `ms/2` `db8aa0f` (C4r8, C6r9, M0.2hr3 landed).

## Facts
1. `LODGroup._updateAll()` runs once per frame before `_render()` (`Application._loop` step 7d; also `updateEditMode`)
   and selects against `Camera.main`, which **may be a target camera** (`Camera.ts:97-112` does not look at `targetTexture`).
   `_render()` draws every target camera through `_renderOne`, then `Camera._screenCamera()` (main's rule over cameras without
   a target) directly through the backend. With no target camera the two are the same camera.
2. `_renderOne(camera)` is the one dispatch for the loop's target pass **and** for `Camera.render()` (through
   `Camera._renderHook`). With `target === null` it draws on the surface: the on-demand screen path (the editor's Scene view).
3. `LODGroup._updateLOD(cam)` applies only on an index change: `_applyVisibility(index)` writes `enabled` on every
   level's renderers, then `_currentIndex`. Content that enabled a renderer of an inactive level by hand keeps it while
   the index does not change. A selection that is undone later must therefore put the renderers' own `enabled`
   values back, not recompute them from the index.
4. `Behaviour.enabled` → `_onEnabledChanged` → `Renderer.onEnable/onDisable`: syncs `visible`; `MeshRenderer.onEnable`
   re-syncs geometry. No user callback runs. `LineRenderer`'s registry changes on enable/disable, but
   `LineRenderer._updateAll` is not running during `_render`. A line enabled only for a target camera is drawn with the
   geometry of its last flush (its ribbon faces `Camera.main`): a known limit, the same as today's facing rule.
5. The recording-backend test pattern (`Application.backendFactory`, `_render()` by cast) is in
   `tests/CameraTargetTexture.test.ts` and `tests/RenderTextureFrame.test.ts`.
6. **M0.2hr6** (MS-2 batch review 2026-11-30, verified in code): `Camera.render()` (`Camera.ts:589-593`) syncs transforms but
   does not call `MeshRenderer._flushDirty()`. Since M0.2hr3 a mesh write only marks the renderer dirty, so an on-demand
   render in the same frame draws the old geometry. Before M0.2hr3 the write was immediate, so this is a regression made
   inside MS-2. `_render()` and `warmupShaders()` do flush. `Application.ts` already imports `MeshRenderer`; `Camera.ts` does
   not, so the flush belongs at the top of `_renderOne`.
7. `MeshRenderer.onEnable` during a selection reads `mesh._internalGeometry`, which flushes the mesh; a clean mesh is not rebuilt.
8. `Application.dispose()` does not clear `MeshRenderer._dirtyRenderers`.

## Decisions
- **D1** Selection happens in `_renderOne`, in the `target !== null` branch only: select for `camera`, draw, put the previous
  state back in `finally`. The loop's target pass and `Camera.render()` into a target behave the same; the null-target
  branch is untouched (U-5).
- **D2** Restore is a snapshot, not a re-selection. `LODGroup._selectFor(camera)` returns a token (the groups whose index
  changed, each with its previous index and its renderers' previous `enabled`), or `null` when nothing changed;
  `LODGroup._restoreSelection(token)` puts them back. No allocation when no group changes; works when `Camera.main` is null.
- **D2a** The screen camera: when a target camera exists and `Camera._screenCamera()` is not `Camera.main`, `_render()` calls
  `LODGroup._selectFor(screenCamera)` after the target pass and drops the token, so the screen draw and the state after the
  frame are S's selection (AC-6). Otherwise `_updateAll` already selected for S and nothing is called (U-5).
- **D3** Groups: the active and enabled ones of the registry. Destroyed renderers are skipped on restore
  (`r != null && r.exists()`); a group destroyed meanwhile is skipped.
- **D4** A renderer shared by two groups or two levels: restore runs newest first, so the first recorded value wins.
- **D5** M0.2hr6: `_renderOne` starts with `MeshRenderer._flushDirty()` (cheap on an empty set; in `_render` the set is
  already empty by then). `Application.dispose()` clears the set through a new `@internal` `MeshRenderer._resetDirty()`.
- **D6** No public API. CHANGELOG *Changed*: content with a `LODGroup` and a target camera draws other levels (and other
  triangle counts) into the target. *Fixed*: `Camera.render()` sees mesh edits of the same frame.
