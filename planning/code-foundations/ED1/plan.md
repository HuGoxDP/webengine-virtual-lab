# Plan: ED1 — engine review debt (run/unload race, physics layer matrix, readPixels, docs, CHANGELOG)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 1 File scope also has `src/engine/core/Application.ts` (predecessors C6r3, INP1); the lines 'No Application.ts edit' and 'OUT: Application.ts' are void. An abandoned `run()` now resolves, and the three loaders (Application.ts ≈ 580, 611, 665) would go on into `_autoStartAfterLoad()` and restart the loop of a disposed Application. In each loader, right after `await scenario.run()`: `if (!scenario.isRunning) return scenario;`.
> 2. DW-1.2 drives it through `app.loadScenarioFromBuffer` and also asserts `app.isPlaying === false`.
> 3. Phase 1: the generation is also checked inside the helpers (pass `gen`; 'OUT: other methods' is void): in `_loadEntryScene` immediately before `deserializeScene`; in `_prelinkAllScripts` after its `Promise.all` (else blob URLs are minted and never revoked); and `const entry = await this._loadEntryPoint(); if (this._isStale(gen)) return this._abandon(); this._entryPoint = entry;`. One test for each of the three.
> 4. Phase 4: `Mesh.md:158` is inside a typescript code fence of a Ukrainian document: write the sentence there as a `//` comment, in Ukrainian, keeping the marker text of DW-4.1.
> 5. `Texture2D.ts` order across rows: ED1, then C6r7, C6r6, N2.


**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (about 200 changed lines, 5 phases)
**Base:** WebEngineTS db8aa0f (ms/2)

## Context
See `research.md`. Five facts, all re-verified. C6r8 option A (a docs note) is built here as Phase 4, so C6r8's own plan stays parked.

## Constraints
Test guard: new test files only. No `skip`. No `Application.ts` edit (C6r3 owns it). No public API. No version literals in tests.

## Chosen Approach
Phase 1: a per-instance generation counter in `Scenario`. `run()` takes `gen = ++this._generation` right after the previous scenario is unloaded. `unload()` does `this._generation++` as its first statement after the Unloaded early return. A private `_isStale(gen)` returns `gen !== this._generation`. After EVERY await in `run()` (prelink, preload, `_loadEntryPoint`, `_importRemainingScripts`, `_systemInit`, `_loadEntryScene`) an `if (this._isStale(gen)) return this._abandon();` runs. `_abandon()` does `console.warn("[Scenario] run() abandoned: the scenario was unloaded while it was starting.")` and resolves (no throw, no Error state, no second unload, since `unload()` already ran). `_importRemainingScripts(gen)` checks `_isStale(gen)` before each import and again in its catch: a stale catch logs nothing and returns, so no misleading "failed to load". The `run()` catch block only unloads and sets Error when `!this._isStale(gen)`; if stale it calls `_abandon()` and returns, so a throw caused by teardown is not rethrown. Dispose during the import goes through `Scenario.unload()`, so the same guard covers it. C4r8 behaviour is untouched: a non-stale throwing module is still logged once by path and skipped, and every script is imported before `_systemInit`.

## Rejected Approaches
- A lock that makes `unload()` wait for `run()`: unload is a synchronous API.
- Throwing a "cancelled" error from `run()`: hosts treat a throw as failure and show an error.
- Four rows: the fixes are tiny and disjoint; one row, separate phases.

## Implementation Phases

### Phase 1: run/unload generation guard
**Skills:** code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/scenario/Scenario.ts, tests/ScenarioUnloadDuringRun.test.ts
**AC:** MS-3 (to be assigned): unloading or disposing while a run is importing scripts ends the run quietly, with no failed-to-load log, no TypeError and no second unload.
**Risk:** risk
Goal: implement the design in Chosen Approach.
Scope IN: `_generation`, `_isStale`, `_abandon`, the checks listed, the `_importRemainingScripts(gen)` signature. OUT: Application.ts, other methods, wording of existing messages.
Edge cases: `run()` called twice (second hits "Already running", no generation change); unload before run (no effect); unload then a fresh `run()` on the same instance after a reload gets a new generation and is not stale; an error thrown with no unload still unloads and sets Error as today.
**Done when:**
- DW-1.1: new test, modelled on `tests/ScenarioScriptRegistration.test.ts`, uses a script set whose second module import is pending and calls `unload()` while it is pending; asserts `run()` resolves, `console.error` was not called with "failed to load", no TypeError, `loadState` is `Unloaded`, and `SceneManager.unloadScene` was called once. Fails on base.
- DW-1.2: second test does the same through `Application.dispose()` (import Application inside `beforeAll`); same asserts.
- DW-1.3: dirty test: a module that really throws still logs "Script ... failed to load" once and the scenario reaches Running; a throwing entry still ends in `Error` state and rethrows.
- DW-1.4: existing `ScenarioScriptRegistration`, `ScenarioRunFailure`, `ScenarioEntryScene` pass unchanged.
**Done when (command):** `npx vitest run tests/ScenarioUnloadDuringRun.test.ts tests/ScenarioScriptRegistration.test.ts tests/ScenarioRunFailure.test.ts tests/ScenarioEntryScene.test.ts`

### Phase 2: physics reset restores the layer matrix
**Skills:** none -- one call plus a test
**Model:** haiku
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/physics/Physics.ts, tests/PhysicsResetLayerMatrix.test.ts
**AC:** MS-3 (to be assigned): after a dispose, layer collision ignores set by the previous scenario are gone.
**Risk:** normal
Goal: `Physics._reset()` also calls `LayerCollisionMatrix.reset()`, placed first in `_reset()`. Import direction checked: Physics.ts already imports LayerCollisionMatrix (line 4); the matrix imports nothing from Physics (it only holds a change handler), so there is no cycle.
Scope IN: that call. OUT: the matrix file.
Edge cases: `reset()` fires the change handler, which calls `Physics._refreshLayerFilters()` before the world is dropped; the test confirms it does not throw with and without a world.
**Done when:**
- DW-2.1: test calls `LayerCollisionMatrix.ignoreLayerCollision(3, 5)`, then `Physics._reset()`; `LayerCollisionMatrix.collides(3, 5)` is true. Fails on base.
- DW-2.2: dirty: `_reset()` twice in a row does not throw and the matrix stays default.
- DW-2.3: `tests/PhysicsResetOnDispose.test.ts` passes unchanged.
**Done when (command):** `npx vitest run tests/PhysicsResetLayerMatrix.test.ts tests/PhysicsResetOnDispose.test.ts`

### Phase 3: readPixels negative source origin
**Skills:** none -- local arithmetic
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/graphics/Texture2D.ts, tests/ReadPixelsNegativeSource.test.ts
**AC:** MS-3 (to be assigned): a source rectangle starting left of or above the target lands shifted by the clipped amount, like Unity.
**Risk:** normal
Goal: in `readPixels` (Texture2D.ts:430-441) add `srcSkipX = srcLeft - source.x` and `srcSkipY = srcTop - source.y` (both >= 0). The effective destination becomes `destX + srcSkipX`, `destY + srcSkipY`; use those two sums in place of `destX`/`destY` when computing `left`, `top`, `skipX`, `skipY`. `width`/`height` keep their formulas, since `srcLeft`/`srcTop` are already clipped.
Scope IN: that block. OUT: the backend call, mip handling.
Edge cases: source and destination both negative (skips add; the destination clip is measured after the source shift); source wholly outside (width or height <= 0, early return, no write).
**Done when:** test table with a stub 4x4 active target and a 4x4 texture, `readPixels(Rect(x,y,w,h), dx, dy)`:
- DW-3.1: `(-2,0,4,1)` at `(0,0)` puts target columns 0..1 into texture columns 2..3. Fails on base (they land in 0..1).
- DW-3.2: `(0,-1,2,3)` at `(0,0)` puts target rows 0..1 into texture rows 1..2.
- DW-3.3: `(-1,-1,2,2)` at `(1,1)` writes only target pixel (0,0), into texture (2,2).
- DW-3.4: dirty: `(-9,0,4,4)` at `(0,0)` and `(0,0,4,4)` at `(9,9)` change nothing and do not throw.
- DW-3.5: existing readPixels tests pass unchanged.
**Done when (command):** `npx vitest run tests/ReadPixelsNegativeSource.test.ts` then `npx vitest run -t readPixels`

### Phase 4: document the quad's facing (C6r8 option A)
**Skills:** code-foundations:code-clarity-and-docs
**Model:** haiku
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTS: .github/docs/Mesh.md
**AC:** MS-3 (to be assigned): Mesh.md states that `CreateQuad` faces +Z and is culled for a camera at -z.
**Risk:** normal
Goal: after line 158 and in the table row at line 408 add one sentence each: "Faces +Z (normal 0,0,1). In the engine's mirrored space a camera at -z culls it; use a double-sided shader, or a thin cube, for a screen." Say nothing about a fix.
Scope IN: those two places. OUT: code; do not claim StandardMaterial has a double-sided switch (unverified, see C6r8 verdict).
**Done when:**
- DW-4.1: `grep -c "culls it" .github/docs/Mesh.md` prints 2.
**Done when (command):** `git diff --stat` shows only Mesh.md.

### Phase 5: CHANGELOG integrator
**Skills:** none -- text move
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 1, Phase 2, Phase 3
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** MS-3 (to be assigned): CHANGELOG lists each fix under [Unreleased] and the G5a bullet is no longer under [0.3.0].
**Risk:** normal
Goal: cut the G5a bullet (line 168, "Physics state no longer outlives a scenario ... (G5a)") out of `[0.3.0]` and paste it under `[Unreleased]` *Fixed* (create the subsection if missing). Add three *Fixed* bullets: unload or dispose during a run abandons the run quietly; `Physics._reset` restores the layer collision matrix; `readPixels` with a negative source origin shifts the destination.
Edge cases: only the readPixels shift changes output (a previously wrong copy); say so in its bullet, keep it under *Fixed*.
**Done when:**
- DW-5.1: `grep -n "(G5a)" CHANGELOG.md` shows one line, and it is above the `## [0.3.0]` heading.
- DW-5.2: the `[0.3.0]` section has one bullet fewer.
**Done when (command):** `npx vitest run`

## Test Coverage
Phases 1-3 each add a test file that fails on base, plus dirty cases. Phases 4-5 are text.

## Test Plan
Per-phase commands above, then one full `npx vitest run` after Phase 5.

## Decision Log
- Resolve (not throw) on an abandoned run; rejected: throw.
- Generation counter per instance; rejected: a global counter (two scenarios are independent).

## Notes
Serial-file conflicts: none with in-flight rows (Application.ts, LODGroup.ts, MeshRenderer.ts, Renderer.ts untouched; Texture2D.ts is not in E-V4a's files). CHANGELOG.md is shared with every engine row: Phase 5 runs last and rebases.
