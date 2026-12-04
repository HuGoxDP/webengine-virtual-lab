# BH1-SC2 plan: scenario controls in step with the display

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. **Spec:** MS-3 AC-41 (AtomStructure hidden; Mechanics, Circuits, DNA manual). Research: research.md.
Rule: new test files only. Phases 1-4 are independent (disjoint scenarios) and can run in parallel. Hub files: none shared with BH1-SC1.

## Phase 1: AtomStructure selection helper
**File scope:** Scenarios/AtomStructure/scripts/helpers/Selection.ts (new); Scenarios/AtomStructure/scripts/Scenario.ts; tests/atom-selection.test.mjs (new)
**AC:** AC-41
**Risk:** normal
Steps: `selectElement(z, span)` returns `{ z, neutrons, charge: 0, minValue: Math.max(0, n - span), maxValue: n + span }` with `n = byZ(z).neutrons`. In Scenario `_select`: use it; add `private _syncing = false`, true around the two range assignments and `set()`; the neutron `onChange` returns early when `_syncing`; one `_rebuild()`.
Test via `loadAtomModule("helpers/Selection")` (tests/atom-helpers.mjs): H to C gives 6; Fe to H gives 0; range formula; z 1..118 neutrons equal the element data.
**Done when:** `node --test tests/atom-selection.test.mjs tests/atom-elements.test.mjs` passes; `npm test` green.
- [ ] DW-1.1 helper pure, no engine import
- [ ] DW-1.2 `_select` ignores slider echoes while syncing
- [ ] DW-1.3 arrow stepping still changes neutrons

## Phase 2: Mechanics Space resume
**File scope:** Scenarios/Mechanics/scripts/helpers/Slide.ts; Scenarios/Mechanics/scripts/Scenario.ts; tests/mechanics-slide.test.mjs (new)
**AC:** AC-41 (manual leg)
**Risk:** normal
Steps: `get running()` on `Slide`; `_toggleRun` uses `this._primary.running`. Test (compile Slide.ts like helpers.mjs; check it is engine-free): start, pause: `running` false while `moving` true; start again, `step` advances `distance`.
**Done when:** `node --test tests/mechanics-slide.test.mjs` passes.
- [ ] DW-2.1 third Space resumes (manual)

## Phase 3: Circuits toggle follows Space
**File scope:** Scenarios/Circuits/scripts/Scenario.ts
**AC:** AC-41 (manual)
**Risk:** normal
Steps: keep the `makeToggle` result in `_switchToggle`; `_setClosed` calls `this._switchToggle?.setIsOnWithoutNotify(closed)`. Manual: Space opens, toggle shows off, one click closes.
**Done when:** `npx tsc -p tsconfig.json --noEmit` passes; `npm test` green.
- [ ] DW-3.1 no feedback loop

## Phase 4: DNA Auto label
**File scope:** Scenarios/DNA/scripts/Scenario.ts
**AC:** AC-41 (manual)
**Risk:** normal
Steps: `_syncAutoButton()` sets the text from `_auto`; call from `_setMode`, `_toggleAuto`, and the run-end branch of `_handleAuto`. Manual: Авто, then Tab: label "Авто ▶".
**Done when:** `npx tsc -p tsconfig.json --noEmit` passes; `npm test` green.
- [ ] DW-4.1 one place sets the label

## Phase 5: Integrator
No CHANGELOG. Full gate; list the three manual legs in the report.
**Done when:** `npm test` green.
- [ ] DW-5.1 npm test green
