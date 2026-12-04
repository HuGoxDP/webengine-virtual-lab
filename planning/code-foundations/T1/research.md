# T1 research: which test files really pay a cold Application import inside a test
**Summary:** of the 34 files that contain `await import(`, only 8 pay the cold transform in a test or hook body; the other 26 import at module top level (collection) or only name a string.
**Supersedes** the earlier verdict (blocked: test guard): owner decision #33 answered yes, so the mechanical fix is plannable. The old facts that ClaudeTypecheckHooks and PlayerRuntime are not import cases, and that a setup file needs guarded config, still hold.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTS `db8aa0f` (ms/2), `WebEngineTSEditor` not involved.

1. `vitest.config.ts:10-11`: `testTimeout` and `hookTimeout` are both 30_000. The comment above them already says several files `await import()` the whole engine inside a test or hook.
2. `grep -lE "await import\(" tests/*.ts` gives exactly 34 files. That is the row's "34". Only 9 of them import `core/Application`, and one of those (RenderTextureFrame.test.ts:80) does it at top level.
3. Top-level `const { X } = await import(...)` runs while the file is collected. No test timeout covers collection, so it cannot cause the T1 flake. 25 files do only that (RenderTextureFrame is the 26th: top level plus one in-body `Mesh` import at :160, which is already loaded by its static imports).
4. The 8 files that import inside a helper called from `test`, `beforeEach` or `afterEach` bodies, so the first test (or its hook) is charged for the 10-30 s transform:
   ApplicationCaptureFrame (:68, :75, :133), ApplicationDisposeInput (:75), CameraTargetTexture (:55, :68), DestroyBeforeRender (:68), LoopFrameIntegrity (:80), PhysicsResetOnDispose (:65, :69, :73), RenderBackend (:82, :210, :226), TimeResetOnDispose (:60, :64).
5. The other 26: AssetCacheSharing AssetIdentityLifetime CubemapFromTexture DiagnosticsPolicy GetUrlReleasesUnused MaxSizeScope ModelSubAssets ModuleHookInstallation PrimitiveWinding RenderSettingsSerialization RenderTexture RenderTextureFrame RenderTextureMaterial RenderTextureMemory RenderTextureReadback ResourceReload ResourcesSourceLifetime RichTextLineHeight ScenarioEngineModuleUrl (only text inside a template string) SecondUvSet SourceVramParity StandaloneBundle (already inside `beforeAll`) TextureColorSpace TextureOrientation TextureStreaming TintCacheLifetime (all `.test.ts`).
6. Counts today, per file (tests / `expect(` calls): ApplicationCaptureFrame 8/19, ApplicationDisposeInput 5/12, CameraTargetTexture 9/33, DestroyBeforeRender 4/10, LoopFrameIntegrity 4/7, PhysicsResetOnDispose 3/15, RenderBackend 10/26, TimeResetOnDispose 2/8 (grep counts, to be re-taken by the builder).
7. The first import today runs after `beforeEach` has installed DOM stubs (`installDomStubs`). After the change it runs in `beforeAll`, before any stub. `Application.ts` touches `window`/`document` only inside methods (:423, :464, :736), and RenderTextureFrame already imports Application at top level with no stub, so no import-time DOM access is expected. The builder proves it per file (isolated run).
8. The row also names `PlayerRuntime` DW_3_2 and `ClaudeTypecheckHooks`. Neither contains `import(`. PlayerRuntime has no dynamic import; ClaudeTypecheckHooks calls `spawnSync("node", ...)` (:52, :67). Moving imports cannot fix them. Not in this plan.

## Decisions
- D1: change only the 8 files of fact 4 (rejected: all 34; 26 of them have nothing in a test body, so the edit would be churn in guarded files).
- D2: add one top-level `beforeAll` per file that awaits the same imports the file already uses; helpers and test bodies stay untouched (rejected: rewriting `loadApplication` to return a cached variable, which touches every call site).
- D3: never change `testTimeout`, `hookTimeout` or add `skip` (the row forbids it).
- D4: PlayerRuntime and ClaudeTypecheckHooks stay open as a separate diagnosis (rejected: pretending T1 fixes them).

## Still open
- Whether a `beforeAll` helps enough: hookTimeout equals testTimeout (30 s), so the gain is a separate 30 s budget for the import, not more total time. The regression run in plan phase 1 decides.
- Owner #33 says "34 files"; this plan touches 8. The exception commit stays inside the listed set.
