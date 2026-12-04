# BH1-E8 plan: CommonJS entry, public exports, first-frame stamp, shoot.mjs

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. **Spec:** MS-3 AC-28. **Research:** research.md.
Rule: existing tests are never modified; new test files only. No spec "Test edits" item applies.
**Parallelism:** phases 1, 2, 3, 4 touch disjoint files and can run in parallel (phase 1 and 2 are both light). Phase 5 last. **Hub file:** `CHANGELOG.md` (phase 5 only).

## Phase 1 - the .cjs entry
**File scope:** rollup.config.mjs, package.json, tests/PackageEntries.test.ts (new)
**AC:** AC-28 (bullet 1)
**Risk:** normal
Steps: rollup `output[1].file` -> `"dist/WebEngineTS.cjs"`; update the header comment at line 8 to match. package.json `main` and `exports["."].require` -> `"./dist/WebEngineTS.cjs"`. Update the mentions in `WebEngineTS/CLAUDE.md` and `README.md` (`grep -n "WebEngineTS.cjs" CLAUDE.md README.md`); no script, source or test uses the name, and no other repo does.
New test `tests/PackageEntries.test.ts`: read package.json; `main` and `exports["."].require` end in `.cjs`; both name the same file; the rollup config source (read as text) names that file as a `cjs` output; `exports["."].import` still ends in `.js`. (Do not run the build in a unit test.)
**Done when:** `npx vitest run tests/PackageEntries.test.ts` passes; `npm run build` emits `dist/WebEngineTS.cjs`; `node -e "const m=require('./dist/WebEngineTS.cjs');console.log(typeof m.GameObject)"` prints `function`.
- [ ] DW-1.1 build emits dist/WebEngineTS.cjs
- [ ] DW-1.2 `require()` returns the engine API

## Phase 2 - named and default exports
**File scope:** src/engine/index.ts; tests/PublicExports.test.ts (new)
**AC:** AC-28 (bullets 2-3)
**Risk:** normal
Steps:
- Extend the Mesh export line: `export { Mesh, SubMesh, MeshTopology, IndexFormat, type MeshCombineInstance, type MeshPrimitive } from "./core/graphics/Mesh";` and add `HideFlags` to the EngineObject export (find it with `grep -n "EngineObject" src/engine/index.ts`; `HideFlags` lives in core/EngineObject.ts).
- Import every missing name used by the default object (many are already imported for the named re-export: check the top of the file, add imports where absent) and add to the object, grouped under the existing comment sections: Space, LoadSceneMode, ScriptableObject, ExecutionOrder, getExecutionOrder, ASSET_FILE_FORMAT, AssetDatabase, parseStreamingManifest, toScenarioManifest, normalizeAssetPath, normalizeScriptPath, DEFAULT_VERTEX_SHADER, MemoryProfiler, Benchmark, Profiler, LOD, AnimatorParameterType, AnimatorConditionMode, BlendTreeType, LayoutUtility, HideFlags, MeshTopology, IndexFormat, SubMesh. Re-run the key comparison below to catch any other gap.
New test `tests/PublicExports.test.ts`: `import * as E` and `E.default`; HideFlags, MeshTopology, IndexFormat, SubMesh are defined named exports and equal the default object's entries; every key of `E` except `default` is a key of the default object and strictly equal to it (list the missing names in the failure message).
**Done when:** `npx vitest run tests/PublicExports.test.ts` passes; `npx tsc --noEmit -p tsconfig.build.json` clean; `npm run size` within budget.
- [ ] DW-2.1 four names exported
- [ ] DW-2.2 default object has every named runtime export

## Phase 3 - first frame stamped by rAF
**File scope:** src/player/player/PlayerRuntime.ts; tests/PlayerFirstFrame.test.ts (new)
**AC:** AC-28 (bullet 4)
**Risk:** normal
Steps: in the method that starts the poll (around lines 262-275, after `const baseline = Time.frameCount;`) add:
`const stamp = (): void => { if (this._firstFrameAt !== null) return; if (Time.frameCount > baseline) { this._firstFrameAt = this._now(); return; } win.requestAnimationFrame(stamp); }; if (typeof win.requestAnimationFrame === "function") win.requestAnimationFrame(stamp);`. Keep the interval poll as the fallback (its `=== null` guard stays). One short comment: why rAF.
New test `tests/PlayerFirstFrame.test.ts`: copy the helpers of `tests/PlayerRuntime.test.ts` for `makeWindow`/`makeEngine`/`runningPlayer` (do not import from it) and give the window double a `requestAnimationFrame` that queues callbacks. After `running`: advance `now` to 2010, bump `frameCount`, run the queued rAF callback, then fire the 500 ms poll at now 2500 and `measure`: `timeToFirstFrameMs` is below 2100 (frame time, not poll time). With no rAF on the double the old behaviour holds (value is the poll time). A frame count that has not moved leaves the callback rescheduling (queue length stays 1) and `_firstFrameAt` unset.
**Done when:** `npx vitest run tests/PlayerFirstFrame.test.ts tests/PlayerRuntime.test.ts` passes; `npx tsc --noEmit -p tsconfig.player.json` clean.
- [ ] DW-3.1 timeToFirstFrameMs within one frame of the first frame
- [ ] DW-3.2 fallback to the poll when rAF is absent; PlayerRuntime tests untouched

## Phase 4 - shoot.mjs finds Playwright
**File scope:** scripts/shoot.mjs; tests/ShootPlaywright.test.ts (new)
**AC:** AC-28 (bullet 5)
**Risk:** normal
Steps: `import { locatePlaywrightE2e } from "./player-smoke/locate-playwright.mjs";` and `const E2E = process.env.SHOOT_PLAYWRIGHT_DIR ?? locatePlaywrightE2e(HERE);`; drop the stale layout comment lines about `testv/` if any. The header text of shoot.mjs says what to set when nothing is found: keep it.
New test `tests/ShootPlaywright.test.ts`: read shoot.mjs as text: it imports `locate-playwright.mjs`, still honours `SHOOT_PLAYWRIGHT_DIR`, and no longer contains the literal `../../testv/virtual-lab/e2e`. Also spawn `node scripts/shoot.mjs http://localhost:1 x.png` with `SHOOT_PLAYWRIGHT_DIR` unset and assert the output has no `Cannot find module` (a "Playwright not found" message from the helper is acceptable; timeout 60 s; return early if `node` is missing).
**Done when:** `npx vitest run tests/ShootPlaywright.test.ts` passes.
- [ ] DW-4.1 workspace layout `../virtual-lab/e2e` resolves
- [ ] DW-4.2 `SHOOT_PLAYWRIGHT_DIR` still overrides

## Phase 5 - Integrator: CHANGELOG and full gate
**File scope:** CHANGELOG.md
**AC:** AC-28
Add to `### Fixed` in `[Unreleased]`: `require("WebEngineTS")` works (the CommonJS bundle is `dist/WebEngineTS.cjs`; the path in `main` and `exports.require` changed); `HideFlags`, `MeshTopology`, `IndexFormat`, `SubMesh` are importable; the default `WebEngineTS` object carries every named runtime export; the player's `timeToFirstFrameMs` is stamped by the first frame, not a poll (reads lower than before by up to 500 ms, so a stored baseline of this metric re-measures); `scripts/shoot.mjs` finds Playwright in the workspace layout.
**Done when:** `npx vitest run`, `npm run typecheck`, `npm run build` and `npm run size` pass.
- [ ] DW-5.1 CHANGELOG entry present and names the .cjs path change
- [ ] DW-5.2 full gate green
