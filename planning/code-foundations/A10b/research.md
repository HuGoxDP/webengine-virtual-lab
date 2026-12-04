# Research: A10b — consumers on the published engine `v0.3.0` (MS-2)

**One line:** ScenarioCreator moves now; the platform half is planned but cannot land through the gate without an owner decision.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (MS-2 spec AC-22, AC-23). **Still open:** OWNER-DECISIONS #31 (Phase 2 only).
**Base read:** virtual-lab `ms/2` `9ded4f5`, ScenarioCreator `ms/2` `4eaaf2c`.

## Facts
1. Release `v0.3.0` is public (2026-11-12): `WebEngineTS-0.3.0.tgz`, sha256 `89afd2627725231bc970c51cb71c5e42225a8511674fe1f66d183eeb683daf23`. Its
   CHANGELOG: one addition (`TypeRegistry.replace`), one fix (`Time` reset on dispose); file formats and rendered output unchanged.
2. ScenarioCreator names `0.2.0` in `package.json:23`, `package-lock.json:12,172-173` and prose in `CLAUDE.md:41-42,148`. No test names it.
   `build-package.mjs:373` writes `engineVersion: installedEngineVersion(rootDir)`, read from the installed package.
3. `gate.sh` gates a fresh worktree: it junctions a `node_modules` that agrees with the commit's lock (the slot's, the primary's or another worktree's), else
   runs `npm ci` there. So the slot must have run `npm install` for the new lock before the gate, or the gate downloads it.
4. virtual-lab names `/engine/0.2.0` outside tests in `frontend/package.json:39`, its lock, `frontend/angular.json:32`,
   `frontend/src/app/player/player-config.ts:17`; prose in `CLAUDE.md:28`, `Readme.md:588`, `backend/player-formats.js:5,26`.
   `nginx/nginx.conf:120-127` matches `/engine/` without a version.
5. virtual-lab names it **inside guarded test files**: `frontend/src/app/pages/viewer/viewer-lifecycle.spec.ts:136` (asserts the literal URL),
   `e2e/helpers/engine.ts:22`, `e2e/tests/compression.spec.ts:33`, `e2e/tests/player-serving.spec.ts:41,78`.
6. **The contradiction (proven):** `frontend/src/app/player/player-config.spec.ts:29` requires `ENGINE_URL` to carry the *installed* version, and
   `viewer-lifecycle.spec.ts:136` requires the literal `0.2.0` for the same constant. With 0.3.0 installed the two cannot both pass, so one existing
   test has to change; AC-22 itself requires the e2e helper and every frontend source to change. The gate's guard
   (`TEST_RE`, `e2e/` and `*.spec.*`) refuses any of it, and so does the pre-push hook. There is no exception list in `gate.sh`, and
   `WE_OWNER_OVERRIDE` is the owner's.

## Decisions
- **D1** Phase 1 (ScenarioCreator, AC-23) is built and lands now; it does not depend on virtual-lab (spec: no order between the two).
- **D2** Phase 2 (virtual-lab, AC-22) is fully planned and parked: blocked on OWNER-DECISIONS #31 (SC-2 defers AC-22).
- **D3** Rejected: serving the engine under both paths, keeping the 0.2.0 literal alive, or importing `ENGINE_URL` in a new spec while the old one stays red —
  each either lies about the version or leaves a red test. Rejected too: editing `gate.sh` in this pass (guard rules are the owner's).
