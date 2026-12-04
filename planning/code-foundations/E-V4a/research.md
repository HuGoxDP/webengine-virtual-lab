# Research: E-V4a — the profiler counts the equirectangular skybox's cube target (MS-2)

**One line:** `estimatedRenderTargetVramBytes` includes the cube render target three.js builds for an equirectangular skybox.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed — requirements fixed by the MS-2 spec (AC-7, U-6, shared decision
"E-V4a"). **Still open:** nothing. **Base read:** WebEngineTS `ms/2` `db8aa0f`, three 0.182.

## Facts
1. `MemoryProfiler._estimateRenderTargetVram()` (`MemoryProfiler.ts:697-729`) sums shadow maps, the post-processing buffers
   and `_surveyRenderTextures().bytes`. The last term is pure arithmetic, added even without a GL context; the new term
   goes beside it. Callers: the report (682) and the text dump (998).
2. `_surveyTextures` (778-806) already counts the panorama once: a borrowed cubemap estimates 0 (its `Texture2D` reports),
   an owned (URL) one estimates itself. Nothing there changes.
3. `Cubemap`: `_isEquirectangular`; `_srcWidth/_srcHeight` survive `releaseSourceImage` and follow a streamed swap
   (`_onTextureSwapped`); the URL path caches the size **after** the `Texture2D.maxSize` downscale. `image` may be null, so
   H is `_srcHeight`.
4. three: `WebGLCubeMaps.get` builds `new WebGLCubeRenderTarget(image.height)` per source texture;
   `fromEquirectangularTexture` copies `type`, `generateMipmaps`, `minFilter`, `magFilter`. The format stays RGBA. Compressed
   (KTX2) sources have `generateMipmaps === false`, whatever their own mip chain, so the target has no mips.
   `estimateThreeTextureVramBytes` is therefore the wrong helper: it also looks at `mipmaps.length` and the compressed format.
5. `generateMipmaps`: a URL `THREE.Texture` defaults to true; a `Texture2D` never does: every
   handle goes through `_syncFilterMode` (`Texture.ts:503-507`), which sets it true only for Trilinear, and the default filter is Bilinear. The clone
   copies it, so read it from the handle. So a default `Texture2D` panorama really gets a cube target **without** mips.
6. `RenderSettings.skybox = null` leaves the cubemap alive in the registry (only `_reset` disposes it), so the term is tied
   to `RenderSettings.skybox`, not to live `Cubemap` objects. A cubemap nobody sets as the skybox gets no cube target.
7. `RenderSettings` imports `Cubemap`/`Color`/three only, so `MemoryProfiler` may import it (it imports `Cubemap` already).
8. Out of the number, on purpose: the PMREM targets (`WebGLCubeUVMaps`, used by `StandardMaterial` environments and
   background blurriness) and `environmentReflections`.

## Decisions
- **D1** New `@internal` `Cubemap._estimateCubeTargetVramBytes(): number`: 0 for a 6-face cube, a height ≤ 0, or
  `!this.exists()`; `dispose()` sets `_srcWidth = _srcHeight = 0` at its start (three frees the target on the handle's dispose event), so a disposed
  cubemap still assigned counts 0; else `round(6 · H² · 4 · bytesPerChannel(handle.type) · (handle.generateMipmaps ? 4/3 : 1))`, H = `_srcHeight`. For RGBA8
  this is the spec's formula; a half-float panorama honestly counts 8 bytes per texel.
- **D1a** AC-7's text says ×4/3 for both sources, the shared decision says "× 4/3 when the source generates mipmaps". They differ for a Bilinear
  `Texture2D`. The shared decision is what three allocates, so it wins. If the acceptance run is red on exactly that case, it is a spec contradiction for the
  Claude pass (blocker), never a reason to add 4/3 that the GPU does not hold.
- **D2** `bytesPerChannel`: export the existing private `typeBytesPerChannel` from `_TextureMemory.ts` as `@internal`; no new table.
- **D3** `MemoryProfiler._estimateRenderTargetVram` adds `RenderSettings.skybox?._estimateCubeTargetVramBytes() ?? 0`, unconditionally of
  clear flags (three keeps the target cached between passes).
- **D4** `estimatedRenderTargetVramBytes` JSDoc says so. CHANGELOG *Changed*: "measured number moves for content with an
  equirectangular skybox; compare only within one build".
