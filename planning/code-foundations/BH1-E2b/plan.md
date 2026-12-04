# BH1-E2b plan: lookRotation, deltaAngle, smoothDamp, dirty ancestors, setParent cycle, euler range

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. Spec: `.workers/milestones/MS-3/spec.md` AC-9, AC-10, AC-11. Research: research.md.
Rule: no existing test is edited, except (only if one exists) an assertion pinning eulerAngles in (-180,180] (spec "Test edits"): name the file and assertion in the review note so the merge gets `WE_OWNER_OVERRIDE`.

## Phase 1 - Mathf and Quaternion.lookRotation
**File scope:** WebEngineTS: src/engine/core/math/Mathf.ts, src/engine/core/math/Quaternion.ts, tests/MathParityBH1.test.ts (new)
**AC:** AC-9. **Risk:** normal
Steps:
- `Quaternion.lookRotation` (line ~187): `const altUp = Math.abs(fy_temp) < 0.9 ? Vector3.up : Vector3.right;`. If `rMag` is still < EPSILON after the fallback, write identity into `result` and return.
- `Mathf.deltaAngle`: `let d = ((target - current) % 360 + 360) % 360; if (d > 180) d -= 360; return d;`. Doc line already says (-180, 180].
- `Mathf.smoothDamp`: `return [output, newVelocity];`; delete `_smoothDampResult` (line 156).
New test cases: lookRotation of (0,0.5,0), (0,0.01,0), (0,-3,0), (0,1,0) gives finite components with norm 1 (1e-6); (0,0,1) still gives identity. deltaAngle(0,180)=180, (0,-180)=180, (350,10)=20, (10,350)=-20, (0,90)=90. moveTowardsAngle(0,180,10)=10. Two smoothDamp results held at once differ, and the first keeps its values after the second call.
**Done when:** `npx vitest run tests/MathParityBH1.test.ts tests/Mathf.test.ts tests/MathfRounding.test.ts` passes.
- [ ] DW-1.1 lookRotation parallel to up is finite for any length
- [ ] DW-1.2 deltaAngle +-180 gives +180, other values unchanged
- [ ] DW-1.3 smoothDamp results are independent
- [ ] DW-1.4 existing Mathf tests untouched and green

## Phase 2 - euler range [0,360) (after phase 1: same file Quaternion.ts)
**File scope:** WebEngineTS: src/engine/core/math/Quaternion.ts, tests/EulerAnglesRange.test.ts (new)
**AC:** AC-11. **Risk:** normal
Steps: in the `eulerAngles` getter (not `toEuler`) take `toEuler()` and set each component to `((c % 360) + 360) % 360`. Setter untouched. One-line doc: "each angle in [0, 360), as in Unity". Then `rg "eulerAngles" tests`: if an existing assertion pins a negative value, flip only that assertion and list it.
New test cases: `Quaternion.euler(-30,20,10).eulerAngles` = (330,20,10) (1e-3); `euler(0,270,0)` y = 270; `euler(0,0,0)` reads (0,0,0) with no 360 (check `Object.is(x, 0)` is not required, just `< 1e-9` and `< 360`); `transform.eulerAngles` and `localEulerAngles` give the same; setter round trip: set `(-30,20,10)`, read `(330,20,10)`, and the rotation is unchanged (|dot| ~ 1).
**Done when:** `npx vitest run tests/EulerAnglesRange.test.ts tests/TransformHierarchy.test.ts` passes.
- [ ] DW-2.1 Quaternion, Transform.eulerAngles, localEulerAngles all in [0,360)
- [ ] DW-2.2 setter accepts any range, rotation unchanged (U-2)
- [ ] DW-2.3 any edited existing assertion is listed in the review note

## Phase 3 - Transform: dirty ancestors and setParent cycles
**File scope:** WebEngineTS: src/engine/core/Transform.ts, tests/TransformDirtyAncestors.test.ts (new)
**AC:** AC-10. **Risk:** normal
Steps:
- `_ensureWorldMatrix()`: first line `if (_dirtyTransformsEnabled) for (let p = this._parent; p; p = p._parent) if (p._dirty) p._syncToThree();`; keep the own flush.
- `setParent`: after `if (this._parent === newParent) return;` add `for (let a: Transform | null = newParent; a; a = a._parent) if (a === this) { console.error("[Transform] A Transform cannot be its own parent or the child of its descendant."); return; }`.
New test cases (dirty mode via `Transform._setDirtyTransformsEnabled(true)`, reset in afterEach): parent `localPosition=(5,0,0)`, then `child.transform.position.x` is 5; a grandchild too; a world write `child.transform.position = (7,0,0)` after the parent moved gives child local x = 2; still right after `_syncAllDirty`. Cycle: `t.setParent(t)` and `parent.setParent(child)`: no throw, the `console.error` spy called once each, parent links unchanged. Non-dirty mode reads unchanged.
**Done when:** `npx vitest run tests/TransformDirtyAncestors.test.ts tests/TransformHierarchy.test.ts` passes, and `npx vitest run` shows no new failure in tests that mention `dirtyTransformsEnabled`.
- [ ] DW-3.1 child world pose right after a parent move in dirty mode
- [ ] DW-3.2 world write on the child is relative to the moved parent
- [ ] DW-3.3 setParent(self/descendant): no change, no throw, one console.error
- [ ] DW-3.4 non-dirty reads and writes unchanged (U-2)

## Phase 4 - Integrator
CHANGELOG (engine `CHANGELOG.md`, newest section). *Changed*: "`eulerAngles` and `localEulerAngles` return each angle in [0, 360), as Unity does (`euler(-30,20,10)` reads `(330,20,10)`); `Mathf.deltaAngle` returns +180 for a half turn." *Fixed*: lookRotation NaN, smoothDamp aliasing, dirty-mode ancestors, setParent cycles. Full gate: `npm run typecheck && npx vitest run`.
- [ ] DW-4.1 CHANGELOG entries
- [ ] DW-4.2 full gate green

**Parallelism:** phases 1 and 3 in parallel (Mathf.ts/Quaternion.ts vs Transform.ts); phase 2 after phase 1 (shares Quaternion.ts). **Hub files:** Transform.ts (other MS-3 engine rows may touch it: check at merge), CHANGELOG.md (every row).
