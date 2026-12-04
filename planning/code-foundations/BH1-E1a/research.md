# BH1-E1a research: fixed step follows timeScale, fixedDeltaTime and maximumDeltaTime

**Status:** confirmed (autonomous). **Date:** 2026-12-03. Read against `origin/ms/3` (`7227c05`).
Spec: MS-3 AC-1, AC-2; shared decision "Fixed step"; U-1.

## Findings (verified in code)
- E1-core-lifecycle-r1-0 — `src/engine/core/Application.ts:934` `_loop` does
  `this._fixedUpdateAccumulator += frameDelta` with the **unscaled** frame delta, so `timeScale = 0` still
  runs scene `_fixedUpdate`, `scenario._onFixedUpdate` and `Physics._step` at 50 Hz.
- E1-core-lifecycle-r1-1 — `Application.ts:909-910` clamps with the constant `EngineSettings.Time.MAX_DELTA_TIME`
  and `:940-947` steps with the constant `EngineSettings.Time.FIXED_TIMESTEP`. `Time.fixedDeltaTime` /
  `Time.maximumDeltaTime` (`Time.ts:212-234`) are write-only for the loop, while `Time.deltaTime` inside
  `fixedUpdate` already reports `Time._fixedDeltaTime` (`Time.ts:92`), so the two disagree.
- `Time._update` (`Time.ts:245-260`) already caps by `_maximumDeltaTime` and sets `_deltaTime = capped × timeScale`.
  After it runs, `Time.deltaTime` (outside the fixed phase) is exactly "capped frame delta × timeScale".

## Chosen fix
In `_loop`: clamp the raw frame delta with `Time.maximumDeltaTime`; after `Time._update(frameDelta)` read
`const step = Time.fixedDeltaTime` once per frame and accumulate `Time.deltaTime` (scaled, capped); the while
loop, `PluginManager._onFixedUpdate`, `Physics._step` and the subtraction all use `step`.
`EngineSettings.Time.FIXED_TIMESTEP` / `MAX_DELTA_TIME` stay only as `Time`'s defaults (spec decision).

## Rejected
- Multiplying `frameDelta * Time.timeScale` inline: duplicates `Time._update`'s formula; reading `Time.deltaTime`
  keeps one definition. Must read it **before** `Time._beginFixedUpdate()` (inside the phase it returns the step).
- Scaling `fixedDeltaTime` by timeScale (fewer, longer steps): Unity keeps the step and runs fewer of them.
- Also switching `updateEditMode` to `Time.maximumDeltaTime`: edit mode has no fixed phase; not in an AC. Left.

## Unity reference
Unity's fixed loop advances `Time.fixedTime` by `fixedDeltaTime` while `fixedTime < time`; `time` advances by
`min(realDelta, maximumDeltaTime) × timeScale`. `timeScale 0` ⇒ no FixedUpdate, no physics. Defaults 0.02 / 0.3333
in Unity; this engine keeps 0.02 / 0.1 (spec).

## Risks to unchanged behaviour
- U-1: at `timeScale 1` with defaults, `Time.deltaTime === min(frameDelta, 0.1)` — identical accumulation, same
  step count. Pinned by the existing loop tests (`tests/*Loop*`, `EditModeFrame`, `PhysicsResetOnDispose`).
- A leftover accumulator survives a pause (as in Unity); `dispose()` resets nothing new.
