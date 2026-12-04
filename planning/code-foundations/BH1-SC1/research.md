# BH1-SC1 research: physics, data and build (AC-40)

Base: ScenarioCreator `origin/ms/3`. Tests: `node --test tests/*.test.mjs` (helpers compiled with the repo tsc, see `tests/helpers.mjs`, `tests/atom-helpers.mjs`).

## Root causes
- **GasTheory** `Scenarios/GasTheory/scripts/helpers/GasSim.ts:259`: `pistonVelocity = (move / dt) * TIME_COMPRESSION`. Sim time runs TIME_COMPRESSION (1.2e-11) times slower than wall time (`simDt = dt * TC / SUBSTEPS`, :248), so wall speed in the sim base is `move / (dt * TC)`. Multiplying gives ~1e-19 m/s, so `-v + 2u` equals a fixed wall: no heating. The thermostat (`_thermostat`, :427) would hide heating anyway, so the test needs it switchable.
- **Optics** `Scenarios/Optics/scripts/Scenario.ts:88-89`: `_nudge(±0.12)` per frame; speed depends on refresh rate.
- **Crystals** `Scenarios/Crystals/scripts/helpers/LatticeBuilder.ts:28`: `ATOM_CAPACITY = 1300`, NaCl at 5 cells = 11^3 = 1331 ions; the draw loop (:155) stops at capacity. `BOND_CAPACITY` is a separate buffer.
- **Ethane** `Scenarios/Molecules/scripts/data/molecules.ts:74-75`: `capH(c2,[c1],1.09,60)`. `sp3From1` (`data/geometry.ts:88`) builds `u = anyPerp(axis)`, `w = axis x u`; for the opposite axis `u` flips and `w` stays, so phase p becomes angle 180-p (a mirror, not a shift). C1 set {0,120,240} vs C2 {120,0,-120}: dihedral 0 (eclipsed). Phase 0 on C2 gives 180 = 60 mod 120 (staggered). The dihedral test settles any doubt.
- **F2 fact** `molecules.ts:298`: "...і водночас найслабший" is wrong (F2 ~159, Cl2 ~243, Br2 ~193, I2 ~151 kJ/mol). Keep the shortest-bond claim, drop "weakest".
- **build-manifest** `build-manifest.mjs:354-358`: `**` emits `.*` and swallows the next `/`, so `**/earth.jpg` becomes `^.*earth\.jpg$` and `a/**/b` becomes `^a/.*b$`.

## Chosen fix
- GasSim: `pistonVelocity = move / (dt * TIME_COMPRESSION)`; public field `thermostatEnabled = true`; `step` skips `_thermostat` when false. Scenario code untouched.
- Optics: `export const NUDGE_PER_SECOND = 7.2` (0.12 x 60, same speed at 60 Hz); `_nudge(±NUDGE_PER_SECOND * Time.deltaTime)`.
- Crystals: `ATOM_CAPACITY = 1331` (the 5-cell slider maximum).
- Ethane: phase 0 for C2 (verified by dihedral test).
- globToRegExp: `**/` becomes `(?:.*/)?` (zero or more whole segments); a bare `**` stays `.*`. `*` and `?` unchanged.

## Rejected
Capacity 1400 (wasted instances); dividing in the caller (mixes time bases); lookbehind regex (the optional group is simpler).

## Reference
Moving-wall reflection `v' = -v + 2u` with u in the simulated time base gives adiabatic heating.

## Risks to U-n
U-9 unaffected. Existing priority globs (`**/*.glb`, `skybox/**`) must classify the same files: test cases cover them. No existing test is edited.
