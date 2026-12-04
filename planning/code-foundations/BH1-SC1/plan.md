# BH1-SC1 plan: GasTheory, Optics, Crystals, Molecules, build-manifest

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. **Spec:** MS-3 AC-40. Research: research.md.
Rule: existing tests untouched; new test files only. Phases 1-4 are independent (disjoint files) and can run in parallel. Hub files: none shared with BH1-SC2 (it edits AtomStructure, Mechanics, Circuits, DNA).

## Phase 1: GasSim piston velocity and thermostat switch
**File scope:** Scenarios/GasTheory/scripts/helpers/GasSim.ts; tests/gas-sim.test.mjs (new)
**AC:** AC-40
**Risk:** normal
Steps: in `step`, `pistonVelocity = move / (dt * TIME_COMPRESSION)`. Add public `thermostatEnabled = true`; guard `this._thermostat(dt)` with it. Fix comments that now disagree.
Test (compile GasSim.ts with the repo tsc as in tests/helpers.mjs; it has no engine import, verify): `new GasSim(1)`, `thermostatEnabled=false`, T0 = `temperature`; set the volume target to 0.7 (use the existing setter, grep `targetFraction`), 60 steps of 1/60 s; assert T1 > 1.05*T0. Outward: from compressed, target 1, assert T falls. Default `thermostatEnabled === true`.
**Done when:** `node --test tests/gas-sim.test.mjs` passes; `npm test` green.
- [ ] DW-1.1 divides by TIME_COMPRESSION
- [ ] DW-1.2 thermostatEnabled default true and guards the call
- [ ] DW-1.3 inward rise over 5 percent, outward fall asserted

## Phase 2: Optics nudge per second
**File scope:** Scenarios/Optics/scripts/Scenario.ts; tests/optics-nudge.test.mjs (new)
**AC:** AC-40
**Risk:** normal
Steps: `export const NUDGE_PER_SECOND = 7.2;` and `_nudge(±NUDGE_PER_SECOND * Time.deltaTime)` (import `Time` from WebEngineTS if absent). Test reads Scenario.ts source: both `_nudge(` calls contain `Time.deltaTime`, no bare `0.12`, constant is 7.2.
**Done when:** `node --test tests/optics-nudge.test.mjs` passes.
- [ ] DW-2.1 both arrow branches scaled by Time.deltaTime

## Phase 3: Crystals capacity, ethane, F2 fact
**File scope:** Scenarios/Crystals/scripts/helpers/LatticeBuilder.ts; Scenarios/Molecules/scripts/data/molecules.ts; tests/crystals-capacity.test.mjs, tests/molecules-data.test.mjs (new)
**AC:** AC-40
**Risk:** normal
Steps: `ATOM_CAPACITY = 1331`. Ethane `capH(c2, [c1], 1.09, 0)`. Rewrite the F2 fact without "найслабший" (for example "Найкоротший зв'язок серед галогенів, а енергія зв'язку менша, ніж у Cl₂ — звідси надзвичайна реакційність.").
Tests: (a) LatticeBuilder source has `ATOM_CAPACITY = 1331`; if `data/structures` compiles stand-alone, tile NaCl at 5 cells and assert 1331 positions. (b) compile molecules.ts + geometry.ts (stub WebEngineTS like atom-helpers.mjs if imported), build ethane, compute every H-C1-C2-H dihedral, assert each is 60 +- 1 modulo 120 (no eclipsed pair). (c) F2 fact does not match /найслабш/.
**Done when:** `node --test tests/crystals-capacity.test.mjs tests/molecules-data.test.mjs` passes.
- [ ] DW-3.1 1331 ions drawn at 5 cells
- [ ] DW-3.2 ethane dihedrals 60 +- 1
- [ ] DW-3.3 F2 fact no longer says weakest

## Phase 4: build-manifest globs
**File scope:** build-manifest.mjs; tests/manifest-glob.test.mjs (new)
**AC:** AC-40
**Risk:** normal
Steps: in `globToRegExp`, on `**` followed by `/` emit `(?:.*/)?` and skip the `/`; otherwise `.*`. Keep `*` and `?`. Update the doc comment (one line). The test extracts the function by source slice (as the BH1 repro `SC1-tooling-r1-0.test.mjs` does), so no export is needed. Cases: `**/earth.jpg` matches `earth.jpg`, `a/b/earth.jpg`, not `textures/notearth.jpg`; `a/**/b` matches `a/b`, `a/x/y/b`, not `a/xb`; `skybox/**` matches `skybox/s.ktx2`; `**/*.glb` matches `x.glb`, `m/x.glb`; `*.jpg` does not match `a/b.jpg`.
**Done when:** `node --test tests/manifest-glob.test.mjs` passes; `npm run manifest:verify` output unchanged for the existing scenarios.
- [ ] DW-4.1 whole-segment matching
- [ ] DW-4.2 existing priority rules classify the same files

## Phase 5: Integrator
No CHANGELOG (ScenarioCreator keeps none for this). Run the full gate.
**Done when:** `npm test` green.
- [ ] DW-5.1 npm test green
