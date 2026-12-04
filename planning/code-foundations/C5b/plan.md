# Plan: C5b — one loop per Application, `step()`, post-processing reset

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. `_inFrame` moves to Phase 1, and: `run()` inside a frame never calls `_loop()`; it sets the fields and, when `_pendingFrame` is null, schedules one frame. DW: `stop(); run()` inside `update` gives one `update` per pump and queue length 1.
> 2. Phase 3 File scope also has `src/engine/core/postprocessing/PostProcessing.ts`: each `_dispose` in `clear()` gets its own try/catch. DW-3.2 also: `enabled` is false and the list is empty.
> 3. Serial file `Application.ts`: C6r3, C5b, C6r1.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (≈ 90 non-test lines). **Base:** `ms/2` with C6r3 landed.
---
## Context
**Problem:** `stop(); run()` in one task doubles the loop; a paused host cannot run one frame; post-processing state survives `dispose()`.
**Success:** one chain of frames whatever the order of calls; `app.step()`; a second `Application` starts with post-processing off and empty.
Facts 1–5, D1–D4: `code-foundations/C5b/research.md`. **Read it first.**

## Constraints
- Test guard: new test files only. The order inside the frame body does not change. `Application.ts` is serial: C6r3 → C5b.
- The editor and the platform get this with the next release only; no consumer change here.

---
## Implementation Phases

### Phase 1: One pending frame
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/Application.ts, tests/ApplicationSingleLoop.test.ts
**AC:** MS-3 (to be assigned): stopping and starting the engine in one task never makes it run at double speed.
**Risk:** risk

**Goal:** at most one frame is scheduled at any time.

**Scope:**
- IN: `private _pendingFrame: number | null = null`. `_loop` sets it to `null` on entry, before the `isPlaying` check, and to the handle when it schedules. `stop()`: when it is not null and
  `typeof cancelAnimationFrame === "function"`, cancel and set `null`. `run()`: when `_pendingFrame` is still not null (nothing to cancel with), set `isPlaying`, `_firstRender`, the
  Profiler and `_lastFrameTime` as today and return without calling `_loop()`: the pending frame continues the chain.
- OUT: the frame body.

**Edge cases:** handle `0`; `run()` twice; `stop()` from inside a callback (the next frame, already scheduled, must not run); `dispose()` from inside a callback.

**Done when:**
- [ ] DW-1.1: with a fake queue for `requestAnimationFrame`/`cancelAnimationFrame`: `run(); stop(); run();`, then ten pumps → the queue never holds more than one callback and
  `Time.frameCount` advances by one per pump. **Fails on base.**
- [ ] DW-1.2: the same with `cancelAnimationFrame` undefined.
- [ ] DW-1.3 (dirty): `stop()` inside `update` → the queue is empty afterwards; `dispose()` with a frame pending → the queue is empty.
**Done when (command):** `npx vitest run tests/ApplicationSingleLoop.test.ts tests/LoopFrameIntegrity.test.ts tests/EditModeTransitions.test.ts tests/ApplicationDisposeInput.test.ts && npx tsc --noEmit`

### Phase 2: `step()`
**Skills:** code-foundations:cc-routine-and-class-design, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTS: src/engine/core/Application.ts, tests/ApplicationStep.test.ts
**AC:** MS-3 (to be assigned): a stopped engine advances by exactly one frame on demand.
**Risk:** risk

**Goal:** D2, D3.

**Scope:**
- IN: `private _frame(frameDelta: number, now: number)` = the body of `_loop` from `Time._update(frameDelta)` to the end, moved unchanged; `_loop` calls it. `private _inFrame = false`, set
  around the body in `try/finally`. `private _disposed = false`, set first in `dispose()`. `public step(deltaTime: number = EngineSettings.Time.FIXED_TIMESTEP): void`: the four checks, `Profiler._beginFrame()`, `_frame(dt, performance.now())`; JSDoc names Unity's `EditorApplication.Step`. Messages, checked in this order:
  `"[Application] step() after dispose()."`, `"[Application] step() is only valid in play mode."`, `"[Application] step() cannot be called from inside a frame."`,
  `"[Application] step() is only valid while the loop is stopped."`
- OUT: any reordering; `captureFrame`.

**Edge cases:** `NaN`, negative, above `MAX_DELTA_TIME`; a callback that throws (input is still reset, `_inFrame` is cleared, the error reaches the caller); `step()` on an instance that never ran.

**Done when:**
- [ ] DW-2.1: recording backend, stopped app, one script that already started: `step()` → one `renderScene`, one `update`, one `fixedUpdate`, `Time.frameCount` +1, nothing scheduled. **Fails on base.**
- [ ] DW-2.2: the callback log of one `step()` equals the log of one loop frame with the same delta.
- [ ] DW-2.3 (dirty): while running, in edit mode, from inside `update`, after `dispose()` → throws with the exact text; a throwing `update` (isolation off) propagates and the next `step()` works; `step(NaN)` leaves `Time.time` unchanged.
**Done when (command):** `npx vitest run tests/ApplicationStep.test.ts tests/ApplicationSingleLoop.test.ts tests/LoopFrameIntegrity.test.ts tests/DestroyBeforeRender.test.ts && npx tsc --noEmit`

### Phase 3: Post-processing reset on dispose
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** WebEngineTS: src/engine/core/Application.ts, tests/PostProcessingResetOnDispose.test.ts
**AC:** MS-3 (to be assigned): post-processing set by one scenario does not reach the next one in the same page.
**Risk:** normal

**Goal:** D4.

**Scope:**
- IN: `PostProcessing._reset()` in `dispose()` after `Physics._reset()`, inside `try/catch` with `console.error("[Application] PostProcessing reset failed:", error)`, and one comment in the style of its neighbours.
- OUT: `PostProcessing.ts`, the backend.

**Edge cases:** post-processing never used; a pass whose `_dispose` throws must not stop the rest of `dispose()`.

**Done when:**
- [ ] DW-3.1: enable it, add an effect, `dispose()` → `PostProcessing.enabled` is false and the effect list is empty. **Fails on base.**
- [ ] DW-3.2 (dirty): an effect whose `_dispose` throws → the backend is still disposed and `Application.current` is null.
**Done when (command):** `npx vitest run tests/PostProcessingResetOnDispose.test.ts tests/CinemachinePostSerialization.test.ts tests/PhysicsResetOnDispose.test.ts && npx tsc --noEmit`

### Phase 4: CHANGELOG and full checks (integrator)
**Skills:** none -- release-note text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 3
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** MS-3 (to be assigned): the release notes name the three changes.
**Risk:** normal

**Goal:** notes and a green tree.

**Done when:**
- [ ] DW-4.1: `[Unreleased]`: *Added* `Application.step()`; *Fixed* the double loop; *Changed* `dispose()` resets post-processing (a page that re-creates an `Application` and relied on the old effects must add them again).
**Done when (command):** `npm run typecheck && npx vitest run && npm run build`

---
## Test Coverage
**Level:** 100% of the new and changed routines.
## Test Plan
- [ ] DW-1.1–1.3, 2.1–2.3, 3.1–3.2. Must fail on the base (record it in the commit body): DW-1.1, DW-2.1, DW-3.1. Dirty: DW-1.3, 2.3, 3.2.
---
## Notes
- Serial with C6r3 + M0.2hr6 (`Application.ts`); both add a CHANGELOG bullet, keep both. `WebGLRenderBackend.ts` (C6r2) is not touched.
- DOM stubs live in each new test file (copied from `LoopFrameIntegrity.test.ts`).
- The new import `PostProcessing` in `Application.ts`: the backend already imports it, so no new cycle; if the typecheck or a test shows one, import from `./postprocessing/PostProcessing.ts`, never from the folder index.
