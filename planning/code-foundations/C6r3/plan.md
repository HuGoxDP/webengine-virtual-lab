# Plan: C6r3 — a render-target camera selects its own LOD; M0.2hr6 — on-demand render flushes mesh edits (MS-2)
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (≈ 70 non-test lines). **Base:** `origin/ms/2` (M0.2hr3 landed, `db8aa0f`). Covers ROADMAP rows **C6r3** and **M0.2hr6**.
---
## Context
**Problem:** every target camera is drawn with the LOD chosen for `Camera.main` (AC-6); and since M0.2hr3 `Camera.render()`
draws a mesh edited in the same frame with its old geometry (M0.2hr6).
**Success:** AC-6 (hidden), U-5, and AC-5/U-4 also for on-demand renders. Facts 1–8 and decisions D1–D6:
`code-foundations/C6r3/research.md`. **Read it first.**

## Constraints
- **Test guard:** no existing test file is modified, deleted or renamed; new tests in the new files below.
- No new public API, nothing exported from `index.ts`; `recalculate()` and `_updateAll()` unchanged (U-5).
- Serial file `Application.ts`: M0.2hr3 (landed) → C6r3. `WebGLRenderBackend.ts` and `Camera.ts` are **not** touched, so C6r2
  can be built in parallel (both add a CHANGELOG bullet: on a conflict keep both).
- No `release:local`, no consumer change.

---
## Implementation Phases

### Phase 1: On-demand renders flush dirty meshes (M0.2hr6)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/Application.ts, src/engine/core/rendering/MeshRenderer.ts, tests/OnDemandRenderMeshFlush.test.ts
**AC:** AC-5, U-4
**Risk:** normal

**Goal:** `Camera.render()` draws the geometry as written, with exactly one rebuild.

**Scope:**
- IN: `MeshRenderer._flushDirty()` as the first statement of `_renderOne`; `@internal static _resetDirty()` in `MeshRenderer`
  (clears the set), called by `Application.dispose()` beside the other module resets; one comment.
- OUT: `Camera.ts`; the dirty-set logic; the two existing flush sites.

**Edge cases:** an empty set; a renderer destroyed while dirty; `Camera.render()` twice without an edit between.

**Produces:** inside `_renderOne`, no mesh is dirty when the backend is called (Phase 2 edits the same routine).

**Done when:**
- [ ] DW-1.1: recording backend; write `vertices` on a drawn mesh, then `camera.render()` (screen and target): at the
  `renderScene` call the renderer's three geometry has the new position count and `localBounds` are the new ones.
- [ ] DW-1.2: five data writes, then `camera.render()` → `Mesh.prototype._syncToThree` called once; a second `camera.render()` → no further call.
- [ ] DW-1.3 (dirty): destroy the renderer between write and `render()` → no throw; after `Application.dispose()` the dirty set is empty.
- [ ] DW-1.4: `npx vitest run tests/OnDemandRenderMeshFlush.test.ts tests/CameraRenderFlush.test.ts tests/MeshRendererDeferredFlush.test.ts tests/CameraTargetTexture.test.ts`; `npx tsc --noEmit`.

### Phase 2: Per-camera selection around a target render
**Skills:** code-foundations:aposd-designing-deep-modules, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTS: src/engine/core/components/LODGroup.ts, src/engine/core/Application.ts, tests/LODGroupTargetCamera.test.ts
**AC:** AC-6, U-5
**Risk:** normal

**Goal:** at T's `renderScene` call every active group shows T's level; afterwards everything is as before.

**Scope:**
- IN: `LODGroup` — `@internal static _selectFor(camera: Camera): LODSelectionToken | null` and
  `@internal static _restoreSelection(token: LODSelectionToken | null): void` per D2–D4 (the token type is not exported from
  `index.ts`). In `_renderOne`'s target branch, after the aspect update:
  `const token = LODGroup._selectFor(camera); try { this._backend.renderScene(SceneManager.activeScene, camera, target); } finally { LODGroup._restoreSelection(token); }`.
  In `_render()`, after the target pass: D2a (only when a target camera was drawn and the screen camera is not `Camera.main`).
  The class JSDoc sentence "Selection runs once per frame against Camera.main" is brought up to date.
- OUT: the `target === null` branch, `_updateAll`, `recalculate`, `_updateLOD`'s rule, LineRenderer facing.

**Edge cases:** no group; no `Camera.main` (only target cameras); a group culled (`-1`) in either selection; a group not yet
evaluated; `renderScene` throwing; a renderer destroyed during the render; a renderer listed in two groups; a hand-enabled
renderer of an inactive level (fact 3); two target cameras at different distances in one frame.

**Done when:**
- [ ] DW-2.1 (AC-6): T beside the group, S far: at T's call `currentLOD === 0` and only level 0's renderers are enabled; at
  S's call the last level; after the frame `currentLOD` equals S's selection. Driven as the loop does: `LODGroup._updateAll()`, then `_render()`.
- [ ] DW-2.1a (D2a): T created first and nothing tagged `MainCamera` (so `Camera.main` is T): at S's call and after the frame
  `currentLOD` is S's selection; with S tagged `MainCamera` the same.
- [ ] DW-2.2: two target cameras at different distances each see their own level; a target camera that sees the group as
  culled draws none of it and S is unaffected.
- [ ] DW-2.3 (U-5): no target camera → spies on `_selectFor`/`_restoreSelection` are not called; `Camera.render()` with no target changes no selection.
- [ ] DW-2.4: `Camera.render()` on a disabled camera with a target selects for it and restores; with `Camera.main === null` the previous state comes back.
- [ ] DW-2.5 (dirty): `renderScene` throws → state restored and the error propagates; a renderer destroyed inside
  `renderScene` → restore does not throw; the hand-enabled and shared-renderer cases.
- [ ] DW-2.6: `npx vitest run tests/LODGroupTargetCamera.test.ts tests/LODGroup.test.ts tests/CameraTargetTexture.test.ts tests/RenderTextureFrame.test.ts`; `npx tsc --noEmit`.

### Phase 3: CHANGELOG and full checks (integrator)
**Skills:** none -- release-note text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 2
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** AC-6
**Risk:** normal

**Goal:** the release notes say what changed (D6).

**Done when:**
- [ ] DW-3.1: `[Unreleased]` has a *Changed* bullet (per-camera LOD into targets; triangle counts of such content change)
  and a *Fixed* bullet (`Camera.render()` and same-frame mesh edits); the C6 bullet's "Not in this release" list no longer
  names per-camera LOD.
- [ ] DW-3.2: typecheck, the full test run and the build are green.
**Done when (command):** `npm run typecheck && npx vitest run && npm run build`

---
## Test Coverage
**Level:** 100% of the new and changed routines.
## Test Plan
- [ ] DW-1.1–1.3 in `tests/OnDemandRenderMeshFlush.test.ts`, DW-2.1–2.5 in `tests/LODGroupTargetCamera.test.ts` (recording backend
  copied from `RenderTextureFrame.test.ts`; `currentLOD` and `enabled` recorded **at call time**).
- [ ] Must fail on the base (record "fails on base: yes" in the commit body): DW-1.1, DW-1.2, DW-2.1, DW-2.1a, DW-2.2, DW-2.4.
---
## Notes
- C6r2 (culling mask) wraps `WebGLRenderBackend.renderScene`; this plan wraps the call in `Application._renderOne`. They nest
  without sharing state (`visible` hide/restore inside, `enabled` outside).
- The hidden AC test drives the frame through `Application.backendFactory`; nothing here depends on a real backend.
