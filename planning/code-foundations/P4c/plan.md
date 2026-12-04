# Plan: P4c — the catalog names the engine; the viewer uses it

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. `useEngine` is synchronous and no `await` is added before it (viewer-lifecycle.spec.ts calls `host.cb()` one tick after start).


**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M, two phases of about 220 and 240 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** nothing tells the viewer which engine a scenario was built for, and the viewer builds its `PlayerHost` before it knows the scenario. **Success:** a scenario with an installed engine plays on it, any other plays exactly as today. Research: `code-foundations/P4a/research.md` facts 2 to 4, D3, D5, D10, D12.

## Constraints
- Guarded and unchanged: `player-config.spec.ts`, `viewer-lifecycle.spec.ts`, `viewer-lti.spec.ts`, `viewer.component.spec.ts`, all e2e. `player-config.ts` is not edited.
- New code names no engine version.

## Chosen Approach
The backend adds `engine` to public items; a pure frontend function validates the pair; the viewer creates the host once the item is known. **Fallback:** `engine: null` everywhere is today's behaviour.

## Rejected Approaches
- **Resolving in the browser:** it cannot see the volume. **Mutating a live host:** its URLs are readonly (fact 2).

## Implementation Phases

### Phase 1: backend API
**Skills:** code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/engine-items.js, backend/routes/catalog-public.js, backend/routes/catalog-admin.js, backend/test/unit/engine-items.test.js, backend/test/integration/engine-items.test.js
**AC:** MS-3 (to be assigned): `GET /api/catalog`, `GET /api/catalog/:id` and the draft preview carry `engine` (an installed match or `null`); the admin list carries `engineResolved` and `engineWarning`.
**Risk:** normal

**Goal:** expose the resolved engine without a migration.
**Scope:**
- IN `engine-items.js` (pure, imports P4a's `engines.js`): `engineForItem(builtFor, installed)` returns `null` or `{version, engineUrl, playerUrl}`; `toPublicItem(row, installed)` returns a copy of the row without `builtFor` and with `engine`; `toAdminRow(row, installed)` returns a copy with `engineResolved` (version or `null`) and `engineWarning` (`null`, or `Рушій <manifestEngineVersion> не встановлено; сценарій піде на рушії платформи` when `manifestEngineVersion` is a non-empty string and nothing resolves).
- `catalog-public.js`: `s.manifest_engine_version AS "builtFor"` in `ITEM_COLUMNS`; `await listInstalled()` once per request; the list, the by-id item and the preview item go through `toPublicItem`; `versionPreview` selects `engine_version` with the version row and uses **that** as `builtFor`. `related` is unchanged.
- `catalog-admin.js`: only `GET /api/admin/scenarios` maps its rows through `toAdminRow`. The `from-archive` answer is unchanged.
- OUT: frontend, `scenario-rows.js`.

**Edge cases:** no built-for gives `engine: null` and no warning; a garbage version gives `null` and the warning; an unreadable store gives `null` everywhere, never a 500; a preview of a version built for another minor than the current one uses the preview's.
**Produces:** item field `engine: {version: string, engineUrl: string, playerUrl: string} | null`.
**Done when:**
- [ ] DW-1.1: unit: `engineForItem` for exact, higher patch, only an older patch, another minor, garbage and `null`; URLs equal `engineUrls(version)`.
- [ ] DW-1.2 (dirty): unit: `toPublicItem` output has no `builtFor` key and no string containing `/srv`; the input row is not mutated.
- [ ] DW-1.3: unit: `toAdminRow` warning text for an unresolved version, `null` for none and for a resolved one.
- [ ] DW-1.4: integration (returns early without a database; `ENGINE_ROOT` set to a temp dir before requiring the server): list, by-id and `?version=` answers carry the expected `engine`, and the preview follows the version row.

**Done when (command):** `cd backend && node --test test/unit/engine-items.test.js test/integration/engine-items.test.js`

### Phase 2: viewer
**Skills:** code-foundations:welc-legacy-code
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: frontend/src/app/player/player-engine.ts, frontend/src/app/player/player-engine.spec.ts, frontend/src/app/models/scenario.model.ts, frontend/src/app/pages/viewer/viewer.component.ts, frontend/src/app/pages/viewer/viewer-engine.spec.ts
**AC:** MS-3 (to be assigned): a scenario with `engine` plays through that engine and player; one without plays through `ENGINE_URL` and `PLAYER_URL` as before.
**Risk:** risk

**Goal:** the host follows the scenario.
**Scope:**
- IN `scenario.model.ts`: `engine?: { version: string; engineUrl: string; playerUrl: string } | null` on `ScenarioCatalogItem`.
- `player-engine.ts`: `playerEngineFor(item: Pick<ScenarioCatalogItem, 'engine'>): { engineUrl: string; playerUrl: string }`. The item's pair is used only when `engineUrl` matches `^/engine/(V)/WebEngineTS\.standalone\.js$`, `playerUrl` matches `^/player/(V)/player\.html$` with `V = [0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?`, and both captured versions equal `engine.version`. Otherwise `{ engineUrl: ENGINE_URL, playerUrl: PLAYER_URL }`.
- `viewer.component.ts`: the construction at `:199` moves into a private `useEngine(scenario)`: compute the pair; return when a host exists and its remembered pair is equal; otherwise dispose the old host, build the new one through `createPlayerHost` with the same callbacks and `TRANSCODER_PATH`, remember the pair. `openScenario` calls it after the token check and the `scenarioUrl` check, immediately before `startLoading`, so it precedes the download. `ngAfterViewInit` keeps the WebGL2 probe first and no longer builds a host. `restart()` is unchanged.
- OUT: `player-config.ts`, the admin test run, e2e.

**Edge cases:** hostile or mismatched URLs fall back to the constants; a lookup that fails builds no host; leaving during the download disposes exactly one host; changing the route from one scenario to another disposes the old host only when the pair differs.
**Done when:**
- [ ] DW-2.1 (dirty): spec: a valid pair is returned; no `engine`, `null`, `https://evil/x.js`, `/engine/../WebEngineTS.standalone.js`, `/engine/0.2.0/x.js`, a pair with two different versions and a pair that differs from `engine.version` all give the constants.
- [ ] DW-2.2: spec on the viewer with a fake `createPlayerHost`: an item with a pair builds the host with it, before `downloadScenarioZip` is called.
- [ ] DW-2.3 (dirty): spec: scenario A with pair 1, then B with pair 2 through the route: the first host is disposed once, `load` is called on the second; A then B with the same pair: one host, no dispose; a rejected lookup: no host and the error screen.
- [ ] DW-2.4: the guarded viewer and player specs pass unchanged.

**Done when (command):** `cd frontend && npx ng test --watch=false`

## Test Coverage
**Level:** 100% of the new routines; both changed viewer paths.

## Test Plan
- [ ] DW-1.*, DW-2.*; `engine-items.test.js` (unit), `player-engine.spec.ts` and `viewer-engine.spec.ts` fail on the base.
- [ ] Integration: DW-1.4. Manual (Docker on, P4b): play one scenario on an imported engine, one on the default.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| No guarded spec needs a host before the lookup ends | medium | 2 (run the suite after the move alone) | stop and report; do not edit a spec |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Host after lookup | host per load, mutable URLs | research D10 | 2 |

## Notes
- Row predecessor: P4a. Real playback needs P4b. Serial files: `catalog-public.js`, `catalog-admin.js`, `viewer.component.ts`.
