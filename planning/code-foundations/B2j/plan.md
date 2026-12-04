# Plan: B2j — Hierarchy panel: the eye and the pick button

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. DW-1.3 and DW-1.5 rely on the rewritten B2d; DW-1.5 also after a save and reopen.
> 2. `failNextWrite` fails once: arm it immediately before the toggle.
> 3. Overview amendments of B2 apply.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (≈ 90 lines + check). **Base:** `origin/ms/2` with B2h and B2i. Read first: `code-foundations/B2/research.md` fact 15 and D5, D6; constraints in
`code-foundations/B2/plan.md`.
---
## Context
**Problem:** B2i's effects have no switch. **Success:** two buttons per row, without moving the pinned row layout.

---
## Implementation Phases

### Phase 1: the buttons and the check
**Skills:** code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/panels/hierarchy/hierarchy.component.ts, app/src/app/icon.component.ts, app/src/styles.css, app/e2e/checks/B2j.mjs
**AC:** MS-3 (to be assigned): clicking a row's eye hides the object in the Scene view only, and the state survives reopening
**Risk:** normal

**Goal:** eye and pick per row.

**Scope:**
- IN icons: `eye-off` and `hand-off` (the existing `eye` and `hand` paths plus the stroke `M3 3l18 18`).
- IN row: after the label `<button class="row-eye">` and `<button class="row-pick">`, `tabindex="-1"`, no text, absolutely placed at `right: 22px` and
  `right: 4px`, 16 × 16; titles `hier.hide`/`hier.show` and `hier.lockPick`/`hier.unlockPick`; icons `eye`/`eye-off` and `hand`/`hand-off`. Visible on row
  hover, and always with class `on` (own flag) or `inherited` (an ancestor's flag, half opacity). `click` and `dblclick` stop propagation, do not change the
  selection and toggle the row's **own** flag. A row with `isHiddenInScene` gets class `scene-hidden` (label opacity 0.5). The label gets `padding-right: 40px`.
- OUT: solo mode, per-child override (D6), the scene row, rows being renamed (no buttons).

**Edge cases:** toggling a child whose parent is hidden (its own flag changes, it stays hidden); search rows; a drag that starts on a button (the buttons carry
`draggable="false"`); the menu on right-click of a button (the row's menu).

**Done when:**
- [ ] DW-1.1: eye click: the cube disappears (`pixelStats`), the status stays "Saved", undo stays disabled, the selection is unchanged; a second click brings it back.
- [ ] DW-1.2: pick click: a click in the Scene view no longer selects the object, a click on its row does.
- [ ] DW-1.3: hide a parent: the child row has `inherited`; both flags survive Ctrl+Z of another edit, Play/Stop, and close + reopen.
- [ ] DW-1.4: the saved scene file is byte-equal before and after toggling both.
- [ ] DW-1.5 (dirty): delete a hidden object and create a new one with the same name: the new one is visible. A failing write of `hierarchy.json`
  (`failNextWrite`) leaves the state, shows no dialog and logs one warning.
- [ ] DW-1.6: `padding-left` and label texts of the rows are unchanged.

**Done when (command):** `cd app && npx ng build --base-href /editor/ && ONLY=B2j npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100% of the behaviours above.
## Test Plan
- [ ] `B2j.mjs`. Must fail on base: DW-1.1, 1.2, 1.3.
---
## Notes
- Last row of the stage that edits the panel. `icon.component.ts` is shared with any row that adds an icon (keep both).
- In the `failNextWrite` leg assert the one warning instead of `noErrors`.
