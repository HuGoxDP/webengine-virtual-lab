# Research: C6r7 — async and half-float readback (AsyncGPUReadback)

**One line:** a script can read a render target back without stalling the frame, and can read a half-float (HDR) target at all.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTS `ms/2` `db8aa0f` (C6r9 landed).

## Facts (re-verified in today's code; the row is still true, nothing is fixed)
1. `Texture2D.readPixels` (`Texture2D.ts:411-470`) warns and returns on `ARGBHalf` (`:417`), is synchronous, ARGB32 only.
2. Seam: `RenderTexture._readHook` (`RenderTexture.ts:508`) is installed in `Application.ts:431` and cleared at `:778`. `RenderBackend.readPixels` (`RenderBackend.ts:168`) returns false for half-float.
3. `WebGLRenderBackend.readPixels` (`:325-354`) already has the C6r9 GL y-flip (`target.height - y - height`) and flips rows top-down in place.
4. three 0.182 `readRenderTargetPixelsAsync(rt, x, y, w, h, buffer, face?, textureIndex = 0)` (`node_modules/three/src/renderers/WebGLRenderer.js:3059`): issues `gl.readPixels` into a PIXEL_PACK_BUFFER **synchronously at call time**, waits on a fence (polls about every 4 ms), then `getBufferSubData`. Rows are GL bottom-up (no flip). Bounds outside the target **throw**. A non-readable format or type **throws**. If the target has no framebuffer yet (never rendered) the function **resolves `undefined`** and does not throw.
5. `textureTypeReadable` (`three/src/renderers/webgl/WebGLCapabilities.js:40`) accepts HalfFloat only with `EXT_color_buffer_half_float` or `EXT_color_buffer_float`. A half-float read needs a `Uint16Array` buffer in WebGL2 (raw half bits); some drivers refuse it, so failure must be a normal outcome.
6. Engine targets: ARGB32 = `UnsignedByteType`, sRGB; ARGBHalf = `HalfFloatType`, linear (`RenderTexture.ts:234-236`).
7. Backend test pattern: `tests/WebGLReadPixelsRows.test.ts` builds the backend with `Object.create(WebGLRenderBackend.prototype)` plus a fake `_renderer`.
8. Serial files: `WebGLRenderBackend.ts` (C6r2 in flight), `Application.ts` (C6r3 in flight), `src/engine/index.ts` (two lists: export near line 176, bag near line 615).

## Decisions
- D1. New public `AsyncGPUReadback.request(target, x?, y?, width?, height?)` returning an `AsyncGPUReadbackRequest` (Unity names). Rejected: `Texture2D.readPixelsAsync` (cannot carry half-float, hides the pending state).
- D2. The request has `done`, `hasError`, `width`, `height`, `completed: Promise<AsyncGPUReadbackRequest>`, `getData(): Uint8Array | Float32Array`. Rejected: Unity's `NativeArray` (no equivalent).
- D3. Rows come back **top-down**, like `readPixels`. ARGB32 gives bytes (stored sRGB values); ARGBHalf gives a `Float32Array` of linear RGBA, converted from half bits on the CPU by a pure `halfToFloat`. Rejected: raw `Uint16Array` (every caller would redo the decode).
- D4. The GPU read is issued when `request` is called, so a script calling it in `update` gets the target as of the previous render. Documented, not changed.
- D5. Failure never throws: destroyed target, `undefined` result, a thrown three error, `Application` disposed meanwhile, a backend without async support all give `hasError = true`, `done = true`, one `console.warn` per request.
- D6. The backend member is **optional**: `readPixelsAsync?(...)`. Rejected: required member (breaks other backends and typed test doubles).
- D7. Sync `readPixels` keeps refusing half-float; only its text points to `AsyncGPUReadback`. Rejected: a sync half-float read (stalls, driver-fragile).
- D8. The region is clipped to the target in the public layer; empty after clipping gives `hasError`.

## Still open
- A real-GPU check (Chrome, Firefox) of the half-float path cannot run in vitest. Acceptance should run one browser readback of a `DefaultHDR` target.
