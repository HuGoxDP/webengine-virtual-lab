# BH1-SC2 research: scenario controls stay in step (AC-41)

Base: ScenarioCreator `origin/ms/3`.

## Root causes
- **AtomStructure** `Scenarios/AtomStructure/scripts/Scenario.ts:326-333` (`_select`): sets `_neutrons`, then `slider.minValue/maxValue` re-clamp the old handle value and fire `onChange` (:241), which overwrites `_neutrons` and rebuilds. The silent `_neutronRow.set` (:332) comes too late. Scenario.ts imports the engine, so it cannot be tested directly.
- **Mechanics** `Scenarios/Mechanics/scripts/Scenario.ts:188`: `_toggleRun` tests `_primary.moving`, true in phase slope/ground even when paused (`helpers/Slide.ts:127`); pause only clears private `_running`.
- **Circuits** `Scenarios/Circuits/scripts/Scenario.ts:124,146`: Space calls `_setClosed`, but the "Вимикач замкнено" toggle (created :459, return value dropped) is not updated, so the next click sends `onChange(false)` again.
- **DNA** `Scenarios/DNA/scripts/Scenario.ts:184-190`: `_setMode` sets `_auto=false` but not the button label (set only in `_toggleAuto` :356 and :203).

## Chosen fix
- AtomStructure: engine-free helper `Scenarios/AtomStructure/scripts/helpers/Selection.ts` exporting `selectElement(z, span)` returning `{ z, neutrons, charge: 0, minValue, maxValue }` from the element data. `_select` uses it and a `_syncing` guard so the neutron slider `onChange` ignores echoes while ranges change; then one `_rebuild`. Expected: H then C gives N=6; Fe then H gives N=0.
- Mechanics: `get running()` on `Slide`; `_toggleRun` tests it.
- Circuits: keep the toggle; `_setClosed` calls `setIsOnWithoutNotify` (UIKit.ts:291 already uses it).
- DNA: `_syncAutoButton()` called from `_setMode`, `_toggleAuto` and the run-end branch.

## Rejected
Testing through the scenario class (engine import); an engine-side Slider change (no engine delivery in MS-3).

## Risks to U-n
U-9: element data untouched. Arrow-key stepping still goes through `onChange` (guard only inside `_select`). Hidden AtomStructure test names the "selection helper" by an unknown export: keep `selectElement` pure and exported; the name is a guess (see report).
