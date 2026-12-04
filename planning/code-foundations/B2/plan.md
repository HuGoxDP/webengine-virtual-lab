# Plan: B2 — editor stage 7, Hierarchy: overview of rows B2a…B2k (B2 itself is never claimed; it closes with B2k)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Order, replaces 'C4r9a either order': C4r9a, then B2d. `commands.service.ts`: C4r9a, C4r11 Phases 2 and 4, C4r17 Phase 4, B2d, B2e. `shortcuts.service.ts`: EdInput, then C5d and B2h one after the other. `scene.service.ts` is not touched by C4r10.
> 2. Checks of B2d–B2g click `.scene-root` before every Alt+Shift+N (after B2h the shortcut makes a child of the selection, and those checks are frozen by then).
> 3. Every `npx ng build --base-href /editor/` is prefixed with `MSYS_NO_PATHCONV=1` (Git Bash rewrites the path otherwise).
> 4. Every new check clicks `.ctx-item` hasText `Create Empty` with `.last()`, never `menu(page, "GameObject", "Create Empty")` (B2h adds similar items).

**Created:** 2026-11-30
**Status:** draft (not reviewed; workers do not build it)
**Complexity:** complex
**Review cadence:** 2
**Check-ins:** quiet
**Size:** 11 rows, each ≤ ~300 changed lines. **Base:** `origin/ms/2` (WebEngineTS `db8aa0f`, WebEngineTSEditor `14e00ec`).
---
## Context
**Problem:** the panel shows a tree but cannot reorder, collapse, navigate or filter it as Unity does.
**Success:** a 30-object tree is rebuilt by drag and keyboard and the order survives save → reopen (B2k). Facts and decisions:
`code-foundations/B2/research.md`. **Every builder reads it first.**

## Rows
| Row | What | Repo | Depends | Product files |
|---|---|---|---|---|
| B2a | Engine: cycle refused, `setComponentIndex` safe in a loop | E | none | Transform.ts, GameObject.ts, CHANGELOG.md |
| B2b | Pure tree model + stage-7 strings | Ed | none | hierarchy/tree-model.ts, i18n/en.ts, i18n/uk.ts |
| B2c | Pure drop and selection maths | Ed | none | hierarchy/tree-drop.ts |
| B2d | View state, `.editor/hierarchy.json` | Ed | none | hierarchy/view-state.ts, hierarchy-state.service.ts, scene.service.ts, commands.service.ts |
| B2e | Commands: move, empty child/parent, paste, duplicate | Ed | B2c, B2d | hierarchy-commands.service.ts, clipboard.service.ts, commands.service.ts |
| B2f | Panel: collapse, search, grey, icons | Ed | B2b, B2d | hierarchy.component.ts, styles.css |
| B2g | Panel: drag with an insertion line | Ed | B2e, B2f | hierarchy.component.ts, styles.css |
| B2h | Panel: keyboard, menus, double-click | Ed | B2g | hierarchy.component.ts, styles.css, shortcuts, menu-model, settings-dialog |
| B2i | Scene view honours eye and pick | Ed | B2d | scene-view/*, viewport.service.ts |
| B2j | Panel: eye and pick buttons | Ed | B2h, B2i | hierarchy.component.ts, icon.component.ts, styles.css |
| B2k | Closing proof and docs | Ed | B2j | docs, README.md |

**Waves (parallel inside a wave):** {B2a, B2b, B2c, B2d} → {B2e, B2f, B2i} → B2g → B2h → B2j → B2k. B2a blocks nothing.

## Constraints (all rows)
- **Test guard:** no existing file under `app/e2e/` or `tests/` changes. New files only: `app/e2e/checks/<ID>.mjs`,
  `app/e2e/lib/<name>.test.mjs`. No `package.json`, tsconfig or runner change.
- A file under `app/src/app/hierarchy/` uses erasable TypeScript only (fact 14).
- The tarball is not touched. The editor must not rely on B2a.
- Everything pinned in fact 15 stays. View state never changes the scene file, the undo stack or the "Saved" mark.
- Checks start `ng serve` and a browser **inside `editor-e2e.lock`** and run as `ONLY=<ID> npm run e2e:checks -- http://localhost:4200/`.
  Before closing a row that changes product code also run `ONLY=C4r9` and `ONLY=C4r15`.
- Each check must fail on the row's base (record "fails on base: yes" in the commit body) and contain a dirty case. A check never waits a
  fixed time over 300 ms; it waits for a state.

## Chosen Approach
**Pure core + thin panel** -- rows, navigation, drop and key logic are plain functions that node tests; one service holds the view state,
one holds the commands; the component only wires. **Fallback:** if a builder's node cannot import `.ts`, test through the row's check.
## Rejected Approaches
- **A tree library (Angular CDK):** a new dependency, and its DOM breaks the pinned selectors.
- **One panel row:** over 800 changed lines in one file, nothing could be built in parallel.

---
## Implementation Phases
None here: each row has its own `plan.md` in `code-foundations/B2<letter>/`.

---
## Test Coverage
**Level:** 100% of the new pure routines; every user-visible behaviour in one check per row.
## Test Plan
- [ ] Per row. Integration: B2k (30 objects), and the frozen suite `npm run e2e` on the built bundle in B2h, B2i and B2k.
- [ ] Manual: the owner drags in the built editor once (feel).
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| Playwright `dragTo` fires HTML5 drag events on the rows | high | B2g | dispatch `DragEvent`s in `page.evaluate` |
| node ≥ 22.18 on the build machine | high (24.20 here) | B2b | check-only tests |
| Repeated `Alt+Shift+N` nesting satisfies the frozen suite | medium (read, not run) | B2h | stop and report "blocked: test guard" |
## Decision Log
`B2/research.md` D1–D11.

---
## Notes
- **Serial files against other rows:** `commands.service.ts`: B2d → B2e; C4r9a also edits it (either order, rebase). `scene.service.ts`:
  C4r10. `i18n/en.ts` and `uk.ts`: any row that adds keys (keep both). `library.service.ts` (C4r12a) is not touched.
- Not in this stage: component Move Up/Down (B3), prefab rows (D1), several scenes (stage 22), Set as Default Parent.
- Deviations to record in B2k: D4, D6, D8, D9, no Shift+Arrow range.
