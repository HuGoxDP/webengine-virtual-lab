# Plan: C6r7 — AsyncGPUReadback (async and half-float readback)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 1: three leaves `PIXEL_PACK_BUFFER` bound while an async read is pending, so a synchronous `Texture2D.readPixels` in between fails silently with zeros; and a lost context never settles the promise. Code: `const gl = this._renderer.getContext?.(); if (gl?.isContextLost()) return null;` store the promise of `readRenderTargetPixelsAsync`, at once `gl?.bindBuffer(gl.PIXEL_PACK_BUFFER, null)`, then `await` it inside the try. New DW: the fake context records the null bind before the promise resolves; a lost context gives null and no read.
> 2. Phase 2 (D5): `hasError` also when `RenderTexture._readAsyncHook` is no longer the hook captured at request time (Application disposed meanwhile); add the case to DW-2.2.
> 3. Phase 2: floor the inputs; a non-finite input gives `hasError` (a fractional size makes the typed-array allocation throw).

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (about 280 non-test lines in 3 phases). **Base:** `origin/ms/2` `db8aa0f`.

## Context
**Problem:** `readPixels` is synchronous and ARGB32 only; a half-float target cannot be read at all.
**Success:** a script awaits `AsyncGPUReadback.request(rt)` and gets top-down bytes (ARGB32) or linear floats (ARGBHalf).
Facts and decisions D1-D8: `code-foundations/C6r7/research.md`. Read it first.

## Constraints
- Test guard: no existing test file is edited; new files only.
- No `release:local`. Serial files: `WebGLRenderBackend.ts` after C6r2; `Application.ts` after C6r3; `index.ts` and `CHANGELOG.md` shared (add lines, do not reorder).
- Frames without a readback stay byte-identical.

## Chosen Approach
Pure helpers in a new file, an optional backend member, a static hook on `RenderTexture` mirroring `_readHook`, one small public class.

## Rejected Approaches
`Texture2D.readPixelsAsync`, raw `Uint16Array`, a required backend member, a sync half-float read (research D1, D3, D6, D7).

## Implementation Phases

### Phase 1: Pure helpers and the backend member
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/rendering/ReadbackLayout.ts, src/engine/core/rendering/RenderBackend.ts, src/engine/core/rendering/WebGLRenderBackend.ts, tests/AsyncReadbackBackend.test.ts
**AC:** MS-3 (to be assigned): a fake renderer's bottom-up async result reaches the caller top-down, half-float as linear floats.
**Risk:** risk

**Goal:** the backend can read a rectangle asynchronously.

**Scope:**
- IN: `ReadbackLayout.ts` exports `flipRowsTopDown(data, width, height, channels)` (in place, any typed array) and `halfToFloat(bits: number): number` (IEEE half: zero, subnormal, normal, Inf, NaN). `RenderBackend.ts` gains optional `readPixelsAsync?(target, x, y, width, height): Promise<{ data: Uint8Array | Float32Array } | null>` (x, y top-left, top-down, same contract as `readPixels`). `WebGLRenderBackend.readPixelsAsync`: null if `!target.exists()` or width/height 0; ARGB32 buffer `Uint8Array(w*h*4)`, ARGBHalf buffer `Uint16Array(w*h*4)`; call `this._renderer.readRenderTargetPixelsAsync(target._internalThreeRenderTarget, x, target.height - y - height, width, height, buffer)` in try/catch; `undefined` or a throw gives null; flip rows; half is converted to `Float32Array` with `halfToFloat`.
- OUT: the sync `readPixels` code.

**Edge cases:** width or height 0 (null, no three call); result `undefined` (target never rendered); thrown out-of-range error; 1-row and odd-row-count flips.

**Produces:** `RenderBackend.readPixelsAsync?` as above.

**Done when:**
- [ ] DW-1.1: fake renderer fills bottom-up (red = GL row + 1); a 2x3 ARGB32 read returns reds 3, 2, 1 (top row first).
- [ ] DW-1.2: the fake sees GL y = `target.height - y - height` (target 8 high, y = 1, height = 3 gives 4).
- [ ] DW-1.3: ARGBHalf: fake fills `Uint16Array` with 0x3C00 and 0x0000; result is a `Float32Array` of 1 and 0; `halfToFloat(0x7C00)` is Infinity, `halfToFloat(0x0001)` is 2^-24, `halfToFloat(0xBC00)` is -1.
- [ ] DW-1.4 (dirty): fake resolving `undefined`, a fake that throws, a destroyed target and `width = 0` each give null (the last with no fake call).
**Done when (command):** `npx vitest run tests/AsyncReadbackBackend.test.ts tests/WebGLReadPixelsRows.test.ts && npx tsc --noEmit`

### Phase 2: The public request and the Application seam
**Skills:** code-foundations:aposd-designing-deep-modules
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTS: src/engine/core/graphics/AsyncGPUReadback.ts, src/engine/core/graphics/RenderTexture.ts, src/engine/core/Application.ts, src/engine/index.ts, tests/AsyncReadbackRequest.test.ts
**AC:** MS-3 (to be assigned): `AsyncGPUReadback.request` completes with the pixels, or with `hasError`, and never throws.
**Risk:** normal

**Goal:** decisions D1-D5 and D8 as one small class.

**Scope:**
- IN: `RenderTexture._readAsyncHook` (static, `@internal`, next to `_readHook`), type `((t, x, y, w, h) => Promise<{ data: Uint8Array | Float32Array } | null>) | null`. `Application.ts`: set it beside line 431 (calls `this._backend.readPixelsAsync` when it exists, else `Promise.resolve(null)`); set null beside line 778. `AsyncGPUReadback.request(target, x = 0, y = 0, width = target.width - x, height = target.height - y)` clips to the target, creates the request (`done = false`), calls the hook, then sets `done`/`hasError`/data; `getData()` throws a plain `Error` only before `done` or after `hasError`. Export both classes from `index.ts` in both lists.
- OUT: sync `readPixels`, `Camera`.

**Edge cases:** target destroyed while pending (result ignored, `hasError`); hook null (no Application); rectangle fully outside (no hook call); two requests in flight stay independent; hook rejects.

**Done when:**
- [ ] DW-2.1: stub hook returning bytes: after `await req.completed`, `done` is true, `hasError` false, `getData()` is that array, `width`/`height` are the clipped size.
- [ ] DW-2.2 (dirty): hook null, hook returning null, hook rejecting, target destroyed before resolve, rect outside: each gives `hasError = true`, one `console.warn`, `completed` resolves, `getData()` throws.
- [ ] DW-2.3: `getData()` before completion throws; constructing then disposing an `Application` (backend factory pattern of `tests/RenderTextureFrame.test.ts`) leaves `RenderTexture._readAsyncHook === null`.
**Done when (command):** `npx vitest run tests/AsyncReadbackRequest.test.ts tests/RenderTextureReadback.test.ts && npx tsc --noEmit`

### Phase 3: Docs and changelog (integrator)
**Skills:** none -- text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 2
**File scope:** WebEngineTS: CHANGELOG.md, src/engine/core/graphics/Texture2D.ts
**AC:** MS-3 (to be assigned): the half-float warning names the async route.
**Risk:** normal

**Goal:** discoverability.

**Scope:** IN: one *Added* bullet under `[Unreleased]` (API, top-down rows, one-frame-late note D4); the warning at `Texture2D.ts:418` and the JSDoc sentence "ARGB32 only" point to `AsyncGPUReadback`. OUT: behaviour.

**Edge cases:** an existing test may match the warning text: run `tests/RenderTextureReadback.test.ts` first and keep any asserted substring; if one cannot be kept, leave the text and mark "blocked: test guard".

**Done when:**
- [ ] DW-3.1: CHANGELOG bullet present; existing readback tests pass.
**Done when (command):** `npx vitest run tests/RenderTextureReadback.test.ts && npx tsc --noEmit`

## Test Coverage
100% of the new files. Every new test fails on the base because the modules do not exist.

## Test Plan
Unit only (fake renderer, stub hook), at least one dirty test per code phase (DW-1.4, DW-2.2). The real-GPU half-float check stays open (research).

## Notes
Serial-file conflicts: `WebGLRenderBackend.ts` (C6r2; add a method after `readPixels`), `Application.ts` (C6r3; two one-line hunks), `index.ts` and `CHANGELOG.md` (any row; keep both). C6r6 depends on this plan.
