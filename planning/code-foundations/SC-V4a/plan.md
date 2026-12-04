# Plan: SC-V4a — solar-system skybox shipped at 4096×2048

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. DW_1_2 is limited to `Scenarios/solar-system-scenario/assets`. `Scenarios/Kepler/assets/skybox/stars_panorama.jpg` is 8192×4096 too and belongs to the separate row SC-V4b.
> 2. DW-2.1: the new ZIP is smaller than the old one; record both byte sizes. The words about an equal size are void.
> 3. The test walks folders with `readdirSync`. Phase 2 checks only the solar-system manifest (`npm run manifest -- --scenario solar-system-scenario`); stale manifests of other scenarios in the gitignored `ReleaseScenarios/` are not its concern.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (≈ 40 test lines + one binary asset). **Base:** `origin/ms/2` (ScenarioCreator `4eaaf2c`).

## Context
**Problem:** `stars_panorama.jpg` is 8192×4096 and costs about 96% of the scenario's GPU memory (V4).
**Success:** the tracked source is 4096×2048, a test pins it, the ZIP is rebuilt locally. Facts and decisions: `code-foundations/SC-V4a/research.md`.

## Constraints
- Test guard: no existing test edited; the new test is a new file. `package.json` is not touched (A10b owns it).
- Do not touch `Scenario.ts`, `scenario.meta.json`, `lods/`, or any other scenario. `ReleaseScenarios/` is gitignored: never committed.
- **Publishing is external and out of the builders' scope** (Notes). No credentials, no upload.

## Implementation Phases

### Phase 1: Guard test, then the smaller panorama
**Skills:** none -- content change and a header-reading test
**Model:** haiku
**Gate:** Standard
**Depends on:** none
**File scope:** ScenarioCreator: tests/skybox-size.test.mjs, Scenarios/solar-system-scenario/assets/skybox/stars_panorama.jpg
**AC:** MS-3 (to be assigned): the solar-system panorama is exactly 4096×2048 and stays a 2:1 JPEG.
**Risk:** normal

**Goal:** a quarter of the skybox pixels, pinned by a test.

**Scope:**
- IN: (1) write `tests/skybox-size.test.mjs` (node:test, `node:assert/strict`, `import.meta.dirname` for the repo root) with a helper `jpegSize(path)` that walks the JPEG markers and returns `{width,height}` from the first SOF marker `0xC0`, `0xC1` or `0xC2` (height at offset +5, width at +7, big-endian). Tests: `DW_1_1` the solar-system panorama is 4096×2048; `DW_1_2` for every file matching `Scenarios/*/assets/**/*panorama*.jpg`, width ≤ 4096 and width = 2 × height; `DW_1_3` (dirty) `jpegSize` throws on a file that does not start with `FF D8` (use a temp file made in the test). (2) Run the test: it must fail on 8192. (3) Replace the image with the command `python -I -c "from PIL import Image; p='Scenarios/solar-system-scenario/assets/skybox/stars_panorama.jpg'; im=Image.open(p).convert('RGB'); im.resize((4096,2048), Image.LANCZOS).save(p, 'JPEG', quality=92, optimize=True)"` run from the ScenarioCreator root. (4) Run the test again: green.
- OUT: every other asset; Benchscene3's skybox (a benchmark input, separate row); the 6-face fallback names.

**Edge cases:** the source must be read fully before it is overwritten (the one-liner does; do not stream); keep the file name and `.jpg` extension exactly; if the new file is larger than the old 1,753,492 bytes, lower nothing: record the size in the report.

**Done when:**
- [ ] DW-1.1: `node --test tests/skybox-size.test.mjs` fails before step 3 and passes after.
- [ ] DW-1.2: `git status --short` lists exactly the new test and the modified JPEG.
- [ ] DW-1.3: `npm test` (all of `tests/*.test.mjs`) passes.
**Done when (command):** `node --test tests/skybox-size.test.mjs`

### Phase 2: Rebuild the ZIP and manifest locally
**Skills:** none -- run the existing build
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** ScenarioCreator: ReleaseScenarios/solar-system-scenario.zip
**AC:** MS-3 (to be assigned): a fresh local ZIP and streaming manifest carry the 4096×2048 panorama and verify.
**Risk:** normal

**Goal:** the artifacts the lead will measure and publish exist and are consistent (gitignored, not committed).

**Scope:** IN: `node build-package.mjs --scenario solar-system-scenario`, then `npm run manifest -- --scenario solar-system-scenario` (do not edit the scripts), then `npm run manifest:verify`. OUT: `manifest:verify-render` and `-fetch` (they need a browser; the lead runs them with the measurement); `ReleaseScenarios` is never added to git.
**Edge cases:** a build error (e.g. `tar.exe` missing) → report the message, do not edit `build-package.mjs`; a stale `dist/` means a failed earlier build, delete only that scenario's `dist/`.

**Done when:**
- [ ] DW-2.1: the ZIP lists `assets/skybox/stars_panorama.jpg` and its size is below the previous ZIP's by at least 1 MB or equal to within the JPEG size change (record both numbers).
- [ ] DW-2.2: `npm run manifest:verify` exits 0.
- [ ] DW-2.3: `git status --short` shows no `ReleaseScenarios` path.
**Done when (command):** `npm run manifest:verify`

## Test Coverage
`skybox-size.test.mjs`: exact size, 2:1 rule over all panoramas, one dirty header case. Build checks are command-level.

## Test Plan
DW-1.1 fails on the base (8192 ≠ 4096). Browser checks and GPU numbers are lead actions below.

## Notes
**Lead actions after the phases (not builder work):**
1. Measure on both GPUs: copy `code-foundations/V4/measure.mjs` and `gpumem.ps1` to a scratch folder, change the `R` constant to `E:/Projects/WebstormProjects/WebEngine`, run `node measure.mjs high full` and `node measure.mjs low full` twice each; before = 646 / 846 MB above the empty engine (V4 notes); expected after ≈ 150-250 MB / ≈ 250-350 MB (a quarter of the skybox's 547 / 653 MB). Record in `V4/results.jsonl` style and in the CHANGELOG record of ScenarioCreator.
2. Visual check: screenshot the background at both sizes from the same camera (the V4 harness page) and compare by eye; record both paths.
3. **Publishing is external**: upload the ZIP in `/admin` (manual, admin token), decide whether to bump `scenario.meta.json` version 3.5.0 (D4), then record in ROADMAP. `docs/TASK-rebuild-and-republish.md` does not exist; the row and `CLAUDE.md:271` point at a missing file.
Serial files: none shared with in-flight rows (V3 edits `Scenarios/AtomStructure`, A10b `package.json`). Row text wrong: the missing TASK doc; "before/after with measure.mjs" needs the root path fix.
