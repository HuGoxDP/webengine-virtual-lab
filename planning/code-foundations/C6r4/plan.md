# Plan: C6r4 — post-processing for a camera that renders into a target

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 1 can land alone and before C6r2. If it does, the same merge adds its CHANGELOG *Changed* bullet (integrator), and DW-4.1 then skips it.
> 2. Phase 2: dropping an entry deletes it from the map first; each `effect._dispose(pass)` runs in its own try/catch (`console.error`), then `composer.dispose()` always runs. Dirty DW: a throwing `_dispose` in `sweep` and in `dispose` does not propagate and the buffers are freed.
> 3. Fact 8 (`PostProcessing._reset` has no caller) ends when C5b Phase 3 lands; the order stays right: `_reset` first, then `backend.dispose`.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M–L (≈ 270 non-test lines). **Base:** `origin/ms/2` with C6r2, C6r3, E-V4a and C6r1 landed.
---
## Context
**Problem:** effects run on the screen only. And a target is drawn with a wrong viewport on a high-DPI display, and without its sub-rect when a
light casts shadows (research fact 7).
**Success:** a camera with `renderPostProcessing = true` and a target shows the enabled effects in it, with no reallocation per frame and no
buffer left after the camera is done; without the flag a target differs from before only by the viewport fix. Facts 1–12 and decisions
D1–D11: `code-foundations/C6r4/research.md`. **Read it first.**

## Constraints
- **Test guard:** no existing test file is modified, deleted or renamed; new tests in the new files below, no `skip`/`todo`. If a landed C6r2 / C6r1
  test asserts `setViewport` on a **target** render, stop and report (it would pin the defect).
- Public surface: `Camera.renderPostProcessing` only. Nothing new is exported from `index.ts`, nothing is serialized.
- `PostProcessing.ts`, `PostEffect.ts` and the effects are not edited; `_renderToSurface` and the overlay path are not edited.
- No `release:local`, no consumer change.

## Chosen Approach
**One pipeline per camera, owned by the backend and swept per render.** **Fallback:** if a custom effect shares one pass between pipelines,
document that `_createPass` must return a new pass.
## Rejected Approaches
- **One shared pipeline:** reallocates for every camera of another size, every frame.
- **`OutputPass` at the end:** tone-maps and sRGB-encodes twice.
- **Effects on every target once `PostProcessing` is enabled:** changes existing pixels.

---
## Implementation Phases

### Phase 1: The target's viewport in the target's own pixels
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/rendering/WebGLRenderBackend.ts, tests/RenderTargetViewport.test.ts
**AC:** MS-3 (to be assigned): at any `devicePixelRatio`, and with shadow-casting lights, a camera fills exactly its `viewport` rect of the target in the target's pixels.
**Risk:** normal

**Goal:** the rect is set where three reads it (D11).

**Scope:**
- IN: in `_renderToTarget`, before `setRenderTarget(three)`: `three.viewport.set(x, y, w, h)`, `three.scissor.set(x, y, w, h)`,
  `three.scissorTest = viewport.scissor`; remove the `setViewport` / `setScissor` / `setScissorTest` calls made while the target is bound; in
  `finally`, after `setRenderTarget(null)`, the three values back to `(0, 0, width, height)` and `false`. The restore of the canvas viewport
  stays. One comment line says why.
- OUT: `_targetViewport`, `_clearPlan`, `renderScene`, the surface paths, `readPixels`, `RenderTexture.ts`.

**Edge cases:** pixel ratio 2; a `setRenderTarget(three)` from inside `render` (shadows, transmission); two cameras with different rects into one
target; `render` throws; `render` releases the target (`finally` uses the same local `three`).

**Test approach:** fake renderer modelled on three: `setViewport/setScissor` multiply by `pixelRatio` and write the current state; `setRenderTarget(t)`
loads `t.viewport`, `t.scissor`, `t.scissorTest`, or the canvas values for null; `render` optionally calls `setRenderTarget(current)` first (the
shadow pass), then records the current viewport, scissor and scissor test. Backend: `Object.create(WebGLRenderBackend.prototype)`.

**Done when:**
- [ ] DW-1.1: pixel ratio 2, 256×128 target, full rect: the recorded viewport is (0, 0, 256, 128), scissor off, at `clear` and at `render`.
- [ ] DW-1.2: rect (0.5, 0, 0.5, 1): viewport and scissor (128, 0, 128, 128), scissor on, at ratio 1 and 2, with and without the inner `setRenderTarget`.
- [ ] DW-1.3: afterwards the bound target is null, the canvas viewport is the whole canvas at that ratio, `three.viewport` and `three.scissor` are the
  whole target, `three.scissorTest` is false.
- [ ] DW-1.4 (dirty): `render` throws → DW-1.3 holds and the error propagates; the second camera of two with different rects sees its own rect.
- [ ] DW-1.5: `npx tsc --noEmit` clean.
**Done when (command):** `npx vitest run tests/RenderTargetViewport.test.ts tests/RenderTargetBackend.test.ts tests/CameraCullingMask.test.ts tests/WebGLOverlayCamera.test.ts tests/RenderTextureFrame.test.ts`

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: `TargetPostProcessing`
**Skills:** code-foundations:aposd-designing-deep-modules, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/components/Camera.ts, src/engine/core/postprocessing/TargetPostProcessing.ts, src/engine/core/diagnostics/ProfilerHooks.ts, tests/TargetPostProcessing.test.ts
**AC:** MS-3 (to be assigned): two cameras with different target sizes rendered alternately for ten frames create each effect's pass exactly once per camera.
**Risk:** risk

**Goal:** the per-camera pipelines, their lifetime and their size, with no wiring yet.

**Scope:**
- IN: `Camera.renderPostProcessing` (plain public field, `false`, no decorator; JSDoc per D1, D2, D7); the module below (D3–D9);
  `targetPostBytes?: () => number` in `ProfilerHooks.ts`.
- OUT: `WebGLRenderBackend.ts`, `MemoryProfiler.ts`, `PostProcessing.ts`, `index.ts`.

**Produces:** (all `@internal`)
```ts
export class TargetPostProcessing {
    /** D2, without allocation. */
    static applies(camera: Camera): boolean;
    /** Scene → own buffers → effects → linear copy into the bound rect of `target`. The caller has set the clear colour,
     *  `autoClear = false` and the rect on the three target; after the call that target is bound. */
    render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, threeCamera: THREE.Camera,
           camera: Camera, target: RenderTexture, rect: { width: number; height: number }): void;
    sweep(): void;                // D8
    dispose(): void;              // every entry; safe to call twice
    estimateVramBytes(): number;  // D9
}
```
Module level: a `Set` of the instances that hold at least one entry, and `profilerHooks.targetPostBytes` summing over it. The sequence of
`render`: find or build the entry (D4; `setPixelRatio(1)` before the first `addPass`, fact 3); set `renderPass.scene/camera`; `_updatePass` of each
effect; `composer.render()`; `setRenderTarget(target._internalThreeRenderTarget)`; `clear(false, true, false)`; the copy quad
(`FullScreenQuad` of three's `Pass.js`) with `tDiffuse = composer.readBuffer.texture`. Disposing an entry calls `effect._dispose(pass)` with the entry's
pass, then `composer.dispose()`. The copy material and quad are created once per instance; `dispose()` disposes the material only
(`FullScreenQuad.dispose()` would free the geometry every pass shares).

**Edge cases:** an effect removed, added, reordered, or with `enabled` toggled between renders; `_createPass` or `_updatePass` throwing (no half entry
in the map, the error propagates); a target of another size, `antiAliasing` or `depth`; the same target object after `release()` and a resize;
the camera destroyed; the flag off; `targetTexture = null`; `PostProcessing.enabled = false`; `PostProcessing.clear()`; a 1×1 target.

**Done when:**
- [ ] DW-2.1: `applies` is true only for flag on, `PostProcessing.enabled`, at least one enabled effect, and SolidColor or Skybox; false for the flag off,
  `enabled` off, no effect, only disabled effects, `Depth`, `Nothing`.
- [ ] DW-2.2: ten alternating renders of two cameras (64×32, 128×128): `_createPass` ran once per camera, with those sizes; `_updatePass` ten times per camera.
- [ ] DW-2.3: renderer pixel ratio 2: both composer buffers are 64×32, HalfFloat, `samples` 4 for `antiAliasing` 4 and 0 for 1, no depth buffer for `depth = 0`.
- [ ] DW-2.4: order of the recorded calls: scene render into a composer buffer, effect passes, bind the target, `clear(false, true, false)`, a quad whose
  material has `depthTest`, `depthWrite`, `toneMapped` false and samples the composer's read buffer. The scene is never rendered while `target` is bound.
- [ ] DW-2.5: a size change calls `_resize` and creates no pass; adding, removing, reordering an effect or toggling `enabled` disposes the old passes
  once each and builds new ones; perspective ↔ orthographic or another scene rebuilds nothing.
- [ ] DW-2.6: `sweep` drops the entry (buffers and passes disposed exactly once) for each of D8's reasons, and keeps it for a disabled camera.
- [ ] DW-2.7: `estimateVramBytes()` for 64×32, `depth = 24`: 49152; with `antiAliasing = 4`: 229376; 0 after `dispose()`; `profilerHooks.targetPostBytes!()`
  agrees and is 0 with no entries.
- [ ] DW-2.8 (dirty): the second effect's `_createPass` throws → the first pass and both buffers are disposed, `estimateVramBytes()` is 0, the error
  propagates, and the next render with a good list works; `dispose()` twice does not throw; `sweep` never disposes the screen's pass of the same effect.
- [ ] DW-2.9: a camera with the flag set serializes to the same JSON as one without; `npx tsc --noEmit` clean.
**Done when (command):** `npx vitest run tests/TargetPostProcessing.test.ts tests/PostProcessingClear.test.ts tests/CinemachinePostSerialization.test.ts tests/Serialization.test.ts`

**Difficulty:** HIGH · **Uncertainty:** medium.

### Phase 3: The backend and the memory report use it
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1, Phase 2
**File scope:** WebEngineTS: src/engine/core/rendering/WebGLRenderBackend.ts, src/engine/core/rendering/RenderBackend.ts, src/engine/core/diagnostics/MemoryProfiler.ts, tests/TargetPostProcessingBackend.test.ts
**AC:** MS-3 (to be assigned): a camera with a target and `renderPostProcessing` runs the enabled effects on that target; with the flag off the renderer receives the same calls as before.
**Risk:** risk

**Goal:** the target path takes the pipeline when D2 says so.

**Scope:**
- IN: `private _targetPost: TargetPostProcessing | null = null`; in `renderScene`, first statement: `this._targetPost?.sweep()` (tests build the backend
  with `Object.create`, so the field may be `undefined`; create it with `??=`). In `_renderToTarget`'s `try`, when `TargetPostProcessing.applies(camera)`:
  `RenderSettings._syncToThree(threeScene, plan.skybox)`, `this.setClearColor(camera.getBackgroundColor(_cameraBackground))`, then
  `_targetPost.render(this._renderer, threeScene, threeCamera, camera, target, viewport)`; else today's statements unchanged. `dispose()`:
  `this._targetPost?.dispose()` before the renderer's. The JSDoc of `_renderToTarget` and the "no post-processing" sentence of
  `RenderBackend.renderScene`. In `_estimateRenderTargetVram`: `total += profilerHooks.targetPostBytes?.() ?? 0` with a comment.
- OUT: both surface paths, `warmup`, `readPixels`, `Application.ts`, E-V4a's lines.

**Edge cases:** an effect throwing inside the target render; a target released inside the frame; the on-demand `Camera.render()`; a post camera and a
plain camera sharing one target; a zero-area rect (returns before anything, no entry); the screen pipeline running in the same frame with
the same effects.

**Done when:**
- [ ] DW-3.1: flag on, one recording effect, fake renderer of Phase 1: the effect's pass ran, the last draw into the target is the copy quad, and at
  that draw the viewport is the camera's rect (full and sub-rect, pixel ratio 2).
- [ ] DW-3.2: flag off, or no effects, or `Depth` / `Nothing`: the recorded call list equals the literal list of Phase 1's plain render.
- [ ] DW-3.3: a screen render after a post target render in the same frame, three frames: `PostProcessing`'s `_composer` is the same object in all three,
  and the effect's pass on the screen is not its pass on the target.
- [ ] DW-3.4: an object outside the camera's `cullingMask` is invisible at the scene render inside the pipeline and visible afterwards.
- [ ] DW-3.5: flag off → at the next `renderScene` of **any** camera the buffers are disposed; `backend.dispose()` disposes the rest, then the renderer.
- [ ] DW-3.6: `snapshot().renderer.estimatedRenderTargetVramBytes` grows by exactly `estimateVramBytes()` and returns to the previous value after the
  flag is off (renderer stub as in `tests/RenderTextureMemory.test.ts`); without an entry it is unchanged.
- [ ] DW-3.7 (dirty): a pass whose `render` throws → bound target null, `autoClear` and viewports restored, the error propagates, the next frame draws.
- [ ] DW-3.8: `npx tsc --noEmit` clean.
**Done when (command):** `npx vitest run tests/TargetPostProcessingBackend.test.ts tests/TargetPostProcessing.test.ts tests/RenderTargetViewport.test.ts tests/CameraCullingMask.test.ts tests/WebGLOverlayCamera.test.ts tests/RenderTextureMemory.test.ts tests/SkyboxCubeTargetEstimate.test.ts`

**Difficulty:** MEDIUM · **Uncertainty:** low.

### Phase 4: CHANGELOG and full checks (integrator)
**Skills:** none -- release-note text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 3
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** MS-3 (to be assigned): the release notes name the new property and the two target fixes.
**Risk:** normal

**Goal:** doc update — a consumer knows what it can do and which pixels moved.

**Done when:**
- [ ] DW-4.1: `[Unreleased]`: *Added* (`Camera.renderPostProcessing`: what runs, linear result, no depth left, not serialized); *Changed* (target images at
  `devicePixelRatio ≠ 1`, and sub-rect targets with shadow-casting lights, draw differently: they were wrong; the report's render-target bytes
  include the pipelines). The C6 bullet's "Not in this release" list no longer names per-camera post-processing.
- [ ] DW-4.2: typecheck, the full test run and the build are green.
**Done when (command):** `npm run typecheck && npx vitest run && npm run build`

---
## Test Coverage
**Level:** 100% of the new and changed routines.
## Test Plan
- [ ] `tests/RenderTargetViewport.test.ts` (DW-1.1–1.4), `tests/TargetPostProcessing.test.ts` (DW-2.1–2.9), `tests/TargetPostProcessingBackend.test.ts` (DW-3.1–3.7).
- [ ] The fake renderer for the composer needs: `getPixelRatio`, `getSize`, `getRenderTarget`, `setRenderTarget`, `clear`, `render`, `getClearColor`,
  `getClearAlpha`, `setClearColor`, `setClearAlpha`, `autoClear`, `autoClearColor/Depth/Stencil`. Effects are test subclasses of `PostEffect` whose
  pass extends three's `Pass`.
- [ ] Each file's `afterEach`: `PostProcessing._reset()`, the instance's `dispose()`, globals restored, cameras and targets destroyed.
- [ ] Must fail on the base (record "fails on base: yes" in the commit body): DW-1.1, DW-1.2 (ratio 2; ratio 1 with the inner `setRenderTarget`),
  DW-2.1–2.8, DW-3.1, DW-3.5, DW-3.6.
- [ ] Must pass before and after Phase 3: DW-3.2.
- [ ] Manual (integrator, not a gate): `scripts/shoot.mjs` of a monitor with a vignette; a page at `devicePixelRatio = 2`.
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `EffectComposer` works against the fake renderer listed above | high | 2 | add the missing method to the fake, not to the product code |
| E-V4a left `_estimateRenderTargetVram` as one summing routine | high | 3 | add the line next to the RenderTexture survey |
## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| `renderPostProcessing` flag, global effects (D1) | effect list per camera; always on | URP's shape, no pixel change by default | 2 |
| Pull-based sweep (D8) | events from Camera and RenderTexture | no coupling, no missed path | 2 |
| Linear copy instead of `OutputPass` (D6) | `OutputPass` | one tone mapping, one encoding | 2 |
| Viewport fix inside this row (D11) | a row of its own | the copy needs it, same routine | 1 |
---
## Notes
- Serial files: `WebGLRenderBackend.ts` C6r2 → C6r1 → **C6r4**; `Camera.ts` C6r2 (JSDoc) → C6r1 → **C6r4**; `RenderBackend.ts` C6r1 → **C6r4**;
  `MemoryProfiler.ts` E-V4a → **C6r4**; `CHANGELOG.md` with every engine row (keep both bullets). Phases 1 and 2 are file-disjoint.
- C6r1's DW-1.8 pins the **target** call list of its own base; Phase 1 here changes that list. C6r1's test must therefore record for the target
  only `clear`, `setRenderTarget`, `render` and the settings (no `setViewport`/`setScissor`); this is stated in C6r1's plan.
- Phase 1 alone may land earlier if the milestone needs the high-DPI fix.
- C6r5 (serialized target) decides on serializing `renderPostProcessing` together with `targetTexture`.
