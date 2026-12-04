# Research: R2rt — KTX2 transcode actually called at runtime (platform)

**One line:** the runtime half of R2 is already proven in two places; what is still true is that no catalog scenario asks for a `.ktx2`.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed. **Still open:** one stack run (Docker) to see the two specs green.
**Base read:** WebEngineTS `db8aa0f`, virtual-lab `9ded4f5`, ScenarioCreator `4eaaf2c` (all `ms/2` worktrees in `.workers/C`).

## Facts
1. PLAN.md §2.3 item 3 ("KTX2 transcode is never called at runtime") is **stale**. Since player isolation phase 5 the viewer sends
   `transcoderPath` (`PlayerHost.ts:75-76,157,317`), the player sets `Texture2D.ktx2TranscoderPath` (`PlayerRuntime.ts:197`).
2. Runtime proof 1: engine `scripts/player-smoke/run.mjs:175` ("KTX2 transcodes in the frame", fixture `fixtures/test.ktx2`, 16x16).
3. Runtime proof 2: `virtual-lab/e2e/tests/ktx2-render.spec.ts` (DW-5.5) builds a throwaway `e2e-` scenario that does
   `Resources.load(Texture2D, "textures/test.ktx2")` and asserts the transcoder fetch, the texture size, a compressed GPU format
   (not RGBA8) and draw calls > 0. `ktx2.spec.ts` test 2 proves the frame can fetch both transcoder files from its opaque origin.
4. Still skipped: `ktx2.spec.ts` test 3 (Benchscene3, VRAM < 150 MB) calls `test.skip` when no transcoder request is seen
   (`ktx2.spec.ts:141-146`). It stays skipped because Benchscene3 loads extensionless via `Resources.tryLoad(Texture2D, "skybox/stars_panorama")`
   (`TestScenarios/Benchscene3_solarsystem/scripts/Scenario.ts:~123`) and `Resources.preferExtension` is `null` by default
   (`Resources.ts:~217`), so `_resolvePath` (`Resources.ts:1105-1128`) takes `.jpg` first. Only the benchmark harness flips the flag.
5. ScenarioCreator rule 1 (`CLAUDE.md:60-64`) forbids toggles inside a scenario, and Benchscene3 is the benchmark scene: forcing
   `.ktx2` there would break the harness's ktx2 A/B. Everything `*.ktx2` is gitignored (`CLAUDE.md:242`); no encoder (`toktx`, `basisu`) is installed.
6. `docs/manual-browser-checks.md` §5 (lines 256-295) still says "the transcoder is never requested" and dates it 2026-08-13; it does not
   mention `ktx2-render.spec.ts`. The platform page CSP has no `unsafe-eval` (`nginx/csp.conf:38`); the player frame grants it
   (`WebEngineTS/src/player/static/player.nginx.conf:25`).

## Decisions
- **D1** Row is **mostly already fixed**; do not write a new scenario or touch Benchscene3. Rejected: forcing `preferExtension` in Benchscene3 (breaks the A/B, rule 1).
- **D2** Only landable work is a docs correction in `manual-browser-checks.md` §5 (Ukrainian) pointing at the two specs; no code.
- **D3** The remaining proof is one run of the two specs on the stack. That needs Docker; it is a lead/owner action, not a builder phase.
- **D4** Real end-to-end on a *catalog* scenario waits for a ktx2-referencing scenario: it follows N2 or a content decision (ScenarioCreator), not this row.

## Still open
Run `e2e/tests/ktx2-render.spec.ts` and `ktx2.spec.ts` against a live stack (Docker was off). Expected: render spec passes, Benchscene3 test skips with the stated reason.
