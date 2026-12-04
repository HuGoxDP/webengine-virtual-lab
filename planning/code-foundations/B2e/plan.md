# Plan: B2e — Hierarchy commands: move, empty child and parent, paste as child, correct duplicate and paste

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. `createEmptyChild`, `createEmptyParent` and `pasteAsChild` call `scene.notify()` after the last reparent, else the row shows twice.
> 2. Overview amendments of B2 apply (order, `.scene-root` click, MSYS_NO_PATHCONV).

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 230 lines + check). **Base:** `origin/ms/2` with B2c and B2d. Read first: `code-foundations/B2/research.md` facts 9–11, 15 and D8, D10,
D11; constraints in `code-foundations/B2/plan.md`.
---
## Context
**Problem:** no command moves objects between rows, wraps them in an empty parent or pastes as a child; duplicate and paste of a child put it in the
wrong place and treat a parent + child selection wrongly. **Success:** the commands below, shared by panel, menus and keyboard.
## Constraints
- The name suffix " (Clone)" stays. `createEmpty` stays.

---
## Implementation Phases

### Phase 1: correct duplicate, delete, copy, paste
**Skills:** code-foundations:cc-refactoring-guidance, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/commands.service.ts, app/src/app/services/clipboard.service.ts
**AC:** MS-3 (to be assigned): Ctrl+D on a child of a moved parent makes a copy at the same place, right after the original
**Risk:** normal

**Goal:** D8, with top-level targets.

**Scope:**
- IN: exported const `sceneTree: DropAdapter<GameObject>` in `clipboard.service.ts` (`parent`: `go.transform.parent?.gameObject ?? null`;
  `children(null)`: the active scene's roots; otherwise the transform's children).
- IN: `duplicate`, `deleteObjects`, `copy` and `cut` act on `inTreeOrder(topLevel(targets, sceneTree), sceneTree)`; `deleteObjects` skips `!exists()`.
- IN `duplicate`: after the deserialize `copy.transform.setParent(parent, false)` and `setSiblingIndex(original's index + 1)`, the index read at that moment.
- IN `ClipboardService.copy` also stores world position, world rotation and `lossyScale` of each root (plain numbers).
  `ClipboardService.paste(parent: GameObject | null = null, index?: number): GameObject[]`: deserialize, set the world pose and scale while still a root,
  `setParent(parent.transform, true)` when there is a parent, then `setSiblingIndex(index + i)` when an index is given.
- IN `CommandsService.paste()`: parent and index from the active object (its parent, its index + 1); no active object → roots, last.
- IN `createMenu`: the Create Empty entry loses `shortcut: 'Alt+Shift+N'` (B2h gives it to Create Empty Child). The records of duplicate, delete and
  paste pass `{ coalesce: false }`.
- OUT: assets, the Inspector.

**Edge cases:** parent and child both selected; the copied original deleted before the paste; scaled and rotated parent; empty clipboard; nothing selected.

**Produces:** `sceneTree`; `ClipboardService.paste(parent, index)`.

**Done when:**
- [ ] DW-1.1: parent at x = 5, child at local x = 1: the duplicate has world x 6, local x 1 and the next sibling index.
- [ ] DW-1.2: parent + child selected: Ctrl+D adds exactly one subtree; Del removes it once; one Ctrl+Z restores it.
- [ ] DW-1.3: copy the child, select another object, paste: same world position, sibling right after the selected one. Nothing selected → last root,
  same world position.
- [ ] DW-1.4 (dirty): cut, paste with nothing selected, Ctrl+Z twice → the starting tree; Ctrl+V with an empty clipboard → undo stays disabled.

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json`

### Phase 2: `HierarchyCommandsService` and the check
**Skills:** code-foundations:aposd-designing-deep-modules
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/hierarchy-commands.service.ts, app/e2e/checks/B2e.mjs
**AC:** MS-3 (to be assigned): duplicating or deleting a parent together with its child handles the subtree once
**Risk:** normal

**Goal:** the structure commands the panel, the menus and the keyboard share.

**Produces:**
```ts
@Injectable({ providedIn: 'root' }) export class HierarchyCommandsService {
    move(dragged: readonly GameObject[], drop: DropTarget<GameObject>): boolean;   // false: nothing changed, no undo entry
    createEmptyChild(): void; createEmptyParent(): void; pasteAsChild(): void; selectChildren(): void;
}
```

**Scope:**
- IN `move`: list = `inTreeOrder(topLevel(dragged that exist()))`; `finalOrder` null → false. Else one record `Move` (`coalesce: false`):
  `setParent(parent, true)` for those with another parent, then `setSiblingIndex(i)` over the final list, i ascending; `state.setCollapsed(parent, false)`
  when there is a parent; `scene.notify()`. Selection unchanged. It refuses (false) a drop parent that `isSelfOrAncestor` finds inside a dragged object.
- IN `createEmptyChild`: child named `go.newName` at the active object's local zero, identity, unit scale (`setParent(p, false)`), selected; without an
  active object `CommandsService.createEmpty()`.
- IN `createEmptyParent`: top-level selection in tree order; a new object named `go.newName` at the mean of their world positions, identity rotation, unit
  world scale, with the parent and sibling index of the **first**; each selected `setParent(new, true)`; the new object is selected; one record. Empty
  selection → nothing.
- IN `pasteAsChild`: `clipboard.paste(active)` in one record, the pasted objects selected; nothing without an active object or content.
  `selectChildren`: every descendant of the selection joins it; no undo entry.
- OUT: UI.

**Edge cases:** move of parent + child; a drop into a collapsed parent; a selection across parents; objects destroyed between press and release.

**Done when:**
- [ ] DW-2.1: typed as above; every record passes `{ coalesce: false }`.
- [ ] DW-2.2: `B2e.mjs` drives what today's UI reaches: DW-1.1–1.4 (positions by the probe's `transformOf`, order by the saved scene JSON).
- [ ] DW-2.3: the checks C4r9 and C4r15 still pass.

**Done when (command):** `cd app && npx ng build --base-href /editor/ && ONLY=B2e npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100%: Phase 1 in `B2e.mjs`; Phase 2's `move` in B2g, the other commands in B2h.
## Test Plan
- [ ] `B2e.mjs` (seeded scene). Must fail on base: DW-1.1, 1.2, 1.3.
---
## Notes
- `commands.service.ts` is serial: B2d → B2e; C4r9a edits it too. Runs beside B2f and B2i (no shared file).
