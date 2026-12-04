# BH1-DE1 plan: reset layer state on dispose, quiet unload during script import

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. **Spec:** MS-3 AC-29 (DEBT D-20261125T2135Z-53, D-20261201T0915Z-80, D-20261130T1030Z-62). **Research:** research.md.
Rule: existing tests are never modified; new test files only. No spec "Test edits" item applies.
**Parallelism:** phases 1 and 2 are independent (different files) and can run in parallel; phase 3 last. **Hub files:** `src/engine/core/Application.ts` (E1a loop, DE2 `_render`; this row touches `dispose()` only), `src/engine/core/scenario/Scenario.ts` (BH1-E6 edits `run()`; land E6 first or rebase), `CHANGELOG.md`.

## Phase 1 - dispose resets the layer matrix and culling owners (DEBT -53, -80)
**File scope:** src/engine/core/rendering/LayerCulling.ts, src/engine/core/Application.ts (dispose only); tests/LayerStateResetOnDispose.test.ts (new)
**AC:** AC-29 (bullet 1)
**Risk:** normal
Steps:
- LayerCulling: add `/** @internal Drops every owner and any pending hide; called on Application.dispose. */ static _reset(): void { LayerCulling._owners.clear(); LayerCulling._hidden.length = 0; }`.
- Application.dispose(): import `LayerCollisionMatrix` (from "../physics/LayerCollisionMatrix") and `LayerCulling` (check existing imports first) and call `LayerCollisionMatrix.reset(); LayerCulling._reset();` immediately before `Physics._reset();`, with one short comment.
New test, following `tests/PhysicsResetOnDispose.test.ts` for how an Application is built and disposed: `ignoreLayerCollision(1, 2)` then `app.dispose()`: `collides(1, 2)` is true and `maskFor(1)` is the all-layers mask; register a stub owner with `LayerCulling._track({ _layerCullObject: () => obj, gameObject: { layer: 3 } })`, dispose, then `LayerCulling._hideOutside(0)` hides nothing (the stub is no longer visited, `obj.visible` stays true); a second Application created after the dispose sees the defaults; a matrix change made *after* dispose by the next scenario still applies (reset is not sticky).
**Done when:** `npx vitest run tests/LayerStateResetOnDispose.test.ts tests/PhysicsResetOnDispose.test.ts tests/ApplicationDisposeInput.test.ts` passes; `npx tsc --noEmit -p tsconfig.build.json` clean.
- [ ] DW-1.1 matrix is all-collide after dispose
- [ ] DW-1.2 `LayerCulling._owners` is empty after dispose
- [ ] DW-1.3 existing dispose tests green

## Phase 2 - unload during pending script imports (DEBT -62)
**File scope:** src/engine/core/scenario/Scenario.ts (`run`, `_importRemainingScripts`, new private helper); tests/ScenarioUnloadDuringImport.test.ts (new)
**AC:** AC-29 (bullet 2)
**Risk:** normal
Steps:
- Add `private _aborted(): boolean { return this._loadState !== ScenarioLoadState.Running; }`.
- `_importRemainingScripts`: at the top of each loop iteration `if (this._aborted()) return;`; `const blobUrl = this._scriptBlobUrlMap.get(path); if (!blobUrl) continue;`; in the catch `if (this._aborted()) return;` before logging.
- `run()`: after each of `_prelinkAllScripts`, `_preloadCriticalAssets`, `_loadEntryPoint`, `_importRemainingScripts`, `_systemInit`, `_loadEntryScene` add `if (this._aborted()) return;`. At the very start of the `catch` add `if (this._loadState === ScenarioLoadState.Unloaded) return;` (unloaded on purpose: nothing to clean, no log, no rethrow). Keep the existing failure path otherwise.
New test: follow `tests/ScenarioScriptRegistration.test.ts` for building a loaded scenario with several scripts. Make `import()` of the second script pend (a script source whose blob URL import is delayed through a test hook the existing test uses, or vi-mocked dynamic import), call `scenario.unload()` while it pends, then release it: `run()` resolves (does not reject), `console.error` and `console.warn` were never called with "failed to load" or "Failed to run", `isLoaded` false, state Unloaded, `Scenario._current` null, no second `unload` log. Plus: a script that throws during a normal run still logs `Script "..." failed to load` once and `run()` still completes (regression for the unchanged path); an entry whose `awake` throws still rejects `run()` and leaves state Error.
**Done when:** `npx vitest run tests/ScenarioUnloadDuringImport.test.ts tests/ScenarioScriptRegistration.test.ts tests/ScenarioScriptRegistrationParity.test.ts` passes; tsc clean.
- [ ] DW-2.1 unload mid-import logs nothing and `run()` resolves
- [ ] DW-2.2 an ordinary script failure and an awake failure behave as before

## Phase 3 - Integrator: CHANGELOG and full gate
**File scope:** CHANGELOG.md
**AC:** AC-29
Add to `### Fixed` in `[Unreleased]`: `Application.dispose()` resets the layer collision matrix and the culling-owner registry; unloading a scenario while its scripts are still importing no longer logs "failed to load" per script or rejects `run()`. No rendered or measured number changes.
**Done when:** `npx vitest run` and `npm run typecheck` pass.
- [ ] DW-3.1 CHANGELOG entry present
- [ ] DW-3.2 full suite and typecheck green
