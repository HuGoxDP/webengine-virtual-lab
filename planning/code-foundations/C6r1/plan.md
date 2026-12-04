# Plan: C6r1 — screen cameras stacked by depth

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. D7 also: reuse keeps the base's LOD casters; say so in the `_renderOverlay` comment and in the CHANGELOG bullet.
> 2. Serial file `Application.ts`: C6r3, C5b, then C6r1.
> 3. Before landing the lead greps WebEngineTS-Benchmarks for `CameraClearFlags.Depth` and `.Nothing`; a hit means its numbers change and goes into the CHANGELOG bullet.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 130 non-test lines). **Base:** `origin/ms/2` with C6r2 and C6r3 landed.
---
## Context
**Problem:** only one camera reaches the screen; a camera with `depth = 1` and `clearFlags = Depth` (the guide's own example) is never drawn.
**Success:** overlays (research D1) are drawn over the base in depth order; content without an overlay draws and measures exactly as
before. Facts 1–12 and decisions D1–D12: `code-foundations/C6r1/research.md`. **Read it first.**

## Constraints
- **Test guard:** no existing test file is modified, deleted or renamed; new tests in the new files below, no `skip`/`todo`.
- Public surface: one optional fourth parameter of `RenderBackend.renderScene`. Nothing new is exported from `index.ts`, nothing serialized.
- The base call stays `renderScene(scene, screenCamera)` with two arguments.
- No `release:local`, no consumer change.

## Chosen Approach
**Flag as the opt-in, an `overlay` argument on the frame seam.** Old opaque second cameras stay invisible; the documented example works.
**Fallback:** if a consumer is found that relies on an invisible Depth / Nothing camera, add a static off switch in a new row.
## Rejected Approaches
- **All screen cameras in depth order (Unity):** changes pixels of old content with a second default camera.
- **An explicit switch:** new public API, and the guide's example still would not work.
- **Overlays inside the composer:** rebuilds the pipeline per camera per frame.

---
## Implementation Phases

### Phase 1: The WebGL backend draws an overlay
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-designing-deep-modules
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/rendering/RenderBackend.ts, src/engine/core/rendering/WebGLRenderBackend.ts, tests/WebGLOverlayCamera.test.ts
**AC:** MS-3 (to be assigned): a call `renderScene(scene, camera, null, true)` clears at most the depth of the camera's rect, draws no background, and leaves every renderer setting as it found it.
**Risk:** normal

**Goal:** `renderScene(scene, camera, null, true)` draws the camera over what the surface already holds.

**Scope:**
- IN: `overlay?: boolean` as the fourth parameter in `RenderBackend.renderScene` and its JSDoc (D5). In `WebGLRenderBackend`:
  - `renderScene(scene, camera, target = null, overlay = false)`: `target !== null` → `_renderToTarget` (the flag is ignored);
    `target === null && overlay` → new `_renderOverlay(camera, threeScene, threeCamera)`; else `_renderToSurface`. All three stay inside
    C6r2's `LayerCulling` window.
  - `_applySurfaceViewport(vp: Rect): void`: the viewport/scissor block of `_renderToSurface` moved out unchanged (same calls, same
    order); both paths call it after `getSize(_backendSize)`.
  - two private fields: `_surfaceDepthLost` (boolean) and `_shadowMask` (number). `_renderToSurface` sets, after its draw,
    `_surfaceDepthLost = PostProcessing.enabled && PostProcessing.effects.length > 0` and `_shadowMask = camera.cullingMask | 0`.
  - `_renderOverlay`, in this order:
    1. `getSize(_backendSize)`; return when `!(vp.width > 0 && vp.height > 0)`;
    2. save `autoClear`, `info.autoReset`, `shadowMap.autoUpdate`, `threeScene.background`; the rest in `try`;
    3. `autoClear = false`, `info.autoReset = false`, `background = null`; `shadowMap.autoUpdate = false` when `(camera.cullingMask | 0) === this._shadowMask`;
    4. if `_surfaceDepthLost`: `setViewport(0, 0, w, h)`, `setScissorTest(false)`, `clear(false, true, false)`, `_surfaceDepthLost = false`;
    5. `_applySurfaceViewport(vp)`; when the flag is `Depth`: `clear(false, true, false)`;
    6. `render(threeScene, threeCamera)`; `_shadowMask = camera.cullingMask | 0`;
    7. `finally`: the four saved values, `setViewport(0, 0, w, h)`, `setScissorTest(false)`.
- OUT: `_renderToTarget`, `PostProcessing.ts`, `RenderSettings.ts`, `warmup`, `readPixels`, `Application.ts`, `Camera.ts`.

**Edge cases:** `render` throws (everything restored); a post-processed base followed by two `Nothing` overlays (one full depth clear, the
second keeps the first's depth); zero, negative or NaN rect sides; an overlay with another culling mask, then one with the base's mask
(the maps are redrawn for both); `background` null before the call; shadows disabled; tests build the backend with
`Object.create(prototype)`, so field initialisers do not run: the code must work with both fields `undefined`.

**Produces:** `renderScene(scene: Scene, camera: Camera, target?: RenderTexture | null, overlay?: boolean): void`.

**Test approach:** fake renderer as in C6r2's `tests/CameraCullingMask.test.ts` (copied, not imported) plus
`info = { autoReset: true }`, `shadowMap = { autoUpdate: true }`, and a log of every call with, for `render`, the values of `autoClear`,
`info.autoReset`, `shadowMap.autoUpdate` and `scene.background` at call time.

**Done when:**
- [ ] DW-1.1: a `Depth` overlay after a base: its log holds exactly one `clear(false, true, false)`, between the viewport setup and `render`; a
  `Nothing` overlay: no `clear`; neither calls `setClearColor`; at `render` time `autoClear === false` and `background === null`.
- [ ] DW-1.2: rect (0.5, 0.5, 0.5, 0.5) on 800×600 → `setViewport(400, 300, 400, 300)`, `setScissor(400, 300, 400, 300)`, `setScissorTest(true)`
  before the clear; a rect with a zero, negative or NaN side → no `clear` and no `render`.
- [ ] DW-1.3: after the call `autoClear`, `info.autoReset`, `shadowMap.autoUpdate` and `background` (a texture object) are the values from before, the
  viewport is (0, 0, 800, 600), the scissor test is off.
- [ ] DW-1.4: same mask as the base → `autoUpdate === false` at `render`; another mask → `true`; then the base's mask again → `true`; a fourth
  overlay with that same mask → `false`.
- [ ] DW-1.5: `info.autoReset` is `true` at the base's `render` and `false` at the overlay's.
- [ ] DW-1.6: `PostProcessing.enabled` with one fake effect and `PostProcessing._render` stubbed: the first `Nothing` overlay clears depth once with the
  scissor off, the second not at all; a base without effects → none. `afterEach` calls `PostProcessing._reset()`.
- [ ] DW-1.7 (dirty): `render` throwing inside an overlay → everything of DW-1.3 holds and the error propagates; objects hidden by C6r2 are
  visible again.
- [ ] DW-1.8 (base unchanged): for a base with a `Depth` flag and for a target camera the log equals a literal expected list written in the test
  (the calls of the base commit); `overlay = true` together with a target changes nothing in that list. For the **target** camera the list holds only
  `setRenderTarget`, `clear`, `render`: never compare its `setViewport`/`setScissor`/`setScissorTest` calls (they are a defect that C6r4 Phase 1 removes).
- [ ] DW-1.9: `npx tsc --noEmit` clean.
**Done when (command):** `npx vitest run tests/WebGLOverlayCamera.test.ts tests/CameraCullingMask.test.ts tests/RenderTargetBackend.test.ts tests/RenderBackend.test.ts`

**Difficulty:** MEDIUM · **Uncertainty:** low.

### Phase 2: The frame draws the stack
**Skills:** code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTS: src/engine/core/Application.ts, src/engine/core/components/Camera.ts, tests/ScreenCameraStacking.test.ts
**AC:** MS-3 (to be assigned): in one frame the backend is asked for the base screen camera and then, with `overlay = true`, for every active untargeted camera with `clearFlags` Depth or Nothing and a greater `depth`, in ascending `depth`; no other camera reaches the surface.
**Risk:** normal

**Goal:** `_render` asks the backend for every overlay, after the base.

**Scope:**
- IN: `@internal static _screenOverlays(base: Camera): readonly Camera[]` in `Camera` per D1 and D4 (a shared frozen empty array when there is
  none). In `Application`: private `_renderOverlays(scene, base)` called right after `renderScene(scene, screenCamera)`; per overlay, skipped when
  `!cam.exists()`: `const token = LODGroup._selectFor(cam); try { this._backend.renderScene(scene, cam, null, true); } finally { LODGroup._restoreSelection(token); }`.
  JSDoc of `_render` (frame order), `CameraClearFlags.Depth/Nothing`, `Camera.depth` and `Camera.clearFlags`: the rule of D1, D3, D8 in plain words.
- OUT: `_screenCamera`, `Camera.main`, `render()`, `_renderOne`, `_resize`, `warmupShaders`, `Canvas`.

**Edge cases:** no camera at all (the clear path, no overlays); only overlay-flagged cameras (the first is the base); an overlay destroyed
or disabled between frames, or destroyed by a `renderScene` of the same frame; a destroyed `targetTexture` (raw field not
null → not an overlay); negative depths; `NaN` depth; equal depth.

**Done when:**
- [ ] DW-2.1: main (depth 0), A (`Depth`, 2), B (`Nothing`, 1): the recorded calls are `[main]` with two arguments, then `[B, null, true]`, `[A, null, true]`;
  two overlays of equal depth come in creation order.
- [ ] DW-2.2 (compatibility): a second untargeted camera with `SolidColor` or `Skybox` at any depth, and one with `Depth` at a depth equal to or
  below the base's, is not asked for; the recorded list is exactly `[main]`, two arguments.
- [ ] DW-2.3: an overlay-flagged camera with a target is drawn in the target pass only; a disabled one and one on an inactive GameObject are not
  drawn; one whose target was destroyed is not drawn.
- [ ] DW-2.4: with a `LODGroup` near the overlay and far from main, `currentLOD` at the overlay's call is the overlay's level and afterwards main's.
- [ ] DW-2.5: `Camera.render()` on an overlay without a target records one call whose fourth argument is not `true`.
- [ ] DW-2.6 (dirty): a `renderScene` that throws on an overlay restores the LOD selection and propagates; an overlay destroyed
  (`gameObject.destroyImmediate()`) by the base's `renderScene` is not drawn; `NaN` depth is not an overlay.
- [ ] DW-2.7: `captureFrame` records the same list as a frame (DOM stub copied from `tests/ApplicationCaptureFrame.test.ts`).
- [ ] DW-2.8: `npx tsc --noEmit` clean.
**Done when (command):** `npx vitest run tests/ScreenCameraStacking.test.ts tests/CameraTargetTexture.test.ts tests/RenderTextureFrame.test.ts tests/RenderBackend.test.ts tests/LODGroupTargetCamera.test.ts tests/ApplicationCaptureFrame.test.ts`

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 3: CHANGELOG, guide and full checks (integrator)
**Skills:** code-foundations:code-clarity-and-docs
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 2
**File scope:** WebEngineTS: CHANGELOG.md, .github/docs/Camera.md
**AC:** MS-3 (to be assigned): the release notes say which content draws differently.
**Risk:** normal

**Goal:** doc update — a consumer can tell whether its pixels or numbers move.

**Done when:**
- [ ] DW-3.1: `[Unreleased]` *Changed* bullet: the rule of D1; only content with a Depth / Nothing screen camera above the base draws and measures
  differently (draw calls and triangles then include the overlays); the fourth `renderScene` parameter; no post-processing on overlays. The C6
  bullet's "Not in this release" list no longer names multi-camera screen stacking.
- [ ] DW-3.2: `.github/docs/Camera.md` example 5 gets two sentences in Ukrainian: opaque second cameras are not drawn; overlays are not post-processed.
- [ ] DW-3.3: typecheck, the full test run and the build are green.
**Done when (command):** `npm run typecheck && npx vitest run && npm run build`

---
## Test Coverage
**Level:** 100% of the new and changed routines.
## Test Plan
- [ ] `tests/WebGLOverlayCamera.test.ts`: DW-1.1–1.8; `tests/ScreenCameraStacking.test.ts`: DW-2.1–2.7 (recording backend through
  `Application.backendFactory`, copied from `tests/CameraTargetTexture.test.ts`, with the fourth argument and `arguments.length` recorded).
- [ ] Must fail on the base (record "fails on base: yes" in the commit body): DW-1.1–1.5 (overlay half), DW-1.6, DW-2.1, DW-2.4.
- [ ] Must pass on the base too (regression): DW-1.8, DW-2.2, DW-2.5.
- [ ] Integration: DW-2.7. Manual (integrator, not a gate): `scripts/shoot.mjs` of a page with a main camera and a `Depth` overlay on a corner rect.
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| C6r3 landed `LODGroup._selectFor` / `_restoreSelection` with these names | high | 2 | use the landed names; same semantics |
| C6r2's wrap in `renderScene` covers every branch | high | 1 | put the new branch inside the wrap |
## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Opt in by `clearFlags` and a greater depth (D1) | Unity order for all; a switch | old pixels stay, the guide's example works | 2 |
| Fourth argument of `renderScene` (D5) | a new optional method | every recording backend sees the stack | 1 |
| Reuse shadow maps per mask (D7) | always redraw; never redraw | one pass in the common case, right casters in the other | 1 |
---
## Notes
- Serial files: `WebGLRenderBackend.ts` C6r2 → **C6r1** → C6r4; `RenderBackend.ts` **C6r1** → C6r4; `Application.ts` C6r3 → **C6r1**;
  `Camera.ts` C6r2 (JSDoc) → **C6r1** → C6r4; `CHANGELOG.md` with every engine row (keep both bullets).
- The editor needs nothing: its Scene view has its own renderer and `scene.background` is restored (research fact 7).
- Both code phases land in one merge: after Phase 1 alone nothing calls the new branch.
