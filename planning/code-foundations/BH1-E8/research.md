# BH1-E8 research: package surface and player

Base: WebEngineTS 7227c05. Findings: BH1/findings.md E8-player-scripts-r1-0 .. r1-4. Spec: AC-28.

## Root causes
- r1-0: `rollup.config.mjs:149` emits `dist/WebEngineTS.cjs.js` in format `cjs`, but package.json has `"type": "module"` (main line 6, `exports["."].require` line 13). Node loads a `.js` as ESM, so `require()` returns an empty module. A `.cjs` extension is always CommonJS. No script, test or doc reads the old name (grep of scripts/, src/, tests/ found none).
- r1-1: `src/engine/index.ts` exports `Mesh` (line ~173) but not `SubMesh`, `MeshTopology`, `IndexFormat` (all in graphics/Mesh.ts) nor `HideFlags` (core/EngineObject.ts), though public signatures use them.
- r1-2: the default `WebEngineTS` object (index.ts:575-689) is hand-listed and misses 20 named exports. Measured on the base by comparing `Object.keys(import * as E)` with the default object: Space, LoadSceneMode, ScriptableObject, ExecutionOrder, getExecutionOrder, ASSET_FILE_FORMAT, AssetDatabase, parseStreamingManifest, toScenarioManifest, normalizeAssetPath, normalizeScriptPath, DEFAULT_VERTEX_SHADER, MemoryProfiler, Benchmark, Profiler, LOD, AnimatorParameterType, AnimatorConditionMode, BlendTreeType, LayoutUtility (plus the four new r1-1 names once exported).
- r1-3: `PlayerRuntime.ts:266-275` stamps `_firstFrameAt` inside the 500 ms `setInterval` poll (`FPS_INTERVAL_MS`) the first time `Time.frameCount > baseline`, so the value is the poll time, 0 to 500 ms late.
- r1-4: `scripts/shoot.mjs:35` resolves `../../testv/virtual-lab/e2e` only. `scripts/player-smoke/locate-playwright.mjs` already walks up and tries `virtual-lab/e2e` and `testv/virtual-lab/e2e` (exports `locatePlaywrightE2e(startDir, env)`).

## Chosen fix
1. Rollup output `dist/WebEngineTS.cjs`; package.json `main` and `exports["."].require` -> `./dist/WebEngineTS.cjs`. `files: ["dist"]` already covers it.
2. Add the four exports to index.ts (value exports: `HideFlags`, `MeshTopology`, `IndexFormat`, `SubMesh`).
3. Add every missing name to the default object (and the four new ones). Pin with a test that compares all named runtime exports to default keys, so a future export cannot drift.
4. Player: after `running`, when `win.requestAnimationFrame` exists, schedule a rAF callback that compares `Time.frameCount` with the baseline and stamps `_firstFrameAt = this._now()` once, rescheduling until then; the interval keeps stamping as the fallback when rAF is absent (a double never overwrites: guarded by `=== null`).
5. shoot.mjs: `const E2E = process.env.SHOOT_PLAYWRIGHT_DIR ?? locatePlaywrightE2e(HERE)`.

## Rejected
- Renaming `"type"` to commonjs or dual `.cjs` files: breaks every ESM consumer.
- Generating the default object from `import * as ns`: defeats tree shaking (the object exists for UMD convenience) and adds the type-only names.
- Polling faster: still not the frame.

## Unity reference
None (packaging). Players report time-to-first-frame from the first rendered frame.

## Risks to unchanged behaviour
- Consumers that import the `.cjs.js` path directly (none found in the four repos' scripts; `release:local` copies `dist/` by directory). Verify with `grep -rn "cjs.js"` in the other repos' scripts at plan time.
- Bundle-size check (`npm run size`): the default object grows by 20 references, negligible; run it.
- Existing PlayerRuntime tests drive timers by hand; the rAF branch must be skipped when the double has no `requestAnimationFrame`.
- Hub files: `CHANGELOG.md`. `src/engine/index.ts` is touched only by this row.
