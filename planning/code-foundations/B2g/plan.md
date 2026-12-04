# Plan: B2g — Hierarchy panel: drag to make a child or to place between rows, with an insertion line

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Overview amendments of B2 apply.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 180 lines + check). **Base:** `origin/ms/2` with B2e and B2f. Read first: `code-foundations/B2/research.md` facts 3, 6, 15 and D11;
constraints in `code-foundations/B2/plan.md`.
---
## Context
**Problem:** a drop only makes a child, of one object. **Success:** above, into and below, for the whole selection, as one undo step.

---
## Implementation Phases

### Phase 1: drag
**Skills:** code-foundations:cc-control-flow-quality, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/panels/hierarchy/hierarchy.component.ts, app/src/styles.css
**AC:** MS-3 (to be assigned): a drop between two rows puts the dragged objects there, keeps their world pose, and is one undo step
**Risk:** normal

**Goal:** wire `dropZone`, `resolveDrop` and `HierarchyCommandsService.move`.

**Scope:**
- IN drag start: dragged = the selection when the row is selected, else that row alone (the selection does not change). `_dragSource` becomes
  `_dragged: readonly GameObject[]`, emptied on drop and end, and when one of them no longer `exists()`. `_isAncestorOf` is removed.
- IN drag over a row: zone from the pointer's y inside the row; always `into` while the search is not empty.
  `resolveDrop(inTreeOrder(topLevel(dragged)), row, zone, hasChildren && !collapsed, sceneTree)`; null → no `preventDefault`, no mark. The row gets class
  `drop-above`, `drop-target` (into, existing) or `drop-below`. CSS draws a 2px `var(--accent)` line at the top or bottom edge with `::after`, starting at
  the row's indent (`--indent` custom property on the `li`, the same value as `padding-left`).
- IN drop: `move`, `stopPropagation`. Drop on empty space or on the scene row → last root (`resolveDrop` with target null). Hovering `into` over a
  collapsed row for 700 ms opens it; the timer is cleared on leave, drop and end.
- OUT: drags from or to other panels (B4).

**Edge cases:** drop onto itself or a descendant; drop where it already is (no undo entry, stays "Saved"); parent + child selected; a multi-selection from
different parents; Escape during a drag; undo during a drag; drag in search mode; a rename input open (not draggable, as today).

**Done when:**
- [ ] DW-1.1: above, into and below on a first, middle and last child, and on roots, give the expected order.
- [ ] DW-1.2: the line shows on the right edge while dragging and is gone after drop, leave and Escape.
- [ ] DW-1.3: three selected objects land in tree order; one Ctrl+Z restores all three.
- [ ] DW-1.4: a child moved out of a rotated parent at (5,0,0) keeps its world position (tolerance 1e-3).
- [ ] DW-1.5 (dirty): a drop on a descendant and a drop in place change nothing: same order, "Saved", undo disabled.

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json && npx ng build --base-href /editor/`

### Phase 2: check
**Skills:** none -- one browser check file
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/e2e/checks/B2g.mjs
**AC:** MS-3 (to be assigned): the new order is in the saved scene file and in the reopened tree
**Risk:** normal

**Goal:** Phase 1 with `locator.dragTo(target, { targetPosition: { x: 80, y } })`, y from the row's real height (`boundingBox()`): 2 px from the top, the
middle, 2 px from the bottom; then save and reopen.

**Done when:**
- [ ] DW-2.1: DW-1.1, 1.3, 1.4 and 1.5; the order read from `app-hierarchy li .label` and, after Ctrl+S, from the scene JSON.
- [ ] DW-2.2: DW-1.2 with `mouse.down/move/up` steps and `getComputedStyle(row, '::after')`.
- [ ] DW-2.3: after closing and reopening the project the labels and indents are the same.

**Done when (command):** `cd app && ONLY=B2g npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100% of the behaviours above.
## Test Plan
- [ ] `B2g.mjs`. Must fail on base: drops above and below (the base makes a child), the multi-drag.
---
## Notes
- The browser's drag ghost is not asserted. Predecessors: B2e, B2f. Successor on the same files: B2h.
