# Research: C5b — one loop per Application, a single-frame step, post-processing reset on dispose

**One line:** three engine items that stand whatever the Play spike answers; none changes an existing scenario's frame.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTS `db8aa0f`. Paths under `src/engine/core/`.

## Facts
1. `_loop` schedules the next frame first and keeps no handle (`Application.ts:890-892`); `stop()` only clears `isPlaying` (`:518`); `run()` (`:505`)
   calls `_loop()` at once. `stop(); run();` before the pending frame fires leaves two self-scheduling loops. Found by reading; DW-1.1 reproduces it.
2. Nothing cancels the pending frame on `dispose()`; it fires once and returns. Harmless, covered by the same fix.
3. A paused host cannot run one frame (`run()` then `stop()` gives a zero delta). Unity: `EditorApplication.Step`.
4. Existing tests call `_loop()` through a cast with `isPlaying = true` and stub `requestAnimationFrame` with `() => 0`, without `cancelAnimationFrame`
   (`tests/LoopFrameIntegrity.test.ts:60-75`). So handle `0` is valid and `cancelAnimationFrame` may be missing.
5. `PostProcessing._reset()` exists (`postprocessing/PostProcessing.ts:127`) and nothing in `src/` calls it. `enabled`, the effect list and the passes
   survive `dispose()` and reach the next `Application` in the same realm; `_buildPipeline` rebuilds the composer for a new renderer but reuses the old
   passes of the dead context. Same class of leak as G5.

## Decisions
- **D1** Keep the handle (`number | null`); `stop()` cancels it when `cancelAnimationFrame` is a function, and `run()` starts no second chain while one is
  pending. Rejected: a generation counter alone (the dead frame still fires); cancel alone (fact 4).
- **D2** `public step(deltaTime = EngineSettings.Time.FIXED_TIMESTEP): void` runs exactly one frame of the body the loop runs. It throws in edit mode, while the
  loop runs, inside a frame and after `dispose()`. The delta is handled as in `updateEditMode`: non-finite → 0, clamped to `[0, MAX_DELTA_TIME]`.
  Rejected: a Pause API (`stop`/`run` are it); a static method.
- **D3** The frame body moves into `_frame(frameDelta, now)`; `_loop` keeps the scheduling, the Profiler roll and the delta. The order inside is untouched.
- **D4** `dispose()` calls `PostProcessing._reset()` beside the other module resets, before the backend goes. Rejected: in the backend (C6r2 owns that file now).

## Still open
Nothing.
