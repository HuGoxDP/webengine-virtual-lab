# BH1-DE2 plan: readPixels negative source origin, screen-camera LOD

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. **Spec:** MS-3 AC-30 (DEBT D-20261130T1030Z-63, D-20261201T0915Z-81). **Research:** research.md.
Rule: existing tests are never modified; new test files only. No spec "Test edits" item applies.
**Parallelism:** phases 1 and 2 are independent (different files) and can run in parallel; phase 3 last. **Hub files:** `src/engine/core/Application.ts` (BH1-E1a loop, BH1-DE1 `dispose`; this row touches `_render` only), `CHANGELOG.md`.

## Phase 1 - readPixels advances the destination for a clipped source (DEBT -63)
**File scope:** src/engine/core/graphics/Texture2D.ts (`readPixels`); tests/ReadPixelsNegativeSource.test.ts (new)
**AC:** AC-30 (bullet 1)
**Risk:** normal
Steps: in `readPixels`, right after `srcLeft/srcTop/srcRight/srcBottom`, add `const dx = destX + (srcLeft - source.x); const dy = destY + (srcTop - source.y);` and use `dx`/`dy` in place of `destX`/`destY` for `left`, `top`, `skipX`, `skipY`. Update the clip comment by one line (a source clipped at the front moves the destination by the same amount). No other change.
New test: reuse the hook pattern of `tests/RenderTextureReadSource.test.ts` (an (x, y)-addressed `RenderTexture._readHook` that records its arguments; the pixel value encodes the source x,y). Cases on a 4x2 target and a 4x2 texture: `Rect(-2, 0, 4, 2)` at (0, 0): hook gets x 0, width 2; texture column 2 holds the target's column 0 and columns 0-1 stay untouched; `Rect(-2, 0, 4, 2)` at (1, 0): written at columns 3.. (clipped to the texture width, width 1); `Rect(0, -1, 4, 2)` at (0, 0): the first target row lands in texture row 1; `Rect(-2, 0, 4, 2)` at destX -3: dx = -1, so skipX 1 and the hook gets x 1 (width 1), texture column 0 holds target column 1; assert both the hook args and the pixels; `Rect(1, 0, 2, 1)` fully inside gives the same result as before (no shift); a source wholly outside the target (x <= -width) writes nothing and does not call the hook.
**Done when:** `npx vitest run tests/ReadPixelsNegativeSource.test.ts tests/RenderTextureReadSource.test.ts tests/RenderTextureReadback.test.ts` passes; `npx tsc --noEmit -p tsconfig.build.json` clean.
- [ ] DW-1.1 `source.x = -2` writes target column 0 at `destX + 2`
- [ ] DW-1.2 y behaves the same
- [ ] DW-1.3 sources inside the target unchanged (old tests green)

## Phase 2 - screen camera selects its own LOD (DEBT -81)
**File scope:** src/engine/core/Application.ts (`_render`, line ~1126 and its comment); tests/LODScreenCameraDestroyedTarget.test.ts (new)
**AC:** AC-30 (bullet 2)
**Risk:** normal
Steps: change `if (drewTarget && screenCamera !== Camera.main) LODGroup._selectFor(screenCamera);` to `if (screenCamera !== Camera.main) LODGroup._selectFor(screenCamera);`. Fix the comment above it (the selection is for a screen camera that is not `Camera.main`, whether or not a target was drawn). `drewTarget` stays in use or is removed if now unused (tsc `noUnusedLocals`).
New test: copy the scaffolding (DOM stubs, recording backend, `frame`, `makeGroup`, `cameraAt`, `target`) from `tests/LODGroupTargetCamera.test.ts`, do not import from it. Cases: main camera (tagged MainCamera, near the group) with a render target that is then destroyed, plus a second untargeted camera far from the group: the screen draw recorded by the backend sees the far level (the LOD the second camera would pick), not main's near level; with main and the second camera both without targets and main as the screen camera nothing changes; with a live target on main plus a second screen camera the existing result holds (target sees main-relative level, screen sees its own, state after frame is the screen camera's).
**Done when:** `npx vitest run tests/LODScreenCameraDestroyedTarget.test.ts tests/LODGroupTargetCamera.test.ts tests/LODGroup.test.ts` passes; tsc clean.
- [ ] DW-2.1 second screen camera draws its own LOD when main's target was destroyed
- [ ] DW-2.2 no-target and live-target frames unchanged

## Phase 3 - Integrator: CHANGELOG and full gate
**File scope:** CHANGELOG.md
**AC:** AC-30
Add to `### Fixed` in `[Unreleased]`: `Texture2D.readPixels` with a source rectangle that starts before the target (negative x or y) now places the copied pixels where they belong instead of shifting them; a screen camera other than `Camera.main` draws its own LOD level after `Camera.main`'s render target was destroyed.
**Done when:** `npx vitest run` and `npm run typecheck` pass.
- [ ] DW-3.1 CHANGELOG entry present
- [ ] DW-3.2 full suite and typecheck green
