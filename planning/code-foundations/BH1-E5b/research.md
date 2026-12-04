# BH1-E5b research: render settings, post effect toggle, colour space

Base: WebEngineTS 7227c05. Findings: BH1/findings.md E5-graphics-rendering-r1-3, r1-4, r1-5, r1-6, r1-7. Spec: AC-20, AC-21.

## Root causes
- r1-3: `RenderSettings._syncToThree` (RenderSettings.ts:~240-280) only writes `background`/`environment` when a skybox exists. With `skybox = null` the `_skyboxDirty` branch does nothing and the per-frame block leaves `background` alone (it only clears it for `!useSkybox`), so the old texture keeps drawing and lighting. `_reset()` has the same hole (sets null, dirty, nothing clears).
- r1-7: `ambientColor` (RenderSettings.ts:227) sets `_ambientDirty`, which nothing reads. Only the `AmbientLight` component (components/AmbientLight.ts:55, `THREE.AmbientLight(0xFFFFFF, 1)`) lights ambient.
- r1-6: `PostEffect.enabled` is a plain field (PostEffect.ts:21). `PostProcessing._render` (PostProcessing.ts:~96) rebuilds only on `_dirty` or a changed renderer/scene/camera, so a toggle after the first build neither adds nor removes the pass; `_buildPipeline` already skips disabled effects.
- r1-4: `WebGLRenderBackend.setClearColor` (WebGLRenderBackend.ts:210-213) uses `_clearColor.setRGB(r, g, b)`, which three reads as linear, then sRGB-encodes on output: 0.5 shows as 0.735. A material colour (`Color.getHex` -> `setHex`) is read as sRGB. Called at lines 267, 319 and Application.ts:1135 (no-camera colour).
- r1-5: `Cubemap.fromImages` (Cubemap.ts:160), `fromEquirectangular(url)` (219) and `fromColor` (330) build three textures with `NoColorSpace`; the Texture2D-derived path is tagged sRGB, so the same image looks different.

## Chosen fix
1. RenderSettings: remember the three texture it last applied (`_appliedSky`). On a dirty skybox with `_skybox === null`: set `background = null` only if it equals `_appliedSky`, `environment = null` only if it equals `_appliedSky` and no `environmentReflections` is set; then drop `_appliedSky`. Record `_appliedSky` where a skybox is applied.
2. Ambient: a private `_syncAmbient(threeScene)` finds (by `userData`) or creates one `THREE.AmbientLight(0xffffff, 1)` child of the scene, and sets its colour with `setRGB(r, g, b, SRGBColorSpace)` when `_ambientDirty` or when it was just created. Default `0.2` grey is applied, so every scene gains a faint ambient (CHANGELOG *Changed*).
3. PostProcessing keeps the enabled flags it built with (`_builtEnabled: boolean[]`) and `_render` rebuilds when any effect differs. No change to the `PostEffect` API or imports (no cycle).
4. `setClearColor`: `_clearColor.setRGB(r, g, b, THREE.SRGBColorSpace)`.
5. Cubemap: `texture.colorSpace = THREE.SRGBColorSpace` in the three factories.

## Rejected
- `PostEffect.enabled` accessor calling `PostProcessing._markDirty()`: PostProcessing already imports PostEffect, so a back-import is a cycle; a flag snapshot needs none.
- Clearing `background` whenever the skybox is null: would wipe a host's own `scene.background`.
- Ambient as an environment colour: it would not light non-PBR materials.

## Unity reference
`RenderSettings.skybox = null` shows the camera colour and drops reflections from it; `ambientLight` is a scene-wide flat colour; a camera `backgroundColor` and a material colour are both authored in gamma and treated alike.

## Risks to unchanged behaviour
- Rendered output changes for every scene: ambient light (default grey 0.2) and a lighter-to-darker camera background (0.5 renders at 0.5, not 0.735). A scenario that compensated by picking a darker colour now looks darker. The CHANGELOG *Changed* entry must name the camera background colour, sRGB/linear and rendered output (AC-21 reads it case-insensitively).
- Skybox set once and kept: nothing changes (tracked texture equals the applied one).
- Multiple cameras per frame call `_syncToThree` per camera: the ambient light is found by tag, never added twice.
- Hub file: `CHANGELOG.md` only (E5a, E7a also append *Changed*/*Fixed*). No shared source file with another MS-3 row.
