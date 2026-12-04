# Research: C6r1 — screen cameras stacked by depth (Depth / Nothing clear to the surface)

**One line:** after the base screen camera, cameras with `clearFlags` Depth or Nothing and a greater `depth` are drawn over it.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (owner delegated; decisions below).
**Base read:** WebEngineTS `ms/2` `db8aa0f`, three `0.182.0`; plans C6r2 and C6r3 (both land first).
**Still open:** nothing blocking. Split screen with opaque cameras stays out (D2).

## Facts
1. `Application._render` (`Application.ts:1085-1120`): flush, target cameras in ascending `depth`, then **one** screen camera,
   `Camera._screenCamera()` (`Camera.ts:140-152`: first active untargeted camera tagged `MainCamera`, else the first active
   untargeted one). `Camera.depth` orders only the target pass. The row's claim is still true.
2. `WebGLRenderBackend._renderToSurface` (`:233-263`) always lets three auto-clear colour, depth and stencil, whatever the flags
   say: a single screen camera with Depth or Nothing gets a full clear to its `backgroundColor`.
3. In ScenarioCreator, the editor app and virtual-lab no code uses the Depth or Nothing flag (grep `CameraClearFlags`, `clearFlags`,
   2026-11-30); in the engine only `tests/Serialization.test.ts:685` saves the value. The engine's own guide promises the feature:
   `.github/docs/Camera.md`, examples 2 and 5 (`uiCam.depth = 1; uiCam.clearFlags = CameraClearFlags.Depth;` "the UI is rendered
   over the main scene"). The example has never worked.
4. `Camera.main` and every consumer of it (lines, LOD, world canvases, `warmupShaders`) do not depend on `depth`.
5. three `render()`: shadow maps first, then `if (info.autoReset) info.reset()`, then background, then the scene
   (`WebGLRenderer.js:1677-1735`). So `stats` describe the **last** `render()` call, and shadow draws are not in it.
   With `autoReset = false` the counters add up, shadow draws included.
6. `WebGLShadowMap.render` returns at once when `autoUpdate` and `needsUpdate` are both false; the maps of the previous `render()` stay
   in use. The maps do not depend on the view camera, except that a caster hidden by C6r2's culling mask is not drawn into them.
7. `scene.background === null` with `autoClear === false` clears nothing (`WebGLBackground.render`); a set background is drawn over
   the whole viewport. The editor's Scene view draws the same three scene with its own renderer (`scene-view-renderer.ts:196-214`),
   so a changed `background` must not outlive the overlay.
8. With post-processing the base frame ends in `OutputPass`, a full-screen triangle whose `RawShaderMaterial` keeps three's default
   depth test and write: the canvas depth buffer then holds the triangle, not the scene. An overlay that does not clear depth
   would be hidden behind it.
9. `renderer.setViewport/setScissor` on the canvas take CSS pixels; `setRenderTarget(null)` restores the canvas values, so a
   shadow or transmission pass inside `render()` does not lose a surface sub-rect.
10. The canvas UI is separate 2D canvases above the WebGL canvas (`Canvas._renderAll` after `_render`); `captureFrame` calls
    `_render()` and then composes them. Both get the stack with no change.
11. `Camera.render()` without a target goes through `_renderOne` → `renderScene(scene, camera, null)`: the full base draw.
12. C6r2 wraps `WebGLRenderBackend.renderScene` in `LayerCulling._hideOutside/_restore`; C6r3 adds `LODGroup._selectFor(camera)` and
    `_restoreSelection(token)` (`@internal`).

## Decisions
- **D1 — compatibility rule: the flag is the opt-in.** A camera is an *overlay* of the frame when it is active and enabled, has no
  `targetTexture` (raw field, the test `_screenCamera` uses), is not the base, its `clearFlags` is `Depth` or `Nothing`, and
  `depth > base.depth` (strictly). Everything else draws exactly as today. Old content with a second SolidColor or Skybox camera
  keeps its pixels; content with a second Depth / Nothing camera above the base asked for the stack and now gets it (fact 3: none
  known). *Rejected:* full Unity semantics (every camera in depth order): a second default camera would cover the main one in old
  content; a static or serialized switch: new public API, and the guide's example would still not work; `>=`: Unity leaves
  equal depths undefined, and the default depth of every camera is 0.
- **D2 — split screen is out.** Two opaque cameras with sub-rects cannot join without changing old pixels. A sub-rect overlay with
  Depth clear (picture in picture over the scene) works with its own viewport. Opaque split screen is a row of its own.
- **D3 — the base does not change.** Same choice, same call (`renderScene(scene, screenCamera)`, two arguments), full clear even when
  its own flag is Depth / Nothing. With no base there are no overlays (an untargeted camera would itself be the base).
- **D4 — order:** ascending `depth`, ties in creation order (stable sort). A `NaN` depth is not an overlay.
- **D5 — seam:** `RenderBackend.renderScene(scene, camera, target?, overlay?: boolean)`; overlays are called with
  `(scene, camera, null, true)`. A backend that cannot composite must draw nothing for `overlay === true`. *Rejected:* a new optional
  method (recording backends written against `renderScene` would not see the stack); the backend guessing from the flags (D3).
- **D6 — overlay state in the WebGL backend:** `autoClear = false`; `Depth` clears depth of the overlay's rect only; `Nothing` clears
  nothing; `scene.background = null` for the draw and put back; fog is the base's (scene-wide, already synced; `_syncToThree` is not
  called); no clear colour is set; the viewport rule is the base's; a rect with a zero or negative side draws nothing. `autoClear`,
  `background`, `info.autoReset`, `shadowMap.autoUpdate`, the full viewport and scissor off are restored in `finally`.
- **D7 — shadow maps once:** when the overlay's `cullingMask | 0` equals the mask the maps were last drawn with on the surface,
  `shadowMap.autoUpdate = false` for the draw. Otherwise three redraws them for this camera (its casters differ) and that mask is
  remembered. *Rejected:* never redrawing: an object only the overlay sees would cast no shadow.
- **D8 — post-processing:** overlays are drawn after the base's post-processing and are not processed (the renderer tone-maps them,
  like a frame without effects). After a post-processed base the first drawn overlay clears the whole canvas depth once (fact 8), so
  `Nothing` then means "on top of the image". *Rejected:* rendering the stack into the composer: a rebuild per camera and a change
  of the screen pipeline (Unity's built-in stack is per camera too).
- **D9 — stats:** `info.autoReset = false` during an overlay, so `stats` are the base plus its overlays (plus shadow draws only when D7
  redraws). Content without an overlay reads the same numbers as before.
- **D10 — LOD:** each overlay selects its own level with C6r3's `_selectFor` / `_restoreSelection`, as Unity does per camera.
- **D11 — not touched:** `Camera.main`, `Camera.render()` (fact 11), `warmupShaders`, the canvas UI, `LineRenderer` facing.
- **D12 — aspect:** an overlay keeps its own aspect (the `viewport` setter and a resize update it, as for every camera).

## Found on the way (not in this row)
- A camera created after the last window resize keeps the default 16:9 aspect until the next resize (`_resize` runs in the
  constructor, on `resize` and on a `pixelRatio` write only). Base and overlay behave alike.
- `stats` of a post-processed screen frame count the last full-screen pass only (fact 5).
- A camera with a sub-rect leaves the scissor on for `Application`'s "no camera" clear of the next frame.
