# BH1-E2b research: math, transform graph, euler range

Findings: E2-transform-math-r1-2 (lookRotation), r1-3 (dirty ancestors), r1-4 (setParent cycle), r1-5 (deltaAngle), r1-6 (smoothDamp alias), r1-7 (euler range). AC-9, AC-10, AC-11. Base 7227c05 (r1-0/r1-1 already fixed there).

## Root causes
- lookRotation, Quaternion.ts:187: the fallback tests the unnormalised `forward.y` (`Math.abs(forward.y) < 0.9`). A short forward (0,0.5,0) picks `Vector3.up`, the cross is 0, rMag 0, NaN. Use the normalised `fy_temp`.
- deltaAngle, Mathf.ts:260: `((t-c)%360+540)%360-180` is [-180,180). Unity: repeat(t-c,360), subtract 360 above 180, so +-180 gives +180. moveTowardsAngle uses deltaAngle and follows.
- smoothDamp, Mathf.ts:156/225: returns one static `_smoothDampResult` array. Return a fresh `[output, newVelocity]`. smoothDampAngle forwards it. Vector2/Vector3.smoothDamp do not use it.
- Dirty ancestors, Transform.ts:214: `_ensureWorldMatrix` flushes only `this`, then `updateWorldMatrix(true,false)` recomputes ancestors from their Object3D TRS, stale while an ancestor is `_dirty`. World setters read the parent through `_engineWorldMatrix` (same call), so a world write is wrong too. Fix: when `_dirtyTransformsEnabled`, flush dirty ancestors first (walk `_parent`, `_syncToThree()` where `_dirty`). They stay in the dirty set; `_syncAllDirty` re-copies harmlessly.
- setParent cycle, Transform.ts:359: no guard. After the `_parent === newParent` early return: if `newParent` is `this` or has `this` among its ancestors, one `console.error` and return.
- eulerAngles, Quaternion.ts:661 (`toEuler` gives (-180,180]): normalise only in the `eulerAngles` getter, `((v % 360) + 360) % 360` per component (the outer `% 360` turns 360 into 0). `toEuler()` stays. Transform.eulerAngles and localEulerAngles read `Quaternion.eulerAngles` and follow. The setter accepts any range (U-2).

## Rejected
- Changing `toEuler` itself: public, may be relied on for signed angles.
- Flushing all transforms in `_ensureWorldMatrix`: only the ancestor chain matters.
- Throwing on a cycle: the AC says one console.error, no throw.

## Unity
`Mathf.DeltaAngle(0,180)` is 180; `eulerAngles` is in [0,360); `SetParent` onto itself or a descendant logs an error and does nothing.

## Risks
- U-2: only the getter's sign convention changes. The one existing euler assertion, tests/TransformHierarchy.test.ts:59 (y=30), is unaffected. Run `rg "eulerAngles" tests` anyway; flip an assertion only if it pins (-180,180] (allowed test edit; name file and assertion in the review note).
- The ancestor walk runs only in dirty mode.
