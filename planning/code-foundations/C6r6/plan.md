# Plan: C6r6 — RawImage: a live render target in the Canvas UI

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 2: the loop updates only `ScriptableBehaviour`, and `UIBehaviour` is not one, so an `update()` on RawImage is never called (the DWs that call it by hand would pass on a dead feature). Follow ScrollRect: a static `_instances` (added in `onEnable`, removed in `onDisable` and `onDestroy`, all calling `super`), a static `_updateAll()` calling a private `_tick()`, called in `Application._loop` right after `ScrollRect._updateAll()`. File scope also has `src/engine/core/Application.ts` (after C6r3, INP1, ED1, C6r7). DW-2.1 and DW-2.2 drive `RawImage._updateAll()`; one more DW goes through a real Application frame.
> 2. Test stubs: the canvas stub's `getImageData` returns what `putImageData` stored.
> 3. Phase 1: on a resize call `_internalThreeTexture.dispose()` before `needsUpdate`.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (about 240 non-test lines in 3 phases). **Base:** `origin/ms/2` `db8aa0f` **plus C6r7 landed** (hard predecessor).

## Context
**Problem:** a camera's target cannot be shown in the Canvas UI except by a manual synchronous `readPixels`. **Success:** a script sets `rawImage.source = rt` and the UI shows the target, refreshed every few frames without stalling. Facts and decisions D1-D6: `code-foundations/C6r6/research.md`. Read it first.

## Constraints
- Test guard: no existing test is edited; new files only.
- Predecessor: C6r7 (`AsyncGPUReadback`) must be on `ms/2` before Phase 2 starts.
- No `release:local`; no consumer change. Frames of scenes without a `RawImage` stay byte-identical.

## Chosen Approach
Subclass `UIImage` (all drawing and repaint hashing reused), feed a private `Texture2D` from async readback.

## Rejected Approaches
WebGL-drawn UI, OffscreenCanvas transfer, sync readback per refresh, `Color[]` uploads, waiting for C6r5 (research D1, D2, D4).

## Implementation Phases

### Phase 1: Write raw bytes into a Texture2D
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/graphics/Texture2D.ts, tests/Texture2DSetRgbaBytes.test.ts
**AC:** MS-3 (to be assigned): raw RGBA bytes reach the texture's canvas in one write and bump its upload version.
**Risk:** normal

**Goal:** `@internal _setRgbaBytes(bytes: Uint8Array, width: number, height: number): boolean`.

**Scope:**
- IN: returns false (no change) when `bytes.length !== width * height * 4`, size < 1, or the texture is not readable; when the size differs from the texture's, resizes the backing canvas and `_width`/`_height`; `putImageData` once; `_pixels = null`; `_internalThreeTexture.needsUpdate = true`. Stub canvas as in `tests/RenderTextureReadback.test.ts` (new file, own stub).
- OUT: `apply`, `readPixels`, `setPixels`.

**Edge cases:** length mismatch; zero size; non-readable texture; same size twice (version bumps twice); a later `getPixel` sees the new bytes.

**Produces:** `Texture2D._setRgbaBytes` as above.

**Done when:**
- [ ] DW-1.1: 2x2 bytes `[1..16]` reach `putImageData` unchanged and `_internalThreeTexture.version` increases by 1.
- [ ] DW-1.2: a 4x4 write into a 2x2 texture makes `width`/`height` 4 and the canvas 4x4.
- [ ] DW-1.3 (dirty): wrong length, zero width and a non-readable texture each return false and leave version and size unchanged.
**Done when (command):** `npx vitest run tests/Texture2DSetRgbaBytes.test.ts tests/RenderTextureReadback.test.ts && npx tsc --noEmit`

### Phase 2: The RawImage component
**Skills:** code-foundations:aposd-designing-deep-modules, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1, C6r7
**File scope:** WebEngineTS: src/engine/core/ui/RawImage.ts, src/engine/index.ts, tests/RawImage.test.ts
**AC:** MS-3 (to be assigned): a `RawImage` with a source target shows the target's pixels and refreshes at its interval.
**Risk:** normal

**Goal:** decisions D1, D3, D5.

**Scope:**
- IN: `@Serializable({ typeName: "RawImage", category: "UI" }) export class RawImage extends UIImage`. Public: `source: RenderTexture | null` (plain accessor, not serialised), `refreshInterval` (`@SerializedField`, integer clamped to 1..600, default 6). Override `update()`: if `source` is null, not created, destroyed, or its format is `ARGBHalf` (one `console.warn` per source, then stop), do nothing; count frames; when the counter reaches the interval and no request is pending, call `AsyncGPUReadback.request(source)`; on `!hasError`, call `_setRgbaBytes` on the private texture (create `new Texture2D(w, h)` on first use) and set `this.sprite` to it once; on `hasError` keep the last image. Drop a result that arrives after `onDisable`/`onDestroy`/a source change; destroy the private texture in `onDestroy`. Export from `index.ts` in both lists, next to `UIImage`.
- OUT: `UIImage.ts`, `Canvas.ts`, serialising `source`.

**Edge cases:** source swapped while a request is pending (result dropped); target resized (texture resized by `_setRgbaBytes`); interval 0 or 1.5 (clamped to 1 / floored); two RawImages on one target each read independently; component disabled in the middle.

**Done when:**
- [ ] DW-2.1: with a stub `RenderTexture._readAsyncHook` returning known bytes, after `interval` calls to `update()` and `await` of the request, `rawImage.sprite.texture.getPixel(0, 0)` equals the first bytes / 255 and `getInstanceID()` is stable across two refreshes.
- [ ] DW-2.2: only one request is issued while one is pending (hook call count 1 after 20 `update()` calls with interval 1).
- [ ] DW-2.3 (dirty): `ARGBHalf` source gives one warning and zero hook calls; `source = null` gives zero calls; a result after `onDestroy` does not throw and leaves no texture; hook error keeps the previous image.
- [ ] DW-2.4: `_visualHash()` differs before and after a refresh (so OnDemand canvases repaint).
**Done when (command):** `npx vitest run tests/RawImage.test.ts tests/AsyncReadbackRequest.test.ts && npx tsc --noEmit`

### Phase 3: Docs and changelog (integrator)
**Skills:** none -- text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 2
**File scope:** WebEngineTS: CHANGELOG.md, src/engine/core/graphics/RenderTexture.ts
**AC:** MS-3 (to be assigned): the manual `readPixels` route in the docs points to `RawImage`.
**Risk:** normal

**Goal:** one *Added* bullet under `[Unreleased]` (RawImage, refresh interval, ARGB32 only, one frame late); the `RenderTexture.active` JSDoc (`RenderTexture.ts:112-125`) gets one sentence naming `RawImage` and `AsyncGPUReadback` as the non-blocking routes.
**Scope:** IN: those two texts. OUT: behaviour.
**Edge cases:** none.
**Done when:**
- [ ] DW-3.1: bullet present; `npx tsc --noEmit` passes.
**Done when (command):** `npx tsc --noEmit`

## Test Coverage
100% of `RawImage.ts` and of `_setRgbaBytes`. All new tests fail on the base (no component, no method).

## Test Plan
Stub hook plus stub canvas; no GPU. The real-browser timing check is open (research).

## Notes
Serial-file conflicts: none with in-flight rows (`UIImage.ts` untouched); `index.ts` and `CHANGELOG.md` shared with C6r5, C6r7 (keep both). Hard order: C6r7 then C6r6. The editor inspector and the `source` serialisation (after C6r5 and the release) are later rows.
