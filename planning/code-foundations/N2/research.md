# Research: N2 — meshopt and KTX2 inside glTF

**One line:** `ScenarioAssets` builds a bare `GLTFLoader`; a GLB using `EXT_meshopt_compression` or `KHR_texture_basisu` fails at load. The engine half is small; the content half must wait for the next release and for a `gltfpack` install.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed. **Still open:** owner decision D4.
**Base read:** WebEngineTS `db8aa0f`, ScenarioCreator `4eaaf2c`.

## Facts
1. `ScenarioAssets.ts:98` is `this._gltfLoader = new GLTFLoader(this._loadingManager);` and nothing else configures it; the only parse site is `_parseGLTF` (`:375-402`, `parseAsync(data, "")`). Confirmed: no `setMeshoptDecoder`, `setKTX2Loader` or `setDRACOLoader` anywhere in `src`.
2. Three 0.182.0 `GLTFLoader` supports `EXT_meshopt_compression` (needs `meshoptDecoder`, `GLTFLoader.js:135,364,473`) and `KHR_texture_basisu` (needs `ktx2Loader`). A missing decoder makes the parse throw.
3. The decoder is in three: `three/examples/jsm/libs/meshopt_decoder.module.js`, typed in `@types/three/examples/jsm/libs/meshopt_decoder.module.d.ts`. It embeds its wasm as base64 and uses `WebAssembly.instantiate`: no eval, no extra file to serve; under the player CSP it runs today (`'unsafe-eval'` covers wasm; `'wasm-unsafe-eval'` would after N1).
4. The KTX2 loader already exists: `Texture2D._ensureKTX2Loader()` (`Texture2D.ts:189`, `private static`) is a lazy singleton using `ktx2TranscoderPath`; it calls `detectSupport` with the renderer if present, otherwise warns and still caches the loader (`:200-210`). `tests/MaxSizeScope.test.ts:82,97` sets `Texture2D._ktx2Loader` directly (must keep working).
5. The player sets `ktx2TranscoderPath` from the host (`PlayerRuntime.ts:197`), so glTF-embedded KTX2 reaches the same transcoder as loose `.ktx2`.
6. The engine's own models go through `ScenarioAssets` for both ZIP and manifest sources (decoder registered at `ScenarioAssets.ts:343`).
7. Content side: `ScenarioCreator/CLAUDE.md:68-75` (rule 5) forbids Draco, meshopt and KTX2-in-GLB until the engine wires them. `gltfpack`, `toktx`, `basisu` are not installed here; Benchscene2's `compress_model.sh` exists (`TestScenarios/Benchscene2_complexmodel/`).
8. `meshoptimizer` 0.22.0 sits in `node_modules` (a dependency of three, lock line 1121-1886), so a test can compress a tiny buffer itself with `MeshoptEncoder`; no binary fixture needed.
9. N2 needs N1 only for the CSP stance, not for function (fact 3, and the transcoder works today in the player). The row's "after N1" is a soft dependency.

## Decisions
- **D1** Meshopt: `this._gltfLoader.setMeshoptDecoder(MeshoptDecoder)` in the `ScenarioAssets` constructor (static import from `three/addons/libs/meshopt_decoder.module.js`, same style as line 5). Rejected: lazy import (no gain, the module is 30 KB).
- **D2** KTX2: attach only when needed. In `_parseGLTF`, if the GLB's JSON chunk contains the text `KHR_texture_basisu`, call `setKTX2Loader(Texture2D._ensureKTX2Loader())` (make it `@internal public static`). Rejected: always attaching (creates a loader and a renderer warning for every plain model).
- **D3** Draco stays out (npm package unreleased since 2024-01; no content need).
- **D4 (owner)** Content half = new row N2b, **after the release**: lift rule 5 for meshopt and KTX2-in-GLB, add a `gltfpack -cc -tc` step. Needs `gltfpack` and an encoder installed (downloads); owner OK needed. Not planned here.

## Still open
D4. Whether `KHR_texture_basisu` GLBs keep three's flip convention (G4 orientation) — `GLTFLoader` sets `flipY=false` and KTX2 is always false, so no mismatch inside a GLB.
