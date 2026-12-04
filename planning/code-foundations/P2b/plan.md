# Plan: P2b — "Підготувати урок", storage.persist(), install manifest

**Created:** 2026-11-30
**Status:** blocked on P2s
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M, ~280 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Requirements for the rewrite after the spike (fresh review 2026-11-30)
The text below this section is the old draft. It is **not** buildable; after P2s it is rewritten to meet every line here.
1. Which files are stored, where and by whom follows the case P2s found to work; no file is "warmed" in a way the spike did not prove.
2. `prepareLesson` also stores the app shell, `/api/catalog/<id>` and the cover of every chosen scenario; without them the page does not start offline.
3. Engine and player URLs come from `playerEngineFor(item)` (P4c).
4. Playback offline is proved by a real-browser check before the UI lands, not recorded after it.
5. `offline.component.spec.ts` is in the file scope of the UI phase.
6. `frontend/public` does not exist: static files go under `frontend/src/assets`; `manifest.webmanifest` gets an explicit content type in nginx.
7. The player frame keeps its opaque origin; nothing weakens the sandbox without an owner decision.

## Context
Second of P2. Needs P2a and P4c (the item's `engine` pair). Research `code-foundations/P2a/research.md` facts 5, 7, D4, D5, D6.

## Constraints
New files only, vitest specs for logic. Ukrainian UI. No new dependency. Frame isolation untouched (no `allow-same-origin`).

## Implementation Phases

### Phase 1: lesson preparation logic
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** P2a Phase 2, P4c Phase 2
**File scope:** virtual-lab: frontend/src/app/services/lesson-prep.ts, frontend/src/app/services/lesson-prep.spec.ts
**AC:** MS-3 (to be assigned): `prepareLesson(items, deps)` fetches each scenario's archive and its engine, player and basis files, stops cleanly on a full disk, and requests persistence.
**Risk:** risk

**Goal:** one function with injected `fetch`, `caches`, `storage` so it runs in vitest.
**Scope:** IN: `prepareLesson(items: ScenarioCatalogItem[], deps, onProgress)`; per item: URL list = `item.scenarioUrl`, `playerEngineFor(item).engineUrl`, `.playerUrl`, `/assets/basis/basis_transcoder.js`, `/assets/basis/basis_transcoder.wasm`; archive goes `cache.put` through the page's `fetch` (the SW also stores it), the other files are fetched with `{cache: 'force-cache'}` (D4); before starting: `deps.storage.estimate()` free space must exceed sum of `archiveBytes` x 1.2 else a result `{ok:false, reason:'quota'}`; after success `deps.storage.persist?.()`; a failed file marks that scenario failed and continues; returns `{prepared: id[], failed: {id, reason}[], persisted: boolean}`. `forgetLesson(items, deps)` deletes the archive cache entries. OUT: components, a catalog route.
**Edge cases:** `persist` missing (Safari old) yields `persisted:false`; `estimate` missing skips the check; an item without `scenarioUrl` is failed `no-archive`; streamed-only scenario (manifest) is failed `streamed` (not supported offline, documented).
**Done when:**
- [ ] DW-1.1: spec with fakes covers success, partial failure, quota refusal.
- [ ] DW-1.2: dirty spec: network error on the engine file marks only that scenario failed and the others still prepare.
**Done when (command):** `cd virtual-lab/frontend && npx ng test --watch=false`

### Phase 2: UI, web app manifest, spike note
**Skills:** none -- Angular component and static manifest, no matching skill
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: frontend/src/app/pages/offline/offline.component.ts, frontend/src/app/app.routes.ts, frontend/public/manifest.webmanifest, frontend/src/index.html, frontend/angular.json, docs/offline.md
**AC:** MS-3 (to be assigned): a teacher opens `/offline`, ticks scenarios, presses «Підготувати урок», sees progress and the persistence result; the page is installable.
**Risk:** normal

**Goal:** the user-facing half.
**Scope:** IN: route `offline` (lazy, standalone component) listing the catalog with checkboxes; button; progress per scenario; a line stating whether storage is persistent; web app manifest (`name`, `short_name`, `start_url: "/"`, `display: standalone`, icons only from files that exist under `src/assets/brand`); `<link rel="manifest">` in `index.html`; `docs/offline.md` in Ukrainian: what is stored, the Safari 7-day rule, how to test offline (DevTools Network offline) and the manual spike checklist of D4 (play a prepared lesson offline; record whether the engine and player load). OUT: «Що нового» in `docs/self-host.md` (pinned by tests).
**Edge cases:** no `serviceWorker` support shows an explanation instead of the button; the nginx `app.routes.spec.ts` guard on routes: add the route without editing that spec (check it still passes).
**Done when:**
- [ ] DW-2.1: component spec renders the list and calls `prepareLesson` with the ticked items.
- [ ] DW-2.2: `app.routes.spec.ts` still passes unmodified.
**Done when (command):** `cd virtual-lab/frontend && npx ng test --watch=false`

## Test Coverage
Logic 100%; component happy and unsupported-browser paths.

## Test Plan
vitest. The offline playback check is manual (docs/offline.md checklist), recorded as the spike result.

## Notes
Serial files: `frontend/angular.json` and `app.routes.ts`. Safari behaviour needs a real device: owner/hardware step.
