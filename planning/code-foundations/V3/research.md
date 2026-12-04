# Research: V3 — AtomStructure with all 118 elements (MS-2)

**One line:** the scenario's data and UI go from 36 elements to 118; the data is prepared and checked here, workers do not invent it.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed — MS-2 spec AC-24, AC-25, U-12; OWNER-DECISIONS #26. **Still open:** nothing.
**Base read:** ScenarioCreator `ms/2` `4eaaf2c`.

## The data: `elements-37-118.json` (this folder)
One JSON line per element: `z, symbol, nameUk, mass, massIsIsotope, neutrons, shells, config, group, period, block, category, fact`.
- `mass`: CIAAW abridged standard atomic weights (ciaaw.org/abridged-atomic-weights.htm, 2026-11-30). For the 34 elements without one, the mass
  number printed in the IUPAC periodic table of 4 May 2022 (`massIsIsotope: true`).
- `neutrons`: A − z of the most abundant isotope (ciaaw.org/isotopic-abundances.htm), or of the IUPAC-table isotope when there is no standard weight.
- `shells`, `config`: PubChem Periodic Table (pubchem.ncbi.nlm.nih.gov/periodic-table, NIST configurations); Lr after NIST ASD (7s² 7p¹, where PubChem prints 6d¹).
  Configurations of 109–118 are calculated or predicted.
- `category`: PubChem group block. `block`: IUPAC 2021 provisional group 3 (f = 57–70 and 89–102; Lu and Lr are d).
- `nameUk`: Ukrainian chemical names in the style of the existing 36; every one exists in uk.wikipedia. The spelling of 106 «Сіборгій», 109 «Майтнерій» and 118 «Оганесон»
  varies between sources (Сиборгій, Мейтнерій, Оганессон/Оґанесон): a taste question, one-word edits. `fact`: written and checked by the pass, ≤ 118 characters, then by a fresh reviewer.
- `group`: 1–18; for 57–71 and 89–103 it is 3 (the school table's IIIБ). Layout does not read it for them.

**Mass numbers of Lr 262, Hs 269, Mt 277, Fl 290** were questioned in review (newer evaluations print 266, 270, 278, 289): they are read from the IUPAC
table's own PDF (04May22) and stay.

**Check done:** the same derivation run on z = 1…36 reproduces every field of the existing file (masses within 0.1), and every `shells` sums to z.

## Facts about the scenario (`Scenarios/AtomStructure/scripts`)
1. `data/elements.ts`: `ElementInfo.block` is `"s"|"p"|"d"`; `CategoryKey` has 8 keys, no lanthanide/actinide; header says the catalogue stops at krypton.
2. `helpers/TableLayout.ts`: pure; `CELL_W 30, CELL_H 24, GAP 2`; `TABLE_HEIGHT = 4 * ROW_PITCH`; `cellOffset(group, period)`.
3. `Scenario.ts`: `_cells[i]` is element i+1 (keep the order dense); navigation wraps by `ELEMENTS.length`; `NOBLE` stops at krypton; the particle readout uses
   `"KLMN"[shell]`; side panels start at y = 172 (left x 16, 300×300; right x 14, 264×232); table panel starts at y = 44. `CanvasScaler` is constant pixel
   size, so canvas units are pixels. `pixelWidth` of the camera is the view width.
4. `helpers/AtomBuilder.ts`: `SHELL_CAPACITY` (4 entries) makes `occupancyFor` add **no** electron to shells 5–7 (`result[i] < undefined` is false);
   `SHELL_TILT` and `SHELL_SPEED` have 4 entries with fallbacks, so shells 5–7 would be coplanar and equal in speed. One GameObject per nucleon and electron:
   about 430 objects for z = 118, rebuilt on selection and on every slider step (z = 36 has about 130 today).
5. Orbit distance is `extent * 2.4 + 3`; for seven shells about 28 (cloud mode about 36), below the 70 limit.
6. Palladium has 4 shells in period 5: code must never assume `shells.length === period`.
7. Checked by running it (2026-11-30): `tsc --ignoreConfig --target ES2020 --module commonjs --strict --skipLibCheck --experimentalDecorators --outDir <tmp> AtomBuilder.ts
   TableLayout.ts` exits 0 (types resolve from the repo's `node_modules`), emits `data/`, `helpers/`, `components/`, and both load under a `Module._load` stub of
   `WebEngineTS` (a Proxy of empty classes). `occupancyFor([2,8,18,18,8,1], -1)` there returns the input: fact 4's defect, reproduced.
8. No AtomStructure test exists. `tests/helpers.mjs` compiles Circuits helpers with tsc to a temp dir; `elements.ts` imports `Color` from `"WebEngineTS"`, which a
   temp dir cannot resolve, so a new helper must stub that one module.

## Decisions
- **D1** Data is copied from `elements-37-118.json` into literal entries in the existing 3-line style; no generation at run time; entries 1–36 stay byte-identical (U-12).
- **D2** `block` gains `"f"`; `CategoryKey` gains `lanthanide` («Лантаноїд», 0.62, 0.45, 0.32) and `actinide` («Актиноїд», 0.72, 0.42, 0.50).
- **D3** Layout by z, as on the IUPAC table: rows 1–7 as now; 57–71 and 89–103 in two rows under a gap, columns 3–17. Cells 26×20, gap 2: pitch 28×22, table 504 wide,
  `7·22 + 8 + 2·22 = 206` high. New pure function `cellPosition(z, group, period)`; two disabled placeholder labels «57–71» and «89–103» at column 3 of rows 6 and 7.
- **D4** New pure function `sidePanelTop(viewWidth)`: 172 when the side panels clear the table horizontally (`viewWidth >= 516 + 2·(316 + 8) = 1164`), else below the
  table panel. Evaluated once when the UI is built.
- **D5** The table can be hidden: key `T` and a toggle «Таблиця» in the right panel (which grows by 30), because it now covers the top of the atom. Shown by default.
- **D6** AtomBuilder: `SHELL_CAPACITY = [2, 8, 18, 32, 50, 72, 98]`, 7 tilts, 7 speeds (strictly decreasing). Rule of `occupancyFor` otherwise unchanged.
- **D7** Cloud mode: f electrons are drawn as d are (a sphere); the footnote says «Для d- та f-електронів».
- **D8** `contentVersion` 1 → 2 and `version` 1.0.0 → 1.1.0 in `scenario.meta.json`.
