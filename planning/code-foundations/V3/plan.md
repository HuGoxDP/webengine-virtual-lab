# Plan: V3 — AtomStructure covers all 118 elements (MS-2)
**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 250 data lines + ≈ 110 code lines). **Base:** ScenarioCreator `origin/ms/2`.
---
## Context
**Problem:** the catalogue stops at krypton and the table, shells and limits are built for four periods.
**Success:** AC-24 (hidden), AC-25 (manual, screenshots), U-12. Data, facts 1–8 and decisions D1–D8: `code-foundations/V3/research.md` and
`code-foundations/V3/elements-37-118.json`. **Read both first.** The data is final: a worker who believes a value is wrong reports it and does not change it.

## Constraints
- Entries z = 1…36 of `elements.ts` stay byte-identical (U-12). No existing test file is modified. No new dependency.
- `package.json` and the lock belong to A10b. V3 and A10b are file-disjoint and may run in parallel.
- Files stay UTF-8 with the existing line endings; superscripts are real characters (⁰¹²³⁴⁵⁶⁷⁸⁹).

## Chosen Approach
**Literal data from a prepared file, layout by z** -- keeps the file's own rule (nothing generated) and the IUPAC table shape. **Fallback:** none needed.
## Rejected Approaches
- **Generate shells from the aufbau rule:** wrong for 20+ elements (Cr, Cu, Pd, Pt, Au, Th, Lr, …).
- **Long-form 32-column table:** 896 px wide at 28 px pitch, does not fit beside the panels.

---
## Implementation Phases

### Phase 1: The data and its test
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** ScenarioCreator: Scenarios/AtomStructure/scripts/data/elements.ts, tests/atom-helpers.mjs, tests/atom-elements.test.mjs
**AC:** AC-24, U-12
**Risk:** normal

**Goal:** `ELEMENTS` has 118 correct literal entries.

**Scope:**
- IN: D1, D2; the header comment rewritten (what the catalogue covers, the literal-data rules kept, the sources of research.md cited with URLs and date, 109–118 marked
  calculated/predicted); `tests/atom-helpers.mjs` compiles `elements.ts` (and later files) with the repo's tsc to a temp dir, as `helpers.mjs` does, and loads it with a
  `Module._load` hook that answers only `"WebEngineTS"` with a stub (`Color` class; any other name a harmless class).
- OUT: layout, AtomBuilder, Scenario.ts.

**Edge cases:** Pd's 4 shells in period 5; Te heavier than I, Ar than K, Co than Ni; `mass` integers for the 34 without a standard weight; apostrophes and quotes in facts.

**Produces:** `ELEMENTS: ElementInfo[]` (118, dense, z = index + 1), `block: "s"|"p"|"d"|"f"`, `CategoryKey` with `lanthanide`, `actinide`;
`loadAtomModule(name: string): any` in `tests/atom-helpers.mjs`.

**Done when:**
- [ ] DW-1.1 (AC-24): 118 entries, z 1…118 in order, the 118 symbols, `shells` sum to z, `period` follows the ranges, `block` ∈ s/p/d/f, non-empty `name`, `config` and `fact`, `validateShells()` is `[]`.
- [ ] DW-1.2: for z = 37…118 every field deep-equals a **copy of the prepared data embedded in the new test** (so the test does not depend on `planning`).
- [ ] DW-1.3 (U-12): the sha256 of the text of entries 1–36 (first entry to the end of entry 36) with `\r\n` folded to `\n` (the file is LF in git, CRLF in a Windows checkout) equals the base's, pinned as a literal in the test.
- [ ] DW-1.4 (dirty): a broken copy of the list (a swapped pair, a wrong shell sum, an empty fact) is reported by the test's own checker functions.
- [ ] DW-1.5: the header cites every source of research.md; `npx tsc -p tsconfig.json` clean; `npm test` green.

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: Shells 5–7 in the atom
**Skills:** code-foundations:cc-control-flow-quality
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** ScenarioCreator: Scenarios/AtomStructure/scripts/helpers/AtomBuilder.ts, tests/atom-builder.test.mjs
**AC:** AC-24, AC-25
**Risk:** normal

**Goal:** every element builds a correct atom, ions included.

**Scope:**
- IN: D6; the three tables exported as `@internal` for the test; comments that say "four"; the cloud code reads `block` safely for `"f"` (D7, drawing part).
- OUT: instancing or pooling, radii, speeds of shells 1–4.

**Edge cases:** Cs⁻ and Fr⁻ add to shells 6 and 7; Pd⁺ strips shell 4; charge on H and He as today; a z without neutrons.

**Produces:** `occupancyFor(shells, charge)` valid for 1–7 shells.

**Done when:**
- [ ] DW-2.1: for every z and every charge −3…+3 with z − charge ≥ 1, `occupancyFor` sums to z − charge and has no trailing zero.
- [ ] DW-2.2: for z = 1…36 and all those charges the result equals the base's (expected table generated once from the base and pinned in the test).
- [ ] DW-2.3: capacity, tilt and speed tables have 7 entries, the first four equal the base's, speeds strictly decrease, tilts are pairwise different.
- [ ] DW-2.4: `npx tsc -p tsconfig.json` clean; `npm test` green.

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 3: The 118-cell table and the panels
**Skills:** code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** ScenarioCreator: Scenarios/AtomStructure/scripts/helpers/TableLayout.ts, Scenarios/AtomStructure/scripts/Scenario.ts, Scenarios/AtomStructure/scenario.meta.json, tests/atom-table.test.mjs
**AC:** AC-25
**Risk:** normal

**Goal:** all 118 cells are visible, selectable and fill the info panel.

**Scope:**
- IN: D3, D4, D5, D7 (footnote), D8 in `TableLayout.ts`, `Scenario.ts` and the meta; `NOBLE` gains ксенону `[2, 8, 18, 18, 8]`, радону `[2, 8, 18, 32, 18, 8]`, оганесону
  `[2, 8, 18, 32, 32, 18, 8]`; shell letters `"KLMNOPQ"`; the «36 cached atoms» comment; the hint line names `T`.
- OUT: UIKit, CameraSetup, a legend.

**Edge cases:** a view narrower than 1164 px; hiding the table while a cell is hovered; keyboard wrap 118 → 1 and 1 → 118; the long readout «118 → 2, 8, 18, 32, 32, 18, 8» and
two-line facts must stay inside their boxes.

**Done when:**
- [ ] DW-3.1: `cellPosition` gives 118 pairwise different, non-overlapping cells inside the table rectangle; H, He, La, Lu, Hf, Ac, Lr, Rf, Og at the expected (column, row); for z = 1…36 the same (column, row) as the base.
- [ ] DW-3.2: `sidePanelTop(1164) === 172`; `sidePanelTop(1163)` is below the table panel's bottom edge.
- [ ] DW-3.3: `_cells.length === 118` after `_createUI` and cell i selects z = i + 1 (by source review and the screenshots; the scenario has no headless runner).
- [ ] DW-3.4: `npm test`, `npx tsc -p tsconfig.json`, `npm run build -- --scenario AtomStructure` green; `node verify-render.mjs --scenario AtomStructure` passes after the manifest build.
- [ ] DW-3.5 (AC-25, evidence): screenshots at 1280×720 and 1024×768 of the full table, of one lanthanide (Eu) and one actinide (U) selected with the info panel filled, and of Og
  with no clipped text; saved in `practice/tasks/<date>/V3/img/`.
- [ ] DW-3.6: selecting z = 118 and dragging the neutron slider end to end keeps the page responsive (note the rebuild time in the report; above 200 ms per step → a DEBT line, not a redesign).
**Done when (command):** `npm test && npm run build -- --scenario AtomStructure`

**Difficulty:** MEDIUM · **Uncertainty:** low (only the look on small screens).

---
## Test Coverage
**Level:** 100% of data and of the pure functions (`occupancyFor`, `cellPosition`, `sidePanelTop`); UI by screenshots.
## Test Plan
- [ ] `tests/atom-elements.test.mjs` (DW-1.1–1.4), `tests/atom-builder.test.mjs` (DW-2.1–2.3), `tests/atom-table.test.mjs` (DW-3.1–3.2).
- [ ] Must fail on the base: DW-1.1 (36 entries), DW-2.1 (Cs⁻), DW-3.1 (`cellPosition` missing).
- [ ] Integration: DW-3.4. Manual: DW-3.5, DW-3.6 (AC-25 at close).

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| Loading the compiled scripts needs only a `WebEngineTS` stub | high | 1 | stub the extra names the load reports |
| A 26×20 cell with 12 px text is readable and clickable | medium | 3 | 28×22 cells; `sidePanelTop` threshold recomputed from the constants |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| f rows by z, `group: 3` in data | `group: null` | keeps the field numeric for every reader | 1, 3 |
| Table can be hidden | move the atom's pivot | no camera change, one toggle | 3 |

---
## Notes
- `AtomBuilder.ts` must not import `elements.ts` values at module level in a way the stub cannot satisfy; types only, as today.
