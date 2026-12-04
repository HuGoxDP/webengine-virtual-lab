# Plan: E-V4a — count the cube target of an equirectangular skybox (MS-2)
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** XS–S (≈ 30 non-test lines). **Base:** `origin/ms/2`.
---
## Context
**Problem:** for a skybox built with `Cubemap.fromEquirectangular` the report says 0 render-target bytes, while three holds six H×H RGBA8 faces with
mips (an 8192×4096 panorama: 537 MB).
**Success:** AC-7 (hidden), U-6. Facts 1–8 and decisions D1–D4: `code-foundations/E-V4a/research.md`. **Read it first.**

## Constraints
- **Test guard:** no existing test file is modified; new tests in the new file below.
- `Cubemap._estimateVramBytes`, `_surveyTextures` and `estimateThreeTextureVramBytes` do not change (the panorama stays counted once).
- No public API. `Application.ts`, `WebGLRenderBackend.ts`, `LODGroup.ts` are not touched: file-disjoint from C6r2 and C6r3 except
  `CHANGELOG.md` (keep both bullets on a conflict).

---
## Implementation Phases

### Phase 1: The estimate and its place in the report
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/graphics/Cubemap.ts, src/engine/core/graphics/_TextureMemory.ts, src/engine/core/diagnostics/MemoryProfiler.ts, tests/SkyboxCubeTargetEstimate.test.ts
**AC:** AC-7, U-6
**Risk:** normal

**Goal:** the report's render-target figure contains the live skybox's cube target exactly once.

**Scope:**
- IN: D1 in `Cubemap.ts`, D2 in `_TextureMemory.ts`, D3 and the JSDoc of D4 in `MemoryProfiler.ts`.
- OUT: PMREM targets, `environmentReflections`, three's private caches, the texture figure.

**Edge cases:** skybox `null`; a 6-face cubemap; a released source image (`image === null`); a KTX2 source (own mip chain, no
`generateMipmaps`); a half-float source; a streamed swap to another size; the same `Texture2D` in two cubemaps with only one set as
skybox; a destroyed or disposed cubemap still assigned; no renderer and no GL context.

**Produces:** `Cubemap._estimateCubeTargetVramBytes(): number` (`@internal`).

**Done when:**
- [ ] DW-1.1 (AC-7): URL source, and `Texture2D` source with `filterMode = Trilinear`, W×H with H = 4096: the report's `estimatedRenderTargetVramBytes` minus the value with
  `skybox = null` is `Math.round(6·H²·4·4/3)`; setting the same cubemap twice does not double it; `skybox = null` removes it.
- [ ] DW-1.2: `estimatedTextureVramBytes` is the same with and without the skybox assigned, and counts the panorama once, for both sources.
- [ ] DW-1.3: KTX2 panorama and a default (Bilinear) `Texture2D` → `6·H²·4` (no 4/3, research D1a); HalfFloat with mips → `6·H²·8·4/3`.
- [ ] DW-1.4: after `releaseSourceImage()` the number is unchanged; after `_onTextureSwapped` to height h it is `6·h²·…`; the URL path under a smaller `Texture2D.maxSize` uses the downscaled height.
- [ ] DW-1.5 (U-6): no skybox, a 6-face skybox, and an equirectangular cubemap that is **not** the skybox each add 0.
- [ ] DW-1.6 (dirty): a destroyed and a disposed cubemap still assigned as skybox add 0, `_estimateVramBytes` of a disposed one is 0 or as on the base, and does not throw; the report works with no GL context.
- [ ] DW-1.7: `npx vitest run tests/SkyboxCubeTargetEstimate.test.ts tests/CubemapFromTexture.test.ts tests/RenderTextureMemory.test.ts tests/BenchmarkExport.test.ts tests/PlayerRuntime.test.ts`; `npx tsc --noEmit`.

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: CHANGELOG and full checks (integrator)
**Skills:** none -- release-note text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** AC-7
**Risk:** normal

**Goal:** the benchmark suite can see that the number moved.

**Done when:**
- [ ] DW-2.1: `[Unreleased]` *Changed* bullet per D4.
- [ ] DW-2.2: typecheck, the full test run and the build are green.
**Done when (command):** `npm run typecheck && npx vitest run && npm run build`

---
## Test Coverage
**Level:** 100% of the new and changed routines.
## Test Plan
- [ ] DW-1.1–1.6 in `tests/SkyboxCubeTargetEstimate.test.ts`. Panorama and DOM stubs follow `tests/CubemapFromTexture.test.ts`, the renderer stub
  `tests/RenderTextureMemory.test.ts` (copied, not imported). `afterEach`: `RenderSettings._reset()`, globals restored.
- [ ] Must fail on the base (record "fails on base: yes" in the commit body): DW-1.1, DW-1.3, DW-1.4.
---
## Notes
- The live check on the V4 harness (estimate against the Windows GPU counter on two GPUs) is not part of this row: PMREM is out of the spec's formula, so the
  15% line of the ROADMAP text cannot hold. The row closes on AC-7.
