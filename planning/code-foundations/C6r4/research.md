# Research: C6r4 — post-processing for a camera that renders into a target

**One line:** a camera with `renderPostProcessing = true` runs the enabled effects on its target, with its own buffers that are not rebuilt per frame.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (owner delegated; decisions below).
**Base read:** WebEngineTS `ms/2` `db8aa0f`, three `0.182.0`; plans C6r2, C6r3, E-V4a, C6r1 (they land first).
**Still open:** nothing blocking.

## Facts
1. `PostProcessing` (`PostProcessing.ts:26-181`) is static: one effect list, one `EffectComposer`, one pass per effect (`_passes`), rebuilt
   when the renderer, scene or camera changes. `tests/PostProcessingClear.test.ts` reads the private `_passes`. `_renderToTarget`
   (`WebGLRenderBackend.ts:277-320`) never post-processes. The row is still true.
2. `PostEffect._createPass(w, h)` returns a new pass on every call for both shipped effects; `_updatePass`, `_resize`, `_dispose` take
   the pass as an argument, so one effect can own several passes.
3. `new EffectComposer(renderer, rt)` takes the size from `rt` but the pixel ratio from the renderer, and `addPass`/`setSize` multiply by it:
   for a target `setPixelRatio(1)` must come before the first `addPass`. `renderTarget2` is a clone of `rt`. With `renderToScreen = false` the
   result is in `composer.readBuffer`. `composer.render()` ends with `setRenderTarget(<the one bound before>)`. `dispose()` frees the two
   buffers and its copy pass, not the passes.
4. `RenderPass.scene` and `.camera` are plain fields read per render: changing the camera needs no rebuild. It clears with the renderer's
   current clear colour and draws with `autoClear = false`. `UnrealBloomPass` saves and restores the clear colour and `autoClear`.
5. Rendering into a target: no tone mapping, linear output; an `SRGBColorSpace` byte target encodes in hardware. `OutputPass` tone-maps and
   encodes in its own shader, **also** into a target, so it would encode twice.
6. `ShaderPass` / `ShaderMaterial` default to depth test and write on.
7. **Defect in C6.** `_renderToTarget` sets the viewport with `renderer.setViewport/setScissor` while the target is bound. three multiplies
   those by the pixel ratio (`WebGLRenderer.js:801, 838`), so at `devicePixelRatio = 2` a target image is drawn twice too large (only its
   lower left quarter is seen). And when the scene has a shadow-casting light or a transmissive material, three calls
   `setRenderTarget(target)` inside `render()`, which loads `target.viewport/scissor` (the whole image, scissor off): then the size is right
   at any ratio but a **sub-rect is ignored**. three's place for both is `renderTarget.viewport`, `.scissor`, `.scissorTest`, loaded by
   `setRenderTarget` (`:2903-2905, 2931-2933`). Unit tests use no GL, so nothing saw it. (Found by reading; not observed on a device.)
8. `PostProcessing._reset()` has no caller; `WebGLRenderBackend.dispose()` only disposes the renderer.
9. `MemoryProfiler._estimateRenderTargetVram` (`MemoryProfiler.ts:697-731`) counts the screen composer's two buffers; `profilerHooks`
   (`ProfilerHooks.ts`) is the no-import way for a subsystem to report bytes. E-V4a edits the same routine.
10. three `info.autoReset`: after a target render `stats` describe the last `render()`; the screen camera of the same frame resets them.
11. `RenderTexture.width/height/depth/antiAliasing` are the descriptor; `release()` frees the image and replaces the three target; a render
    re-creates it.
12. `Camera.targetTexture` is not serialized (C6 D11).

## Decisions
- **D1 — API: `Camera.renderPostProcessing: boolean`, default `false`, not serialized.** URP's name and default. True means: when this camera
  renders into a target, the enabled effects of the global `PostProcessing` (and so of every `PostProcessVolume`) run on it. No effect on
  the screen camera. The row needs an opt-in, so a public property is unavoidable. *Rejected:* always on when `PostProcessing` is
  enabled (changes existing target pixels); an effect list per camera (no Unity counterpart; volumes by layer would be the Unity way,
  later); serializing it (meaningless while the target is not serialized; C6r5 decides both together).
- **D2 — when it runs:** `renderPostProcessing && PostProcessing.enabled &&` at least one enabled effect `&& clearFlags` is `SolidColor` or
  `Skybox`. With `Depth` / `Nothing` the camera layers on an image the effects do not see, so it draws directly, as today (documented).
- **D3 — one pipeline per camera**, in a new internal class `TargetPostProcessing` owned by the backend instance: `Map<Camera, entry>`, the entry
  holding its composer, its **own** passes and the list of effects they were made from. `PostProcessing.ts` is not changed (fact 1).
  *Rejected:* one shared pipeline with the camera swapped in: cameras of different target sizes would reallocate every frame.
- **D4 — rebuild only when** the ordered list of enabled effects, `depth > 0` or `samples` differs. A size change is `composer.setSize` plus
  `_resize` per effect. A new scene, three camera (perspective ↔ orthographic) or target object of the same shape costs nothing.
  `_updatePass` runs every render.
- **D5 — buffers:** two HalfFloat targets of the camera's rect in pixels (full rect: the target's size), pixel ratio 1,
  `samples = antiAliasing > 1 ? antiAliasing : 0`, a depth buffer only when `target.depth > 0`.
- **D6 — colour:** no `OutputPass`. The result is copied linearly (a `ShaderMaterial` on three's `CopyShader`, `depthTest`/`depthWrite` off,
  `NoBlending`, `toneMapped: false`) into the camera's rect of the target: stored as without effects, tone-mapped once by the screen pass
  that shows it (C6 D7).
- **D7 — clear and depth:** for both flags the clear colour is the camera's `backgroundColor`; the skybox is synced as today. The target's depth
  is cleared in the rect and not filled: a later camera layering on this target finds no depth. Documented.
- **D8 — lifetime:** `sweep()` at the start of every `renderScene` drops the entry of a camera that is destroyed, has the flag off or no target,
  whose target is destroyed or released, or when `PostProcessing` is disabled or has no enabled effect. No events, no cost without an
  entry. A **disabled** camera keeps its entry (the preview pattern). `WebGLRenderBackend.dispose()` drops all.
  `PostProcessing._reset` stays uncalled (fact 8, not this row).
- **D9 — memory report:** `estimateVramBytes()` = per entry `2·(w·h·8·(1 + s) + (depth > 0 ? w·h·4·max(1, s) : 0))`, `s = samples`, through a new
  `profilerHooks.targetPostBytes`, added in `_estimateRenderTargetVram`. Effects' own buffers (bloom mips) are not counted, as for the
  screen. It is 0 for all existing content.
- **D10 — stats, shadows, LOD, mask:** nothing new. The scene is drawn once per camera (one shadow pass, as today) inside C6r2's and C6r3's
  windows; `stats` right after an on-demand render show the last full-screen quad, as on the screen path (fact 10).
- **D11 — the defect of fact 7 is fixed first**, because the copy into the rect needs a right viewport: `_renderToTarget` writes
  `three.viewport`, `.scissor`, `.scissorTest`, calls `setRenderTarget(three)`, and puts the three values back to the whole target in `finally`.
  *Rejected:* dividing by the pixel ratio: it rounds, and the sub-rect is still lost inside `render()`.

## Found on the way (not in this row)
- Switching `PostEffect.enabled` after the screen pipeline was built does nothing until something else marks it dirty.
- `PostProcessing._setSize` passes CSS pixels to `effect._resize` after the composer sized the passes in device pixels.
