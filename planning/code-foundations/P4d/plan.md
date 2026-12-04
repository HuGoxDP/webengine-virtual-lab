# Plan: P4d — engines in the storage report and in the cleanup

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Rename-back continues past `ENOENT` for a version that is already installed and attempts every entry before rethrowing.
> 2. A module-level in-process mutex around `sweepEngines`.


**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M, two phases of about 300 and 200 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** imported engines only accumulate. **Success:** an operator sees what is unused and can remove it; an engine some scenario resolves to is never removed, whatever happens during the run. Research: `code-foundations/P4a/research.md` facts 11, 12, D11.

## Constraints
- New test files only. Dry run by default: the route deletes only with `dryRun: false`, as today. Existing response fields and the `storage.gc` action keep their shape; keys are only added.
- `now` is injected everywhere; tests move `now`, never `ctime`.

## Chosen Approach
A module that moves orphans aside, loads the references again, restores what became referenced, then removes. **Fallback:** leave engines on disk.

## Rejected Approaches
- **`rm -r` in place:** a crash leaves a half engine.
- **Age of the orphan itself:** a year-old 0.2.3 becomes collectable the moment 0.2.4 arrives, while players still use its URL.

## Implementation Phases

### Phase 1: engine-gc.js
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/engine-gc.js, backend/test/unit/engine-gc.test.js
**AC:** MS-3 (to be assigned): a sweep removes only engines no built-for version resolves to, and an engine that became needed during the run is back in place when it ends.
**Risk:** risk
**Rollback:** until the final `rm` every moved engine is renamed back (on any error and after the re-check); after it, point of no return -- mitigation: re-import the release tarball with `import:engine`, or restore `engines.tar.gz` from a backup.

**Goal:** inventory, classification and sweep, with no HTTP and no SQL.
**Scope:**
- IN `inventory(root)`: `{engines: [{version, bytes, changedMs}], leftovers: [{name, changedMs}]}`. `changedMs` is the larger of `mtimeMs` and `ctimeMs` of the directory. `engines` are the valid, complete versions (P4a `isCompleteEngine`); `leftovers` are directories whose name matches `^\.(import|trash)-[0-9a-f-]{36}$`. A missing root gives empty lists; any other error throws `EngineGcUnsafe('unreadable')`. Other names are ignored and never touched.
- `classifyEngines({engines, builtFor, now, minAgeMs})`: `{referenced, orphans, tooNew}`. Throws `EngineGcUnsafe('bad-min-age')` unless `minAgeMs` is finite and at least 0, and `EngineGcUnsafe('nothing-referenced')` when `engines` is not empty and `builtFor` has no valid version. Referenced: `resolveEngine(b, versions)` equals it for some `b`. When any engine of the store (referenced or not) has `now - changedMs < minAgeMs`, every unreferenced one is `tooNew`; otherwise every unreferenced one is an orphan.
- `sweepEngines({root, loadBuiltFor, now, minAgeMs})`, async, returns `{deleted, restored, protectedByAge, recovered}` (arrays of `{version, bytes}`). Steps: (0) inventory, `loadBuiltFor()`, classify once; any `EngineGcUnsafe` is thrown before anything moves, and a store with no installed engine but with a `.trash-<uuid>` leftover also throws `nothing-referenced` when `builtFor` has no valid version; (1) recovery: in each `.trash-<uuid>` a valid, complete inner version that is not installed and that some built-for resolves to among installed and trashed versions together is renamed back; (2) inventory and classify again; (3) if there are orphans, `fsp.mkdir` `<root>/.trash-<new uuid>` and rename each orphan into it; (4) call `loadBuiltFor()` again and rename back every moved engine that some built-for resolves to among installed and moved versions together; (5) `fsp.rm` that trash directory; (6) remove the leftovers found in step 2 with `now - changedMs >= minAgeMs`.
- An error in step 3 or 4 renames every moved engine back and rethrows. Every path is built from a version that passes `isValidVersion` or from a leftover name that matches the pattern above.
- OUT: routes, SQL, importing.

**Edge cases:** empty store; a trash directory holding a version that is installed again (removed with the trash); a symlink named like a version (not complete, ignored).
**Produces:** `module.exports = { inventory, classifyEngines, sweepEngines, EngineGcUnsafe }`; `EngineGcUnsafe` has `code`.
**Done when:**
- [ ] DW-1.1: with engines 0.2.1, 0.2.3, 0.3.0 and built-for `['0.2.0']`, all old: 0.2.3 referenced, 0.2.1 and 0.3.0 orphans; with any one of the three younger than `minAgeMs`, no orphan at all.
- [ ] DW-1.2 (dirty, nothing referenced): built-for `[]` and `[null, 'x']` throw `nothing-referenced`; the store listing is unchanged, also when the only engine is inside an old `.trash-<uuid>`.
- [ ] DW-1.3 (dirty, unreadable): `inventory` and `sweepEngines` on a root that is a regular file reject with `unreadable`.
- [ ] DW-1.4 (dirty, newer than min age): a sweep with one engine younger than `minAgeMs` deletes nothing and lists the unreferenced ones under `protectedByAge`.
- [ ] DW-1.5 (dirty, reused during the run): `loadBuiltFor` that answers `['0.2.0']` until an engine has been moved and `['0.2.0','0.3.0']` from then on (the fake looks for `.trash-*` in the root): 0.3.0 is back with all three files, the other orphan is gone.
- [ ] DW-1.6 (dirty, reload fails): the same fake throws once something is in the trash: the sweep rejects and every engine is in place.
- [ ] DW-1.7 (dirty, crash between rename and rm): a root prepared with a complete `.trash-<uuid>/0.3.0` and an installed 0.2.3: built-for `['0.2.0','0.3.0']` puts 0.3.0 back and reports it as recovered; built-for `['0.2.0']` removes it when the trash is older than `minAgeMs` and leaves it when younger.
- [ ] DW-1.8 (dirty): `minAgeMs` of `NaN`, `-1` and `Infinity` throw `bad-min-age`; a sentinel file beside the root and a directory named `notes` inside it survive every test.

**Done when (command):** `cd backend && node --test test/unit/engine-gc.test.js`

### Phase 2: report and route
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: backend/engine-gc-report.js, backend/routes/storage-admin.js, backend/test/unit/engine-gc-report.test.js, backend/test/integration/engine-gc.test.js
**AC:** MS-3 (to be assigned): the storage report lists engines; the cleanup removes orphan engines only with `dryRun: false`; an unsafe engine store blocks only the engine part.
**Risk:** risk
**Rollback:** as Phase 1.

**Goal:** the operator sees and triggers it.
**Scope:**
- IN `engine-gc-report.js`: `BUILT_FOR_SQL = 'SELECT manifest_engine_version AS v FROM scenarios UNION SELECT engine_version FROM scenario_versions'`; `loadBuiltFor(query)` (all states, strings only); `engineReport({root, loadBuiltFor, now, minAgeMs})`: `{total, referenced, orphans, protectedByAge, leftovers}`, each of the first four `{count, bytes, versions: string[]}`, `leftovers` a number; `engineSweep(args)` over `sweepEngines`. Both map `EngineGcUnsafe` to `{error: code}` and any other error to `{error: 'failed'}` after `console.error`; neither rejects.
- `storage-admin.js`: `GET /api/admin/storage` adds `engines: <report>`; the dry run adds `engines: <report>`; the sweep runs engines **after** archives and previews, adds `engines: {deleted, restored, protectedByAge, recovered}` or `{error}`, and puts `engines: {deleted: [versions], restored: [versions]}` (or `{error}`) into the audit details. Archives, previews and the audit entry do not depend on the engine part.
- OUT: UI.

**Edge cases:** no engines volume: zeros; `dryRun` missing or `true`: nothing moves, no `.trash-*` appears.
**Done when:**
- [ ] DW-2.1: unit: `engineReport` counts and versions for the DW-1.1 store; `{error: 'nothing-referenced'}` for an empty list; `loadBuiltFor` drops nulls.
- [ ] DW-2.2 (dirty): unit: `engineReport` and `engineSweep` with a `loadBuiltFor` that rejects resolve to `{error: 'failed'}` and the store is unchanged.
- [ ] DW-2.3: integration (returns early without a database; `ENGINE_ROOT` and `GC_MIN_AGE_MS=0` set before requiring the server): a POST without `dryRun` leaves both engines; `dryRun: false` removes only the orphan, the referenced one stays, one `storage.gc` event names it.
- [ ] DW-2.4: the integration tests `archives-and-telemetry`, `previews`, `audit`, `route-table` and `versions-gc` pass unchanged when a database is up; the report says when it was not.

**Done when (command):** `cd backend && node --test test/unit/engine-gc-report.test.js test/integration/engine-gc.test.js`

## Test Coverage
**Level:** 100% of the new modules.

## Test Plan
- [ ] DW-1.*, DW-2.*; the unit files fail on the base.
- [ ] Integration: DW-2.3. Manual (Docker on): dry run, real run, and a scenario upload between them.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `rename` inside one volume is atomic | high | 1 | none needed, one volume by construction |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Move, re-check, remove | rm in place | research D11 | 1 |
| The newest engine's age protects all | per-engine age | research D11 | 1 |

## Notes
- Row predecessors: P4a, P4b Phase 2 (ownership of the volume). Serial file: `routes/storage-admin.js` (R8a Phase 4 edits it after this row). P4e stays blocked. risk: `premerge-queue.md`.
- A nightly backup that runs during a sweep can fail on a vanishing file, as with archives today, and is retried.
