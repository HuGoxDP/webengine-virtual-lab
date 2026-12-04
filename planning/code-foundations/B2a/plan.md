# Plan: B2a — engine E7 hardening: a cycle is refused, a component reorder is loop-safe
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** XS (≈ 15 non-test lines). **Base:** `origin/ms/2` `db8aa0f`. Research: `code-foundations/B2/research.md` facts 1, 3, 4 (read first).
---
## Context
**Problem:** `setParent` to a descendant loses both objects from the scene and throws a stack overflow. `setComponentIndex` during `update`
skips one component and runs another twice. **Success:** the first is refused with an error and no change; the second takes effect next frame.
## Constraints
- `tests/SiblingOrder.test.ts` unchanged and green. No public API change. The editor does not depend on this row.

---
## Implementation Phases

### Phase 1: The two guards
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/Transform.ts, src/engine/core/GameObject.ts, tests/ReparentCycle.test.ts, tests/ComponentOrderDuringUpdate.test.ts
**AC:** MS-3 (to be assigned): parenting an object to itself or to its own descendant changes nothing and logs one error
**Risk:** normal

**Goal:** the hierarchy can never become a cycle; a reorder never disturbs a running loop.

**Scope:**
- IN: `Transform.setParent`, directly after `if (this._parent === newParent) return;`: when `newParent !== null && newParent.isChildOf(this)`,
  `console.error` and return. Text: `[Transform.setParent] "<name>" cannot be a child of "<parent name>": it is the object itself or one of its descendants.`
- IN: `GameObject.setComponentIndex`: take `this._components.slice()`, splice the copy twice, assign it to `this._components` (the rule of
  `_detachComponent`), one comment. JSDoc of both methods gets one sentence.
- OUT: `_moveRoot`, `setSiblingIndex`, `addComponent`, the update loops.

**Edge cases:** self; child; grandchild; the `parent =` setter; inactive objects; a legal move of the same pair afterwards; a component already
at the requested place (no new array); reorder in `fixedUpdate` and `lateUpdate`.

**Done when:**
- [ ] DW-1.1: with p > c > g, `p.setParent(g)`, `p.setParent(c)`, `p.setParent(p)` and `p.parent = g` each log exactly one `console.error`, do
  not throw, and leave `parent`, `childCount`, the root list and world positions unchanged.
- [ ] DW-1.2: afterwards `g.setParent(null)` and then `p.setParent(g)` work.
- [ ] DW-1.3: components A, B, C; A's `update` calls `setComponentIndex(this, 99)` once: frame 1 runs A, B, C; frame 2 runs B, C, A. The same for
  `fixedUpdate` and `lateUpdate`.
- [ ] DW-1.4 (dirty): `setComponentIndex` of another object's component still returns `false` and `_components` is the same array.

**Done when (command):** `npx vitest run tests/ReparentCycle.test.ts tests/ComponentOrderDuringUpdate.test.ts tests/SiblingOrder.test.ts && npm run typecheck`

### Phase 2: CHANGELOG and full checks (integrator)
**Skills:** none -- release-note text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** MS-3 (to be assigned): the release notes name both fixes
**Risk:** normal

**Goal:** `[Unreleased]` *Fixed* has one bullet per fix. No measured number moves.

**Done when:**
- [ ] DW-2.1: two bullets under `[Unreleased]` → *Fixed*; nothing else in the file changes.

**Done when (command):** `npm run typecheck && npx vitest run && npm run build`

---
## Test Coverage
**Level:** 100%
## Test Plan
- [ ] DW-1.1 and 1.2 in `ReparentCycle.test.ts`; DW-1.3 and 1.4 in `ComponentOrderDuringUpdate.test.ts`, driven through
  `SceneManager.activeScene._update()`, `_fixedUpdate()`, `_lateUpdate()` (by cast).
- [ ] Must fail on the base: DW-1.1, DW-1.3.
---
## Notes
- On the base DW-1.1 leaves a cycle and some getters (`lossyScale`, `root`) may then never return: after the call assert on `parent`,
  `childCount` and the root list **before** reading any world value, and give each test a 5 s timeout.
- CHANGELOG is shared with the other engine rows: on a conflict keep both bullets.
