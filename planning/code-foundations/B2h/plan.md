# Plan: B2h — Hierarchy panel: keyboard, full context menu, Alt+Shift+N, double-click frames

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. The tree's key handler returns immediately when `PlayModeService.isPlaying()`; it calls `preventDefault` but never `stopPropagation` (scripts would lose the arrow keys in Play). Predecessor: EdInput. DW: in Play, with the tree focused, ArrowUp reaches a script.
> 2. Serial files also: C5d (`shortcuts.service.ts`, `settings-dialog.component.ts`, i18n) and EdInput Phase 2 (`shortcuts.service.ts`).
> 3. If the C4r9a check landed with `menu(page, "GameObject", "Create Empty")`, add no new GameObject menu-bar entries (that check is frozen).
> 4. Overview amendments of B2 apply.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 200 lines + check). **Base:** `origin/ms/2` with B2g. Read first: `code-foundations/B2/research.md` facts 6, 11, 15 and D10; constraints in
`code-foundations/B2/plan.md`.
---
## Context
**Problem:** no arrow keys; the menu lacks four entries; Alt+Shift+N makes a root; a double-click renames.
**Success:** as in Unity, with everything in fact 15 intact.

---
## Implementation Phases

### Phase 1: the panel
**Skills:** code-foundations:cc-control-flow-quality, code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/panels/hierarchy/hierarchy.component.ts, app/src/styles.css
**AC:** MS-3 (to be assigned): the arrow keys walk, open and close the tree while the Hierarchy has focus
**Risk:** normal

**Goal:** keys, focus, menu, double-click.

**Scope:**
- IN keys: `ul.tree` gets `tabindex="0"` and `keydown`: a `NavKey` without Ctrl/Meta/Alt/Shift → `navigate(rows, selection.selected(), key)`, then select or
  `setCollapsed`, `preventDefault`, `stopPropagation`. Events from an `INPUT` are ignored. Every other key bubbles to `ShortcutsService` unchanged.
  CSS `.tree:focus { outline: 0; }` and `.tree:focus-visible { box-shadow: inset 0 0 0 1px var(--accent); }`.
- IN double-click on a row (not on the caret): `selection.select(go)` and `CommandsService.frameSelection()`. Rename stays on F2 (inline) and in the menu (dialog).
- IN inline rename: `expandTo(go)`, then after render focus the input and select its text (the `autofocus` attribute does nothing once the tree has
  focus). Enter and Escape give the focus back to the tree; keys typed in the input never reach the tree handler.
- IN right-click on a row that is **in** the selection keeps the selection (today it collapses to one); Duplicate and Delete of the menu then act on the
  whole selection.
- IN row menu order: Cut, Copy, Paste, **Paste As Child** (Ctrl+Shift+V) | Rename, Duplicate, Delete | **Select Children** | **Create Empty Child**
  (Alt+Shift+N), **Create Empty Parent** (Ctrl+Shift+G), then `createMenu(target)`. The four new entries only with a target: the empty-space and `+` menus
  stay as they are. Select Children is disabled without children, Paste As Child with an empty clipboard.
- OUT: Shift+Arrow ranges, type-ahead.

**Edge cases:** no selection; the selected row filtered out by the search; F2 on an object under a collapsed parent; blur commits a rename exactly once; the menu
near the bottom edge (the 3D Object submenu must stay on screen at 900 px height).

**Done when:**
- [ ] DW-1.1: Down, Up, Left, Right, Home, End follow B2b's rules on a three-level tree; `W`, `F`, Del and Ctrl+D still work with the tree focused.
- [ ] DW-1.2: the row menu's labels read exactly the order above; "Create Empty" taken with `.last()` is still Create Empty.
- [ ] DW-1.3: a double-click frames (probe `pivot()` equals the object's position, tolerance 1e-2) and opens no rename input.
- [ ] DW-1.4 (dirty): F2, type with the keyboard, Escape → the old name; arrow keys inside the rename input do not change the selection.

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json && npx ng build --base-href /editor/`

### Phase 2: global shortcuts, menu bar, check
**Skills:** code-foundations:cc-control-flow-quality
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/shortcuts.service.ts, app/src/app/services/menu-model.service.ts, app/src/app/settings/settings-dialog.component.ts, app/e2e/checks/B2h.mjs
**AC:** MS-3 (to be assigned): Alt+Shift+N makes an empty child of the selected object
**Risk:** normal

**Goal:** the same commands from the keyboard and the menu bar.

**Scope:**
- IN `shortcuts.service.ts`: Alt+Shift+N → `createEmptyChild()`; Ctrl+Shift+G → `createEmptyParent()`; Ctrl+Shift+V → `pasteAsChild()` (Ctrl+V stays paste). Bring
  the comment about Alt+Shift+N up to date.
- IN `menu-model.service.ts`: Edit: Paste As Child after Paste, Select Children after Select All. GameObject: Create Empty Child and Create Empty Parent
  **first**, then `createMenu(null)`.
- IN Preferences key list: the `go.createEmpty` row becomes `go.createEmptyChild` (Alt+Shift+N); new rows `go.createEmptyParent` (Ctrl+Shift+G),
  `edit.pasteAsChild` (Ctrl+Shift+V), `sc.hierarchyNavigate` (`↑ ↓ ← →`).
- OUT: other shortcuts.

**Edge cases:** nothing selected (a root at the pivot, as today); a dialog open or a text field focused (stand down).

**Done when:**
- [ ] DW-2.1: Alt+Shift+N with a selection makes a child at local zero; without one, a root at the pivot; two quick presses with a selection are two undo steps.
- [ ] DW-2.2: Ctrl+Shift+G on two objects keeps both world positions (1e-3) and selects the new parent, which has the first one's index; one undo restores.
- [ ] DW-2.3: Paste As Child: last child, same world position. Select Children selects all descendants and adds no undo entry.
- [ ] DW-2.4 (dirty): Ctrl+Shift+G, Ctrl+Shift+V and Select Children with nothing selected or an empty clipboard do nothing and log nothing.
- [ ] DW-2.5: `B2h.mjs` covers DW-1.1–1.4 and 2.1–2.4. Must fail on base: DW-1.1, 1.2, 1.3, 2.1.
- [ ] DW-2.6: the frozen suite `npm run e2e` on the built bundle is as green as on the base (record both counts in the commit body).

**Done when (command):** `cd app && npx ng build --base-href /editor/ && ONLY=B2h npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100% of the behaviours above.
## Test Plan
- [ ] `B2h.mjs`; integration: DW-2.6, because Alt+Shift+N and the menus are used all over the frozen suite.
---
## Notes
- If the frozen suite needs a repeated Alt+Shift+N to give roots somewhere, stop and report "blocked: test guard" with the line; do not edit the suite.
