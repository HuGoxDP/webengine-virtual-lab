# BH1-DE1 research: reset layer state on dispose, quiet unload during script import

Base: WebEngineTS 7227c05. DEBT D-20261125T2135Z-53, D-20261201T0915Z-80, D-20261130T1030Z-62. Spec: AC-29.

## Root causes
- -53: `Application.dispose()` (Application.ts:721-790) resets Time, Physics, Input and others but not `LayerCollisionMatrix` (physics/LayerCollisionMatrix.ts, static `_masks`, `reset()` at line 99 which also fires `_onChanged` -> `Physics._refreshLayerFilters`). A scenario that called `ignoreLayerCollision` leaks it into the next one in a reused realm.
- -80: `LayerCulling._owners` (rendering/LayerCulling.ts:40, `private static readonly` Set) has no reset. An owner that skipped `super.onDestroy` (the documented case at LayerCulling.ts:~75) stays tracked across Applications, and `_hidden` could keep a stale mark.
- -62: `Scenario._importRemainingScripts` (Scenario.ts:1096-1110) iterates a copied `paths` array and reads `this._scriptBlobUrlMap.get(path)!`. `unload()` clears the map (line 809), so a pending iteration gets `undefined`, `import(undefined)` throws, and the catch logs `Script "x" failed to load` once per remaining path. `run()` (528-615) then continues: `this._entryPoint` is null after unload, `_systemInit` throws a TypeError, the catch logs "Failed to run", calls `unload()` again, sets state `Error` and rethrows, so `run()` rejects for a scenario the host unloaded on purpose. The same hole exists after every `await` in `run()` (prelink, preload, entry load, init, entry scene).

## Chosen fix
1. `LayerCulling._reset()` (internal static): `_owners.clear(); _hidden.length = 0;`. In `dispose()` call `LayerCollisionMatrix.reset()` and `LayerCulling._reset()` just before `Physics._reset()` (the matrix reset walks live colliders through the change handler, so it runs while the world still exists).
2. Scenario: a private `_aborted(): boolean` = `this._loadState !== ScenarioLoadState.Running`. In `_importRemainingScripts` check it at the top of each iteration (return), read the blob URL without `!` and skip when missing, and suppress the catch's log when aborted. In `run()` return silently after each await when aborted, and start the catch with `if (this._loadState === ScenarioLoadState.Unloaded) return;` (unloaded on purpose: nothing left to clean, no log, no rethrow).

## Rejected
- Snapshotting URLs before the loop: the module would still import after unload revoked it, and `awake` would still run.
- AbortController plumbing through every step: no step is cancellable; the state check is enough.
- Resetting the matrix in `Physics._reset()`: `Physics._reset` is also used by scene-level resets where a script-set matrix must survive.

## Unity reference
Unity's layer matrix is project settings that a play session starts from; leaving play restores it.

## Risks to unchanged behaviour
- A real script error still logs once and rejects `run()`: the abort check is on state, which is `Running` during an ordinary failure.
- `LayerCollisionMatrix.reset()` inside `dispose()` fires the handler: `Physics._colliders` is empty after unload, so it is a no-op for bodies.
- Hub file: `src/engine/core/scenario/Scenario.ts` is also edited by BH1-E6 (async awake, pre-linker, serializer). Different methods (`run` body overlaps: E6 changes the awake/start ordering around `_systemInit`). Run DE1 after E6 or rebase; keep the DE1 edits to the guards. `Application.ts` is also edited by BH1-E1a (loop) and BH1-DE2 (`_render`): DE1 only touches `dispose()`. `CHANGELOG.md` shared by all rows.
