# Plan: N2 — the glTF loader gets the meshopt decoder and the KTX2 loader

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. DW-1.1 (checked by running it): GLTFLoader reads the GLB chunk only for buffer 0. The fixture is `buffers[0]` = the compressed BIN, `buffers[1]` = the 36-byte fallback, `bufferViews[n].buffer: 1`, the extension's `buffer: 0`; `await MeshoptEncoder.ready` first.
> 2. Phase 1: importing the decoder instantiates wasm at module load, and the `/editor/` CSP allows no wasm, so every editor load would get an unhandled rejection. At module level of ScenarioAssets: `void MeshoptDecoder.ready?.catch(() => undefined);`, with a test that a rejecting decoder leaves no unhandled rejection. Meshopt in the editor needs a CSP row of its own (note it in the CHANGELOG bullet).

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (≈ 40 non-test lines). **Base:** `origin/ms/2` (`db8aa0f`).

## Context
**Problem:** a GLB compressed with `EXT_meshopt_compression` or carrying `KHR_texture_basisu` textures throws at load, so ScenarioCreator rule 5 bans both.
**Success:** both load. Facts and decisions D1-D4: `code-foundations/N2/research.md`. The content half (N2b) is after the release and is not in this plan.

## Constraints
- Test guard: no existing test edited; new tests in `tests/GltfCompressedExtensions.test.ts`. `tests/MaxSizeScope.test.ts` pokes `Texture2D._ktx2Loader`: keep that field name and type.
- No public API: `_ensureKTX2Loader` becomes `@internal`, nothing exported from `index.ts`.
- No `release:local`, no consumer change; ScenarioCreator is not touched.

## Implementation Phases

### Phase 1: meshopt decoder and lazy KTX2 loader on the glTF loader
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/scenario/ScenarioAssets.ts, src/engine/core/graphics/Texture2D.ts, tests/GltfCompressedExtensions.test.ts
**AC:** MS-3 (to be assigned): a GLB using `EXT_meshopt_compression` parses through `ScenarioAssets`, and a GLB listing `KHR_texture_basisu` gets the shared KTX2 loader.
**Risk:** risk

**Goal:** the two compressed-glTF extensions no longer throw.

**Scope:**
- IN: (1) `ScenarioAssets.ts` imports `MeshoptDecoder` from `"three/addons/libs/meshopt_decoder.module.js"` and calls `this._gltfLoader.setMeshoptDecoder(MeshoptDecoder)` right after line 98. (2) `Texture2D.ts:189`: change `private static _ensureKTX2Loader` to `public static _ensureKTX2Loader` with the doc tag `@internal`; body unchanged. (3) in `_parseGLTF` before `parseAsync`: a private static helper `ScenarioAssets._glbUsesBasisu(data: ArrayBuffer): boolean` that, for a buffer starting with magic `0x46546C67`, reads the JSON chunk length at byte 12 (uint32 LE, chunk data starts at byte 20), decodes that slice with `TextDecoder`, and returns `includes("KHR_texture_basisu")`; for any other buffer, decodes the first 1 MiB as text and does the same; never throws (wrap in try, return false). When true: `this._gltfLoader.setKTX2Loader(Texture2D._ensureKTX2Loader())`. Add one comment line saying why it is lazy.
- OUT: Draco; any content change; `Resources.ts`; the loose `.ktx2` path.

**Edge cases:** a plain `.gltf` JSON string passed as `data` (helper returns false, no throw); a truncated GLB shorter than 20 bytes (false); no renderer yet (the existing warning in `_ensureKTX2Loader` stays; no new throw).

**Done when:**
- [ ] DW-1.1: with `MeshoptEncoder` from `meshoptimizer` (dynamic import; test returns early if it fails) a 3-vertex float32 POSITION buffer is compressed with `encodeVertexBuffer(data, 3, 12)`, packed into a GLB with `bufferViews[0].extensions.EXT_meshopt_compression = {buffer:1, byteOffset:0, byteLength, byteStride:12, count:3, mode:"ATTRIBUTES"}`, `buffers[0] = {byteLength:36, extensions:{EXT_meshopt_compression:{fallback:true}}}`, `extensionsRequired/Used: ["EXT_meshopt_compression"]`; `ScenarioAssets._parseGLTF` returns a scene whose mesh position attribute holds the original 9 floats. Fails on base (throws "setMeshoptDecoder must be called").
- [ ] DW-1.2: `_glbUsesBasisu` is true for a GLB whose JSON mentions `KHR_texture_basisu` and false for a plain GLB, for a JSON string, and for a 10-byte buffer (dirty).
- [ ] DW-1.3: with `Texture2D._ktx2Loader` replaced by a stub object (same pattern as `tests/MaxSizeScope.test.ts:82`), parsing a GLB that lists `KHR_texture_basisu` leaves `gltfLoader.ktx2Loader` equal to the stub; a plain GLB leaves it `null`.
- [ ] DW-1.4: existing `tests/MaxSizeScope.test.ts tests/GltfAxisConversion.test.ts tests/ModelSubAssets.test.ts` still pass; `npx tsc --noEmit`.
**Done when (command):** `npx vitest run tests/GltfCompressedExtensions.test.ts tests/MaxSizeScope.test.ts tests/GltfAxisConversion.test.ts tests/ModelSubAssets.test.ts`

### Phase 2: Changelog (integrator)
**Skills:** none -- one doc line
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** MS-3 (to be assigned): the engine release notes say meshopt and KTX2-in-glTF now load.
**Risk:** normal

**Goal:** the release note.
**Scope:** IN: one bullet under `[Unreleased]` → *Added*: "Models compressed with EXT_meshopt_compression, or textured through KHR_texture_basisu, now load (meshopt decoder and KTX2 loader wired into the glTF loader)." OUT: *Changed* (no pixel or measured number moves for existing content).
**Edge cases:** other rows add bullets to the same section: keep both on conflict.
**Done when:**
- [ ] DW-2.1: the bullet exists once.
**Done when (command):** `grep -c "EXT_meshopt_compression" CHANGELOG.md`

## Test Coverage
DW-1.1 real decode, DW-1.2 detection helper (dirty cases), DW-1.3 wiring. KTX2 decode inside a GLB is proven only at wiring level: the transcode itself is proven by `player-smoke`.

## Test Plan
All of DW-1.1 to DW-1.3 fail on the base (no setter call, no helper).

## Notes
Serial files: `Texture2D.ts` (no in-flight row: E-V4a edits `Cubemap.ts`), `ScenarioAssets.ts` (none), `CHANGELOG.md` (C6r2, C6r3, E-V4a, N1 add bullets). N2b (ScenarioCreator rule 5 + gltfpack step) is a consumer row after the release and an owner decision on installing `gltfpack`. Row text wrong: "after N1" is not a technical dependency.
