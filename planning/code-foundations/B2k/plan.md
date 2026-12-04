# Plan: B2k — stage 7 closing: the 30-object proof and the docs

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. README is shared with C4r9a and EdInput; `docs/unity-editor-plan.md` with C4r16 Phase 7.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (one check + docs). **Base:** `origin/ms/2` with B2a…B2j. Read first: `code-foundations/B2/research.md`; constraints in `code-foundations/B2/plan.md`.
---
## Context
**Problem:** the card closes on a whole: "a 30-object tree is rebuilt by drag and keyboard as in Unity, and the order survives save → reopen".
**Success:** one check does it, and the docs say what stage 7 is.

---
## Implementation Phases

### Phase 1: the acceptance check
**Skills:** code-foundations:cc-quality-practices
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/e2e/checks/B2k.mjs
**AC:** MS-3 (to be assigned): 30 flat objects are rebuilt into a given tree with mouse and keyboard only, and the tree is the same after save, close and reopen
**Risk:** normal

**Goal:** the card's "Done when", only through the user interface.

**Scope:**
- IN: seed 30 roots `N01`…`N30` at x = 1…30 (five lights, two inactive). Target: five groups of six, the first of each the parent, a second level in group 5,
  groups in reverse order. Built with drags (above, into, below, one multi-drag of three), arrow keys to select, Alt+click collapse, a `t:Light` search,
  Alt+Shift+N + F2 (one extra object, removed with Del), Ctrl+D + Del, Ctrl+Shift+G undone with Ctrl+Z. Then Ctrl+S, close, reopen.
- IN: compare rows with depth (`padding-left`), the scene JSON as nested names, and the world x of every object (probe, 1e-3), before the save and after the
  reopen. Ten Ctrl+Z and ten Ctrl+Shift+Z give the same tree. `exportFolder(page, folder, ".", …)` is not used; export the `assets` folder to
  `.shots/hierarchy-tree/assets` only.
- OUT: `e2e:build` (its fixture list is in a frozen file: **blocked: test guard**, see Notes).

**Edge cases:** slow software GL: wait on states.

**Done when:**
- [ ] DW-1.1: the check passes on `ng serve` and on the served production build.
- [ ] DW-1.2: it fails on the stage's base (`14e00ec`) at the first drag between rows.
- [ ] DW-1.3 (dirty): in the middle a drop on a descendant is tried and changes nothing.
- [ ] DW-1.4: all `B2*.mjs` checks pass in one run; the frozen suite `npm run e2e` on the built bundle is as green as on the stage's base.

**Done when (command):** `cd app && ONLY=B2 npm run e2e:checks -- http://localhost:4200/`

### Phase 2: docs (integrator)
**Skills:** none -- docs only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: docs/unity-editor-plan.md, docs/integration-plan.md, README.md
**AC:** MS-3 (to be assigned): the plan marks stage 7 closed with its deviations
**Risk:** normal

**Goal:** the documents match the editor.

**Scope:**
- IN `unity-editor-plan.md` (Russian): the E7 row says it is done in the engine and carried by the tarball; the §5 Hierarchy rows of stage 7 read
  `✅ (B2)`; the stage 7 heading reads closed, with a list «Отклонения от Unity»: expanded by default (D4), eye and pick inherited (D6), " (Clone)" and the
  paste rules (D8), flat search by substring (D9), no Shift+Arrow.
- IN `integration-plan.md`: one line for `.editor/hierarchy.json`, its format (D5) and that it is not part of a build. `README.md`: one paragraph that the Hierarchy checks
  are `app/e2e/checks/B2*.mjs` and the pure tests run with `node --test` on `e2e/lib/hierarchy-*.test.mjs` (node ≥ 22.18).
- OUT: check counts, other stages.

**Edge cases:** none.

**Done when:**
- [ ] DW-2.1: the three files say the above and nothing else in them changes.

**Done when (command):** `cd app && node --test e2e/lib/hierarchy-tree-model.test.mjs e2e/lib/hierarchy-tree-drop.test.mjs e2e/lib/hierarchy-view-state.test.mjs`

---
## Test Coverage
**Level:** Per-phase
## Test Plan
- [ ] `B2k.mjs`. Integration: DW-1.4. Manual (owner): drag a few rows in the built editor.
---
## Notes
- The stage rule "a catalog scenario made only with this stage's features": the project of DW-1.1 is that scenario. Packing it needs a new entry in
  `e2e/scenariocreator-check.mjs` (frozen) → **blocked: test guard**; an exception is the owner's to give.
- The merge of this row also closes B2.
