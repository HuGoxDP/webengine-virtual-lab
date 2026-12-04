# BH1-Ed1 plan: handles, rotate conjugation, pan

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. **Spec:** MS-3 AC-31 (hidden-close). Repros: `planning/code-foundations/BH1/repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-0.mjs`, `-r1-2.mjs`.
Rule: no edit to `app/e2e/run.mjs`; new check files under `app/e2e/checks/` only. No engine tarball change.
Parallelism: phases 1, 2, 3 touch different files and can run in parallel. No hub files with other MS-3 rows.
Build used by checks: `cd app && MSYS_NO_PATHCONV=1 npx ng build --base-href /editor/`, serve `dist` on a free port (not 8044); checks run as `node app/e2e/checks/<file>.mjs <editor-url>` using `app/e2e/lib/harness.mjs` (pattern: `checks/C4r7.mjs`).

## Phase 1: rotate conjugation
**File scope:** `app/src/app/scene-view/space.ts`, `app/e2e/checks/BH1Ed1Space.mjs` (new)
**AC:** AC-31 (rotate)  **Risk:** normal
Steps: `engineQuatToThree` returns `new THREE.Quaternion(-q.x, -q.y, q.z, q.w)`; `threeQuatToEngine` returns `{ x: -q.x, y: -q.y, z: q.z, w: q.w }`; fix the doc comment (reflection through z=0 negates the x and y of the vector part). Grep callers in `app/src`; none may pre-negate.
Check: pure node script importing three from `app/node_modules`, same as the repro (X, Y, Z at 30 degrees: drawn up vector under a (1,1,-1) root equals the handle up), plus assert the text of `space.ts` contains `-q.x, -q.y, q.z, q.w` in both helpers.
**Done when:** `node app/e2e/checks/BH1Ed1Space.mjs` exits 0; `cd app && npx tsc -p tsconfig.json` clean.
- [ ] DW-1.1 both helpers use (-x,-y,z,w)
- [ ] DW-1.2 check passes for X, Y, Z
- [ ] DW-1.3 no caller compensates for the old form

## Phase 2: drag back to the start leaves the start pose
**File scope:** `app/src/app/scene-view/transform-handles.ts`, `app/e2e/checks/BH1Ed1DragBack.mjs` (new)
**AC:** AC-31 (one undo entry, start pose)  **Risk:** normal
Steps in `_applyDelta`: rotate branch, replace `if (Math.abs(angle) < ANGLE_EPS || sin < ANGLE_EPS) return;` with `const dq = sin < ANGLE_EPS ? new Quaternion(0, 0, 0, 1) : new Quaternion(delta.x, delta.y, delta.z, delta.w);` and keep the write loop. Scale branch: delete the `return` taken when all ratios are within SCALE_EPS of 1 (the loop then writes start scale and position). Leave `_movedBetween` and release as they are.
Check (Playwright): seed one cube, select, press E, Ctrl-drag the ring +15 degrees then back to 0 and release; assert rotation equals start, undo depth unchanged, dirty false. A drag released at +15: one undo entry, rotation 15. Same for scale with snap.
**Done when:** build and serve as above, `node app/e2e/checks/BH1Ed1DragBack.mjs <url>` exits 0; tsc clean.
- [ ] DW-2.1 drag back writes the start pose, no undo entry
- [ ] DW-2.2 drag to a new pose: one undo entry, pose written
- [ ] DW-2.3 scale branch behaves the same

## Phase 3: pan direction
**File scope:** `app/src/app/scene-view/scene-view-controller.ts`, `app/e2e/checks/BH1Ed1Pan.mjs` (new)
**AC:** AC-31 (pan)  **Risk:** normal
Steps in `case 'pan'`: `d = { x: -right.x * dx * k, y: dy * k, z: -right.z * dx * k }` with k = `this._panPerPixel`; fix the comments. Check: MMB drag 100 px right and 50 px down on the canvas; the projected screen position of the origin moves right and down (read as in `Ed1-sceneview-shell-r1-2.mjs`).
**Done when:** build and serve, `node app/e2e/checks/BH1Ed1Pan.mjs <url>` exits 0; tsc clean.
- [ ] DW-3.1 content moves with the cursor on both axes
- [ ] DW-3.2 View tool uses the same path

## Phase 4: Integrator
No editor CHANGELOG unless `WebEngineTSEditor/CHANGELOG.md` exists (then add Fixed lines). Full gate: `cd app && npx tsc -p tsconfig.json`, production build, `node e2e/run.mjs <url>` (U-7, inside `editor-e2e.lock`), the three new checks.
- [ ] DW-4.1 run.mjs green
- [ ] DW-4.2 new checks green
