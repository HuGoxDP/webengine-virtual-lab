# Plan: B2f — Hierarchy panel: expand/collapse, `t:` search, grey inactive rows, icon by main component

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. DW-2.4 relies on the rewritten B2d (flags survive undo).
> 2. Overview amendments of B2 apply.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 180 lines + check). **Base:** `origin/ms/2` with B2b and B2d. Read first: `code-foundations/B2/research.md` facts 6, 7, 15 and D4, D9;
constraints in `code-foundations/B2/plan.md`.
---
## Context
**Problem:** the tree is always open and shows only names. **Success:** the rows come from `tree-model.ts` and `HierarchyStateService`.
## Constraints
- A row's text stays exactly the name: no text node in carets or icons.

---
## Implementation Phases

### Phase 1: the rows
**Skills:** code-foundations:cc-routine-and-class-design, code-foundations:cc-refactoring-guidance
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/panels/hierarchy/hierarchy.component.ts, app/src/styles.css
**AC:** MS-3 (to be assigned): collapsing a row hides its children and it stays collapsed after undo, Play/Stop and reopening the project
**Risk:** normal

**Goal:** collapse, search, inactive, icons.

**Scope:**
- IN: `flat` becomes a `computed` over `flatten(...)` (reads `scene.revision()`, `state.revision()`, `filter()`). The adapter's `types` is
  `go.getAllComponents()` mapped through `TypeRegistry.getTypeName`, nulls dropped. `_walk` and `_iconFor` are removed. The row keeps `go`, `depth`,
  `name`, `hasChildren`, `icon` (`iconFor`) and adds `collapsed` and `inactive` (`!go.activeInHierarchy`).
- IN: the row caret is a click target (`stopPropagation`, no selection change): toggles `setCollapsed`; `Alt`+click recursive. Class `open` when
  expanded, CSS `.tree li .caret.open { transform: rotate(90deg); }`. A leaf's caret keeps class `empty` and does nothing.
- IN: `li` gets `[class.inactive]`, CSS `.tree li.inactive { color: var(--fg-3); }`, and `[attr.data-id]` = instance id.
- IN: an `effect` on `selection.selected()` calls `state.expandTo(go)` inside `untracked`, then after render `scrollIntoView({ block: 'nearest' })` on the row.
- IN: Shift+click uses `rangeOf` with an anchor **object**. The search box gets `[placeholder]` `hier.searchHint`; `Escape` in it clears it.
- OUT: drag, keyboard, menus, double-click (B2g, B2h), eye and pick (B2j), the dead "All ▾" label.

**Edge cases:** collapse while a child is selected (stays collapsed, selection kept); the anchor destroyed by an undo; a search that matches nothing; an
object with a missing script component; very long names.

**Done when:**
- [ ] DW-1.1: a caret click hides and shows the subtree; Alt+click on the root of a three-level tree collapses every level.
- [ ] DW-1.2: rows keep `padding-left` 22px + 14px per level; a child created under a collapsed parent is visible (the parent opens).
- [ ] DW-1.3: `t:Light` shows exactly the light rows, `cube` the names, `t:light key` both; clearing brings the tree back with its collapse state.
- [ ] DW-1.4: inactive objects and their children have class `inactive`; the icons are right on the **built** bundle too.
- [ ] DW-1.5: the status stays "Saved" after collapse, expand and search.

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json && npx ng build --base-href /editor/`

### Phase 2: check
**Skills:** none -- one browser check file
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/e2e/checks/B2f.mjs
**AC:** MS-3 (to be assigned): the collapse state is written to `.editor/hierarchy.json` of the project
**Risk:** normal

**Goal:** Phase 1 and the state's life through every rebuild.

**Done when:**
- [ ] DW-2.1: a seeded tree of 8 objects in 3 levels (two siblings with one name, one inactive, one light): DW-1.1–1.3 and 1.5.
- [ ] DW-2.2: collapse the second of the two same-named objects, then (a) Alt+Shift+N and Ctrl+Z, (b) Play and Stop, (c) Ctrl+S, close, reopen: that
  one, and only that one, is collapsed each time.
- [ ] DW-2.3: the file holds exactly that key under `assets/scenes/main.scene.json`.
- [ ] DW-2.4 (dirty): delete a collapsed object, Ctrl+Z → collapsed again; a file with a key that no longer exists opens cleanly.
- [ ] DW-2.5: selecting an object from a search and clearing the search shows its row with every ancestor open.

**Done when (command):** `cd app && ONLY=B2f npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100% of the behaviours above.
## Test Plan
- [ ] `B2f.mjs`. Must fail on base: DW-2.1 (caret), DW-2.2, DW-2.3. For the icons run the check once against the served production build.
---
## Notes
- Serial on `hierarchy.component.ts` and `styles.css`: B2f → B2g → B2h → B2j. Runs beside B2e and B2i.
