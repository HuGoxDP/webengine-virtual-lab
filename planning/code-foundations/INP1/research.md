# Research: INP1 — `Input.getAxis` always returns 0

**One line:** the smoothing step of the axes has no caller, so Unity's most used input call is dead in every host.
**Date:** 2026-11-30 (Claude pass; found by the EdInput author, verified by the pass). **Status:** confirmed. **Still open:** nothing.
**Base read:** WebEngineTS `ms/2` `db8aa0f`.

## Facts
1. `Input._updateAxes(dt)` (`src/engine/core/Input.ts:324`) says "called once per frame by Application with the current unscaled delta time". `git grep _updateAxes`
   finds only the definition. `_axisValues` therefore never changes and `getAxis` (519) returns 0 for ever. `getAxisRaw` works.
2. `Application.ts` touches `Input` at 417 (`_init`), 737 (`_dispose`) and 1054 (`_resetFrame`) only. The loop calls `Time._update(frameDelta)` and then
   `Gamepad._update()` before any update; that is where the axes belong (before FixedUpdate, as Unity samples input before scripts run).
3. No test mentions `getAxis`; no ScenarioCreator scenario and no editor library script calls it, so no shipped content changes.
4. `_dispose` and `_clearHeldState` do not touch `_axisValues`: a value held at dispose would leak into the next scenario in the same realm.

## Decisions
- **D1** `Input._updateAxes(Time.unscaledDeltaTime)` in `Application._loop` right after `Gamepad._update()`. Rejected: calling it in `_resetFrame` (end of frame: one frame late).
- **D2** `_dispose` sets both axes to 0. `_clearHeldState` does not: the smoothing brings them to 0 by itself, as a key release does.
- **D3** The editor's Play loop (EdInput) calls the same step after the next release that carries it; nothing in this row touches a consumer.
