# ED1 research: engine review debt (Claude review 2026-11-30)

**Summary:** four small engine defects and one misplaced CHANGELOG bullet, all re-verified present.
**Date:** 2026-11-30. **Status:** confirmed. **Base:** WebEngineTS `db8aa0f`.

1. `Scenario.run()` (core/scenario/Scenario.ts:528) awaits `_importRemainingScripts` (L1092-1108) then `_systemInit` with no check that the scenario was unloaded meanwhile. `unload()` (L767) sets state Unloaded; if it happens during the import loop, each remaining import logs "Script ... failed to load" misleadingly, `_entryPoint` is null so `_systemInit` throws a TypeError, and the catch path may unload a second time. Concurrency: risk.
2. `Physics._reset()` (physics/Physics.ts:450) clears colliders, pairs and the world but not `LayerCollisionMatrix`, which has `reset()` (LayerCollisionMatrix.ts:99). Layer ignores leak into the next scenario in a reused realm.
3. `Texture2D.readPixels` (core/graphics/Texture2D.ts:411) clips a negative `source.x/y` (L430-431) but the destination does not advance by the clipped amount, while a negative destination does (L437-438). Pixels land shifted.
4. `CHANGELOG.md:168` (G5a bullet, Physics reset on dispose) sits under released `[0.3.0]` (L139), but the fix commit `0efd6ad` is on ms/2. Verified: `git merge-base --is-ancestor 0efd6ad v0.3.0` is false, so the bullet is misplaced; move it to `[Unreleased]` *Fixed*.
5. C2r comment is a separate row.

Decisions: D1 one row, four tiny fixes in order 2,3,4,1 (rejected: four rows). D2 item 1 fixed by a generation check after each await (rejected: locking unload).
