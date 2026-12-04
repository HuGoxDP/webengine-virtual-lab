# BH1-E1a plan: fixed step follows timeScale, fixedDeltaTime and maximumDeltaTime

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** risk (loop timing). **Research:** research.md.
**Spec:** `.workers/milestones/MS-3/spec.md` AC-1, AC-2 (U-1, decision "Fixed step").
Rule: existing tests are never modified; new test files only. Comments few and short.

**Order with BH1-E1b:** E1a lands **first**. The two share no file (E1a: `Application.ts`; E1b: `Coroutine.ts`,
`ScriptableBehaviour.ts`, `Scene.ts`, `GameObject.ts`), so they can be built in parallel, but E1b's full gate
runs on top of E1a so the loop timing it sees is the final one.
**Hub files:** `src/engine/core/Application.ts` — also BH1-DE1 (`dispose()` resets, different method) and
BH1-E6 only reads it. `CHANGELOG.md` — every engine row.

## Phase 1 — The loop uses Time's values, scaled
**File scope:** WebEngineTS: `src/engine/core/Application.ts`, `tests/FixedStepTimeScale.test.ts` (new)
**AC:** AC-1, AC-2
**Risk:** risk
Steps, all in `Application._loop` (`Application.ts:896-955`):
1. Clamp: replace `EngineSettings.Time.MAX_DELTA_TIME` (both uses, lines 909-910) with `Time.maximumDeltaTime`.
2. After `Time._update(frameDelta)` and **before** `Time._beginFixedUpdate()`:
   `const step = Time.fixedDeltaTime;` and `this._fixedUpdateAccumulator += Time.deltaTime;`
   (replaces `+= frameDelta`; `Time.deltaTime` = capped delta × timeScale outside the fixed phase).
3. In the while loop replace every `EngineSettings.Time.FIXED_TIMESTEP` with `step`
   (`while (acc >= step)`, `PluginManager._onFixedUpdate(step)`, `Physics._step(step)`, `acc -= step`).
4. Leave `PluginManager._onUpdate(frameDelta)` and `updateEditMode` as they are. Remove the
   `EngineSettings` import only if it becomes unused (check `updateEditMode` still uses it).
New test `tests/FixedStepTimeScale.test.ts` — harness: copy the DOM/FakeBackend stubs and the
`vi.spyOn(performance, "now")` clock of `BH1/repros/WebEngineTS/E1-core-lifecycle-r1-1.test.ts`; count with a
`ScriptableBehaviour` whose `fixedUpdate` increments, plus `vi.spyOn(Physics, "_step")`; `afterEach` restores
`Time.timeScale = 1`, `fixedDeltaTime = 0.02`, `maximumDeltaTime = 0.1`, disposes the app.
Cases:
- timeScale 0, ten 100 ms frames → 0 fixedUpdate, 0 `Physics._step`; `update` still runs 10 times.
- timeScale 0.5, 60 frames of 1/60 s → fixed count 25 ± 1.
- timeScale 1, 60 frames of 1/60 s → 50 ± 1 (U-1); `Time.deltaTime` in `update` ≈ 1/60.
- fixedDeltaTime 0.01, 60 frames → 100 ± 1; `Time.deltaTime` inside `fixedUpdate` is 0.01; `Physics._step` arg 0.01.
- maximumDeltaTime 0.1, one 1 s frame, step 0.02 → ≤ 5 steps; maximumDeltaTime 0.05 → ≤ 3 steps.
- defaults: `Time.fixedDeltaTime === 0.02`, `Time.maximumDeltaTime === 0.1` after `Time._reset()`.
- dirty: a `fixedUpdate` that sets `Time.fixedDeltaTime = 0.005` mid-phase does not change this frame's step count.
**Done when:** `npx vitest run tests/FixedStepTimeScale.test.ts` passes, plus the existing loop suites
`npx vitest run tests/EditModeFrame.test.ts tests/PhysicsResetOnDispose.test.ts tests/Physics.test.ts`; `npm run typecheck` clean.
- [ ] DW-1.1 timeScale 0 runs no fixed phase and no physics step
- [ ] DW-1.2 timeScale 0.5 halves fixed steps; timeScale 1 unchanged (U-1)
- [ ] DW-1.3 fixedDeltaTime is the step the loop and physics use
- [ ] DW-1.4 maximumDeltaTime caps accumulated time; defaults 0.02 / 0.1

## Phase 2 — Integrator
**File scope:** WebEngineTS: `CHANGELOG.md`
**AC:** AC-1, AC-2
**Risk:** normal
Under `## [Unreleased]` → `### Changed` (newest section): one entry — `Time.timeScale` now scales the fixed step
(pause stops `fixedUpdate` and physics), `Time.fixedDeltaTime` and `Time.maximumDeltaTime` drive the loop.
State that simulated numbers change only for content that sets timeScale ≠ 1 or those two properties.
Full gate: `npx vitest run` and `npm run typecheck`.
- [ ] DW-2.1 CHANGELOG entry present under *Changed*
- [ ] DW-2.2 full suite and typecheck green

**Parallelism:** phase 1 then 2. The whole row can run in parallel with BH1-E1b (disjoint files).
