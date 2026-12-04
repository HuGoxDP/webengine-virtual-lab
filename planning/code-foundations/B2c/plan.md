# Plan: B2c — Hierarchy: the pure drop and selection maths
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 3
**Check-ins:** quiet
**Size:** S (≈ 110 lines + tests). **Base:** `origin/ms/2` `14e00ec`. Read first: `code-foundations/B2/research.md` facts 3, 6, 10, 14;
constraints in `code-foundations/B2/plan.md`.
---
## Context
**Problem:** dropping between rows needs index arithmetic that is easy to get wrong when several objects move at once.
**Success:** pure functions, tested over all cases.
## Constraints
- No engine import, no Angular import, no import of `tree-model.ts`.

---
## Implementation Phases

### Phase 1: `tree-drop.ts`
**Skills:** code-foundations:cc-routine-and-class-design, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/hierarchy/tree-drop.ts, app/e2e/lib/hierarchy-tree-drop.test.mjs
**AC:** MS-3 (to be assigned): dropping a multi-selection between two rows puts it there, in tree order
**Risk:** normal

**Goal:** from a pointer position to the final child order.

**Produces:**
```ts
export interface DropAdapter<T> { parent(n: T): T | null; children(parent: T | null): readonly T[]; }  // null: the scene roots
export type DropZone = 'above' | 'into' | 'below';
export interface DropTarget<T> { parent: T | null; index: number; }
export function dropZone(offsetY: number, height: number): DropZone;
export function isSelfOrAncestor<T>(ancestor: T, node: T, a: DropAdapter<T>): boolean;
export function topLevel<T>(nodes: readonly T[], a: DropAdapter<T>): T[];
export function inTreeOrder<T>(nodes: readonly T[], a: DropAdapter<T>): T[];
export function resolveDrop<T>(dragged: readonly T[], target: T | null, zone: DropZone, expanded: boolean, a: DropAdapter<T>): DropTarget<T> | null;
export function finalOrder<T>(dragged: readonly T[], drop: DropTarget<T>, a: DropAdapter<T>): T[] | null;
```

**Scope:**
- IN `dropZone`: `offsetY < height * 0.25` → above, `> height * 0.75` → below, else into.
- IN `topLevel`: drops duplicates and every node with an ancestor in the list; input order kept. `inTreeOrder`: the same nodes depth-first.
- IN `resolveDrop`: target null → `{ null, root count }`. `into` → `{ target, its children count }`. `above` → `{ parent(target), index of target }`.
  `below` → `{ target, 0 }` when `expanded` and the target has children, else `{ parent(target), index + 1 }`. Returns null when `dragged` is
  empty or the resulting parent is one of `dragged` or lies under one.
- IN `finalOrder`: the children of `drop.parent` without `dragged`, with `dragged` inserted (in the given order) at `drop.index` minus the number
  of dragged nodes standing before that index, clamped to the list. Null when nothing would change (each dragged node already has that
  parent and the order is equal).
- OUT: engine calls. B2e applies the result: reparent, then `setSiblingIndex(i)` over the whole list, i ascending.

**Edge cases:** first and last row; moving down inside the same parent; contiguous and scattered multi-selection; an index past the end; the target
among the dragged; a deep tree (no recursion).

**Done when:**
- [ ] DW-1.1: `dropZone` at 0, 4.9, 5, 15, 15.1 and 20 of height 20 → above, above, into, into, below, below.
- [ ] DW-1.2: `topLevel`, `inTreeOrder`, `isSelfOrAncestor` (true for the node itself).
- [ ] DW-1.3: `resolveDrop`: each zone on a first, middle and last child, on a root, on an expanded and a collapsed parent, on empty space.
- [ ] DW-1.4: `finalOrder` for children `abcde`: b below d → `acdbe`; d above b → `adbce`; a and c below d → `bdace`; c into its own parent →
  `abdec`; b below a → null.
- [ ] DW-1.5 (dirty): a drop onto itself (into), onto a child and onto a grandchild → null; empty `dragged` → null.
- [ ] DW-1.6: property test, 500 seeded random trees of ≤ 20 nodes (a small local LCG, no `Math.random`): applying `finalOrder` to a model never
  loses or repeats a node and never makes a cycle.

**Done when (command):** `cd app && node --test e2e/lib/hierarchy-tree-drop.test.mjs && npx tsc --noEmit -p tsconfig.app.json`

---
## Test Coverage
**Level:** 100% of `tree-drop.ts`
## Test Plan
- [ ] DW-1.1–1.6 in the new test file (imports `../../src/app/hierarchy/tree-drop.ts`). Fails on base: the module is missing.
---
## Notes
- The editor's own cycle guard is `resolveDrop`: the tarball's `setParent` has none (fact 3). No file is shared with another row.
