# Research: SC-V4a — solar-system skybox at 4096×2048

**One line:** the panorama is still 8192×4096 in the tracked source; shrinking it is a one-file content change plus a rebuild, and publishing is a separate external step.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed. **Still open:** none that blocks local work.
**Base read:** ScenarioCreator `4eaaf2c`, WebEngineTS `db8aa0f`.

## Facts
1. Not yet fixed. `Scenarios/solar-system-scenario/assets/skybox/stars_panorama.jpg` is 1,753,492 bytes; its JPEG SOF0 header says 8192 wide × 4096 high (read with a 10-line `node` probe). The file is tracked; `lods/` and `ReleaseScenarios/` are gitignored (`.gitignore:12`, `CLAUDE.md:225-235`).
2. The scenario loads it as `Resources.getUrl("skybox/stars_panorama.jpg")` then `Cubemap.fromEquirectangular(url)` (`Scenarios/solar-system-scenario/scripts/Scenario.ts:168-169`); it names no size, so a 2:1 file of any size works. The 6-face fallback (`:175`) is untouched.
3. Nothing in the three repos pins 8192 for this file: the only `8192` hits are in `virtual-lab/e2e/tests/ktx2.spec.ts` (Benchscene3's own skybox, a different file) and editor files.
4. V4's numbers (`code-foundations/V4/notes.md`): the skybox alone is 547 MB (RTX 3050) / 653 MB (Intel UHD) of the 646 / 846 MB the scenario takes above the empty engine. Three keeps the panorama with a full mip chain and builds a cube target, so a quarter of the pixels is about a quarter of that.
5. Tooling: `ScenarioCreator/CLAUDE.md` says images are the source of truth and `build-package.mjs` copies `assets/` verbatim. Python 3 with Pillow 13.0.0 is installed (`convert_to_ktx2.sh` already uses Pillow). `V4/mklods.mjs` and `V4/measure.mjs` hardcode the stale root `C:/Users/HuGox/WebstormProjects/WebEngine` (the workspace is `E:/Projects/WebstormProjects/WebEngine`): they need that constant changed in a scratch copy before use.
6. `docs/TASK-rebuild-and-republish.md`, named by the row and by `CLAUDE.md:271`, **does not exist** in this worktree (or anywhere under `.workers/C`). Republishing is therefore described here from the facts: `npm run build` builds one ZIP per scenario into `ReleaseScenarios/` (`node build-package.mjs --scenario solar-system-scenario`); `CLAUDE.md:271-273` says the upload itself is a manual `/admin` step.
7. `ReleaseScenarios/` in this worktree holds an older `solar-system-scenario.zip` and manifest; a rebuild overwrites them, and `npm run manifest -- ` regenerates the streaming manifest (`package.json` scripts `manifest`, `manifest:verify`).
8. Tests: `npm test` runs `node --test tests/*.test.mjs`, so a new `tests/*.test.mjs` is picked up without editing `package.json` (A10b owns that file).

## Decisions
- **D1** Resize with Pillow, LANCZOS, `quality=92`, `subsampling=0`-free default (4:2:0), same file name and format; exact size 4096×2048. Rejected: Edge canvas (needs Playwright and a path fix); KTX2 (no encoder installed, V4 did not build it).
- **D2** Guard with a new `node --test` file that reads the JPEG header and asserts 4096×2048 for this file and that no tracked `Scenarios/*/assets/**/*.jpg` named `*panorama*` is wider than 4096. Fails on the base (8192).
- **D3** Split: Phase 1 and 2 are local and landable; **publishing** (admin upload) and the **GPU re-measure** are lead actions listed in the plan, not builder phases.
- **D4** Keep the version in `scenario.meta.json` unchanged by the builder; bumping `3.5.0` is a publish-time decision for the lead (a changed asset under the same version may be treated as unchanged by the platform; the lead decides).

## Still open
Whether the platform accepts a same-version re-upload (check at publish time). The two-GPU measurement needs this machine's RTX 3050 and Intel UHD.
