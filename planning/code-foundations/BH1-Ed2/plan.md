# BH1-Ed2 plan: picking, outline, hierarchy, inspector

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. **Spec:** MS-3 AC-32 (hidden-close). Repros: `planning/code-foundations/BH1/repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-3.mjs`, `-r1-5.mjs`, `-r1-6.mjs`.
Rule: no edit to `app/e2e/run.mjs`; new check files under `app/e2e/checks/` only. No engine tarball change.
Parallelism: phases 1-4 are independent (different files). Hub file: `hierarchy.component.ts` (BH1-Ed3, BH1-Ed4); phase 3 changes only `openMenuAt`.
Build used by checks: `cd app && MSYS_NO_PATHCONV=1 npx ng build --base-href /editor/`, serve `dist` on a free port (not 8044); checks run as `node app/e2e/checks/<file>.mjs <editor-url>` with `app/e2e/lib/harness.mjs` (pattern: `checks/C4r7.mjs`).

## Phase 1: picking ignores hidden objects
**File scope:** `app/src/app/viewport.service.ts`, `app/e2e/checks/BH1Ed2Pick.mjs` (new)
**AC:** AC-32 (picking)  **Risk:** normal
Steps: add `private static _renderable(o: THREE.Object3D): boolean` (walk `o.parent`, false if any `visible === false`). `_firstOwner`: `if (!ViewportService._renderable(hit.object)) continue;`. In the rectangle finish (code reading `this._rect` near line 729) skip owners that are not renderable.
Check: seed a rear cube, a front cube with `active:false`, a second front cube with its MeshRenderer disabled; click the front position: the rear cube is selected. Rectangle over all: only the active-and-enabled ones.
**Done when:** build and serve, `node app/e2e/checks/BH1Ed2Pick.mjs <url>` exits 0; `cd app && npx tsc -p tsconfig.json` clean.
- [ ] DW-1.1 click on a hidden object picks the one behind
- [ ] DW-1.2 rectangle skips inactive and disabled renderers

## Phase 2: outline of a mesh-less parent
**File scope:** `app/src/app/scene-view/selection-outline.ts`, `app/e2e/checks/BH1Ed2Outline.mjs` (new)
**AC:** AC-32 (outline)  **Risk:** normal
Steps: in `_split`, for an object with no own mesh but mesh descendants, push each visible mesh descendant into `meshed` (an object with its own mesh stays as is). `_rebuild`/`_draw` need no change: each proxy copies its source's `matrixWorld` and geometry.
Check: parent at (10,0,0), child cubes at local (-2,0,0) and (3,0,0): through the debug probe (or outlined pixels around both projected centres) both children are covered and nothing at the parent pivot.
**Done when:** build and serve, `node app/e2e/checks/BH1Ed2Outline.mjs <url>` exits 0; tsc clean.
- [ ] DW-2.1 each mesh descendant has a proxy at its own world pose
- [ ] DW-2.2 outline of an object with its own mesh unchanged

## Phase 3: right-click keeps the selection
**File scope:** `app/src/app/panels/hierarchy/hierarchy.component.ts`, `app/e2e/checks/BH1Ed2Hier.mjs` (new)
**AC:** AC-32 (hierarchy)  **Risk:** normal (hub file)
Steps: in `openMenuAt`: `if (target && !this.selection.selectedSet().has(target)) this.selection.select(target);`. Check `_buildItems`: Delete, Duplicate, Cut, Copy must use `this.selection.toArray()`; fix any that close over `[target]`.
Check: Ctrl-select three rows, right-click one, Duplicate: six objects. Right-click an unselected row: selection becomes that row.
**Done when:** build and serve, `node app/e2e/checks/BH1Ed2Hier.mjs <url>` exits 0; tsc clean.
- [ ] DW-3.1 multi-selection survives right-click
- [ ] DW-3.2 Delete/Duplicate act on all selected

## Phase 4: Inspector keeps the typed Euler
**File scope:** `app/src/app/panels/inspector/inspector.component.ts`, `app/e2e/checks/BH1Ed2Euler.mjs` (new)
**AC:** AC-32 (inspector)  **Risk:** normal
Steps: add `private _typed: { go: GameObject; e: EulerDeg; q: Quaternion } | null` and a `_typedRev` signal read by `rot`. `rot` computed: if `_typed.go === go()` and `abs(dot(_typed.q, localRotation)) > 1 - 1e-9` return `_typed.e`, else `_quatToEulerDeg`. `onRot`: base = `this.rot()`; edited axis replaced; `q = _eulerDegToQuat(e)`; set `_typed`; bump `_typedRev`; write `localRotation = q`.
Check: type Y=270: field reads 270; then X=100: Y stays 270, Z as typed; after a gizmo or undo change the field shows the canonical value.
**Done when:** build and serve, `node app/e2e/checks/BH1Ed2Euler.mjs <url>` exits 0; tsc clean.
- [ ] DW-4.1 Y=270 reads 270
- [ ] DW-4.2 a single-axis edit leaves the other typed axes as typed
- [ ] DW-4.3 an outside rotation change shows the canonical value

## Phase 5: Integrator
No editor CHANGELOG unless `WebEngineTSEditor/CHANGELOG.md` exists. Full gate: `cd app && npx tsc -p tsconfig.json`, production build, `node e2e/run.mjs <url>` (U-7, inside `editor-e2e.lock`), the four new checks.
- [ ] DW-5.1 run.mjs green
- [ ] DW-5.2 new checks green
