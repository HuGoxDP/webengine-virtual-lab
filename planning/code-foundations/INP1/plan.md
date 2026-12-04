# Plan: INP1 — `Input.getAxis` works

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. D2: `Input._dispose` returns early when `_init` was never run (`Input.ts:252`). Put the zeroing of both axes BEFORE that line, and call `_clearHeldState()` there too, so a key held at dispose does not drive the axes of the next Application.
> 2. Test recipe: `performance.now` is read several times per frame, so do not stub it. Set `app._lastFrameTime = performance.now() - 20` before each `_loop()`, with the DOM stubs and `FakeBackend` of `tests/LoopFrameIntegrity.test.ts:46-110` (copied). `afterEach` resets `Time.timeScale`.
> 3. Depends on: C6r3 landed (`Application.ts`).

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** XS (≈ 6 non-test lines). **Base:** `origin/ms/<N>` after C6r3 landed (`Application.ts`).
---
## Context
**Problem:** `Input._updateAxes` has no caller, so `Input.getAxis` returns 0 in every host. Facts 1–4, decisions D1–D3: `code-foundations/INP1/research.md`.
**Success:** a held `D` drives `getAxis("Horizontal")` up to 1 over frames and back to 0 after release.

## Constraints
- New test file only. No public API. `getAxisRaw` and the smoothing rule (`_smoothAxis`) do not change.
- `Application.ts` is serial: C6r3 → INP1.

---
## Implementation Phases

### Phase 1: Drive the axes from the loop
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/Application.ts, src/engine/core/Input.ts, tests/InputAxis.test.ts, CHANGELOG.md
**AC:** MS-3 (to be assigned): with `KeyD` held, `Input.getAxis("Horizontal")` rises to 1 over frames and returns to 0 after release, also at `Time.timeScale = 0`.
**Risk:** normal

**Goal:** one call per frame, at the right place.

**Scope:**
- IN: D1 in `_loop`; D2 in `Input._dispose`; CHANGELOG `[Unreleased]` *Fixed* bullet.
- OUT: `_smoothAxis`, gamepad axes, the editor.

**Edge cases:** opposite keys held together (target 0); `timeScale = 0` (unscaled delta, still moves); focus loss (held keys cleared, value decays); dispose with a
key held, then a new Application in the same realm.

**Done when:**
- [ ] DW-1.1: drive `(app as any)._loop()` with `isPlaying`, a stubbed `requestAnimationFrame` and a stubbed `performance.now` advancing 20 ms per call, and `KeyD` in
  `Input._currentKeys`: `getAxis("Horizontal")` is > 0 after the first frame, non-decreasing, and exactly 1 in the end; after removing the key it reaches exactly 0.
- [ ] DW-1.2: a `ScriptableBehaviour.update` in the same frame already sees the new value (the step runs before updates).
- [ ] DW-1.3: the same as DW-1.1 at `Time.timeScale = 0`; both keys held → stays 0; "Vertical" with `KeyW` and `KeyS`.
- [ ] DW-1.4 (dirty): after `Application.dispose()` with the key held, both axes are 0.
- [ ] DW-1.5: `npx vitest run tests/InputAxis.test.ts tests/InputFocusLoss.test.ts tests/ApplicationDisposeInput.test.ts`; `npx tsc --noEmit`; `npm run build`.
**Done when (command):** `npx vitest run tests/InputAxis.test.ts`

---
## Test Coverage
**Level:** 100% of the changed lines.
## Test Plan
- [ ] DW-1.1–1.4 in `tests/InputAxis.test.ts`; must fail on the base: DW-1.1, DW-1.2, DW-1.3.
---
## Notes
- Landing with or after C6r3. EdInput's editor loop gains the call when the editor takes an engine that has it.
