# BH1-E5b plan: render settings, post effect toggle, colour space

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal (rendered output changes). **Spec:** MS-3 AC-20, AC-21. **Research:** research.md.
Rule: existing tests are never modified; new test files only. No spec "Test edits" item applies.
**Parallelism:** phases 1, 2, 3 are independent (different files) and can run in parallel; phase 4 last. **Hub file:** `CHANGELOG.md` (phase 4 only; other engine rows also append).

## Phase 1 - skybox null and ambient colour (AC-20, bullets 1-2)
**File scope:** src/engine/core/RenderSettings.ts; tests/RenderSettingsSync.test.ts (new)
**AC:** AC-20
**Risk:** normal
Steps:
- Add `private static _appliedSky: THREE.Texture | null = null;`. Wherever `_syncToThree` assigns the skybox texture to `background` or `environment`, also set `_appliedSky` to it.
- In the `_skyboxDirty` block, when `_skybox === null && _appliedSky !== null`: `if (threeScene.background === _appliedSky) threeScene.background = null; if (threeScene.environment === _appliedSky && !_environmentReflections) threeScene.environment = null; _appliedSky = null;`.
- Add `private static _syncAmbient(threeScene)`: find `threeScene.children.find(c => c.userData.renderSettingsAmbient === true)` (cast to `THREE.AmbientLight`); if missing create `new THREE.AmbientLight(0xffffff, 1)`, set `userData.renderSettingsAmbient = true`, `name = "RenderSettings.ambient"`, `add` it, and treat as dirty. When dirty (or `_ambientDirty`): `light.color.setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace)`. Call it at the end of `_syncToThree`; clear `_ambientDirty` there.
- `_reset()` needs no change (it sets skybox null and dirty flags, which now clears).
New test cases: set skybox via the repro's stub (`{ _internalThreeTexture: tex }`), sync with `useSkybox true`, then `skybox = null` and sync: `background` and `environment` are null; a host-set `scene.background` colour (not the skybox texture) survives a null skybox; `environmentReflections` set keeps `environment` when the skybox is nulled; `_reset()` then sync clears an applied skybox; ambient: after sync the scene has exactly one ambient light with the colour set (white -> 1,1,1), changing `ambientColor` and syncing updates the same light (still one), two consecutive syncs add no second light, and a second scene gets its own light. Restore `RenderSettings._reset()` in `afterEach`.
**Done when:** `npx vitest run tests/RenderSettingsSync.test.ts tests/RenderSettingsSerialization.test.ts` passes; `npx tsc --noEmit -p tsconfig.build.json` clean.
- [ ] DW-1.1 null skybox clears background and environment it applied, nothing else
- [ ] DW-1.2 ambientColor reaches one scene ambient light and updates it
- [ ] DW-1.3 serialization test file untouched and green

## Phase 2 - PostEffect.enabled takes effect (AC-20, bullet 3)
**File scope:** src/engine/core/postprocessing/PostProcessing.ts; tests/PostEffectToggle.test.ts (new)
**AC:** AC-20
**Risk:** normal
Steps: add `private static _builtEnabled: boolean[] = [];`. In `_render`, extend `needsRebuild` with `|| PostProcessing._enabledChanged()`, where `_enabledChanged()` is true when `_builtEnabled.length !== _effects.length` or any `_effects[i].enabled !== _builtEnabled[i]` (no allocation). In `_buildPipeline`, after the loop set `_builtEnabled = _effects.map(e => e.enabled)`. `_reset()` clears it.
New test (mock the three composer modules exactly like the repro `E5-graphics-rendering-r1-6.test.ts`): build with one enabled effect (1 pass); disable and render again: a new composer without the pass; enable again: the pass is back; a toggle with no change does not build a second composer; with two effects toggling one leaves the other's pass; `_reset()` then adding an effect still builds. Call `PostProcessing._reset()` in `afterEach`.
**Done when:** `npx vitest run tests/PostEffectToggle.test.ts tests/PostProcessingClear.test.ts` passes; tsc clean.
- [ ] DW-2.1 disabling removes the pass, enabling adds it, at the next `_render`
- [ ] DW-2.2 no rebuild when nothing changed

## Phase 3 - sRGB camera background and cubemaps (AC-21, bullets 1-2)
**File scope:** src/engine/core/rendering/WebGLRenderBackend.ts, src/engine/core/graphics/Cubemap.ts; tests/ColorSpaceBackground.test.ts (new)
**AC:** AC-21
**Risk:** normal
Steps:
- WebGLRenderBackend.setClearColor: `_clearColor.setRGB(color.r, color.g, color.b, THREE.SRGBColorSpace);` (alpha unchanged).
- Cubemap: set `colorSpace = THREE.SRGBColorSpace` on the three texture in `fromImages` (before `needsUpdate`), `fromEquirectangular(url)` and `fromColor`. Leave the Texture2D-derived path.
New test cases: stub the backend as the repro does (`Object.create(WebGLRenderBackend.prototype)` with a fake `_renderer`); the stored clear colour equals `new THREE.Color().setRGB(.5,.5,.5, SRGBColorSpace)` in the working (linear) space, i.e. r about 0.214; the clear alpha passed through unchanged; black and white are unchanged. Cubemaps: `fromColor` gives `colorSpace === SRGBColorSpace` (stub `document.createElement` as the repro does); `fromImages` and `fromEquirectangular("url")` the same, with `Cubemap._loadImage` stubbed via `vi.spyOn(Cubemap as any, "_loadImage")` resolving a fake `{ width: 4, height: 2 }`.
**Done when:** `npx vitest run tests/ColorSpaceBackground.test.ts tests/CubemapFromTexture.test.ts` passes; tsc clean.
- [ ] DW-3.1 clear colour is Color read as sRGB
- [ ] DW-3.2 all three cubemap factories tag sRGB

## Phase 4 - Integrator: CHANGELOG and full gate
**File scope:** CHANGELOG.md
**AC:** AC-21
Append to the `### Changed` block of `[Unreleased]` one entry that names: the **camera background colour** now read as **sRGB** (converted to **linear** like a material colour), so a given colour renders darker than before (0.5 shows as 0.5, not 0.735); cubemaps from `fromColor`, `fromImages`, `fromEquirectangular(url)` tagged sRGB; `RenderSettings.ambientColor` is now applied (default grey 0.2 lights every scene); all of this changes **rendered output**, so the benchmark suite re-measures. Add to `### Fixed`: `RenderSettings.skybox = null` clears the skybox and its reflections; `PostEffect.enabled` takes effect after the first render.
**Done when:** `npx vitest run` and `npm run typecheck` pass.
- [ ] DW-4.1 newest section's Changed names camera background colour, sRGB, linear and rendered output
- [ ] DW-4.2 full suite and typecheck green
