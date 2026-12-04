# Research: C6r6 — a live render target in the Canvas UI

**One line:** the right route today is a `RawImage` UI component that refreshes a private `Texture2D` from the target by asynchronous readback; WebGL-drawn UI and OffscreenCanvas transfer are rejected.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTS `ms/2` `db8aa0f`. **Depends on:** C6r7 (AsyncGPUReadback).

## Facts (re-verified; the row is still true, nothing is fixed)
1. `UIImage.sprite` takes `Sprite | Texture2D | null` (`UIImage.ts:135`); a `RenderTexture` is rejected by the type. There is no `RawImage` (`grep RawImage src` is empty).
2. The Canvas UI is 2D-canvas drawing (`UIImage` uses `ctx.drawImage`, `:425-521`); a target lives only in the GPU of the engine's WebGL context.
3. `UIImage._visualHash` (`:273-304`) already includes `texture._internalThreeTexture.version` and the decoded size, and the tint cache is keyed by that version (`:557-568`). A `Texture2D.apply()` therefore repaints the image, including in `CanvasRepaintMode.OnDemand`.
4. The only supported route today is the manual one of C6 D9: `RenderTexture.active = rt; tex.readPixels(...); tex.apply()`: a synchronous GPU to CPU copy.
5. `Texture2D.apply` (`:595-640`) rebuilds the whole canvas from a `Color[]` (`_pixels`); a per-refresh `Color[]` of 256x256 is 65 536 objects, too slow and too much garbage for a live view. `_ensurePixelData` (`:1018`) re-reads the canvas when `_pixels` is null.
6. A WebGL canvas cannot be the source of a transferred `OffscreenCanvas` for a target texture: the target is a texture, not a canvas; a second context cannot share it.
7. Serial files: `UIImage.ts` is not edited (RawImage extends it); `Texture2D.ts` (free), `src/engine/index.ts` (shared), `CHANGELOG.md`.

## Decisions
- D1. New `RawImage extends UIImage` (typeName `"RawImage"`, category `"UI"`) with `source: RenderTexture | null` and `refreshInterval` (frames, integer 1..600, default 6, `@SerializedField`). Every `refreshInterval` frames, while enabled and not already waiting, it issues one `AsyncGPUReadback.request` and, on success, writes the bytes into its own `Texture2D` of the target's size and shows it through `sprite`. Rejected: WebGL-drawn UI (a second renderer for all UI, months of work); OffscreenCanvas transfer (fact 6); a sync `readPixels` per refresh (stalls the frame, the thing C6r7 removes).
- D2. `source` is **not** a serialised field in this plan (it needs C6r5's file asset and the Asset field plumbing): scripts assign it. A later one-line row can decorate it after C6r5 lands. Rejected: waiting for C6r5.
- D3. Only ARGB32 targets are supported. ARGBHalf warns once and shows nothing (a tone-map choice is out of scope). Rejected: clamping floats to bytes silently.
- D4. A new `@internal Texture2D._setRgbaBytes(bytes, width, height)` writes straight to the backing canvas with one `putImageData`, sets `_pixels = null`, bumps the three version. Resizes the texture when the size differs. Rejected: `setPixels(Color[])` (fact 5).
- D5. At most one request in flight; a newer one is not issued until the previous completes. A resize of the target recreates the private texture on the next success. Disabling or destroying the component drops the pending result and destroys its texture.
- D6. The image is one frame late and low rate by design; documented ("a monitor view, not a gameplay HUD at 60 Hz").

## Still open
- Real-browser timing of a 256x256 readback (expected well under 1 ms CPU, latency a few frames) is not measurable in vitest.
- Editor inspector support for `RawImage` is a consumer row after the release.
