# Plan: R8a — cleanup of the streamed asset store (virtual-lab)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. URL rule: the URL up to the first `?` or `#` goes through `storePath`; no `%`, backslash, control character or `..` after the shard; its last two segments match `OBJECT_KEY` and the shard equals the first two digits of the name; otherwise `bad-url`. The raw scan runs on the file text and on `JSON.stringify(parsed)`. One DW per form.
> 2. Every top-level regular file whose name ends in `.json`, in any case and whatever the rest of the name, is a manifest. DW: a Cyrillic name and a name with a space.
> 3. `OBJECT_KEY` matches in every `manifest_url` and `scenario_url` join the reference set; a `manifest_url` that contains `/a/` but does not start with it throws `unknown-manifest-url`. `loadManifestUrls` selects both columns.
> 4. Immediately before each rename `lstat` the file; a changed `ctimeMs`, `mtimeMs` or size, or not a regular file: abort and rename everything back. `--delete` is refused until R8b Phase 3 has landed. DW: an orphan rewritten from inside `loadManifestUrls` after classification.
> 5. Step 0: a `.trash-*` containing any file counts as an object for `no-manifests` and `nothing-referenced`. DW.
> 6. Lock: a uuid in `owner.txt`; `.lock` is removed only while it holds our uuid; `assertHeld()` before step 5 (failure: rename back, reject); a failed owner write removes `.lock`.
> 7. The script calls `pool.end()` in `finally`.


**Created:** 2026-11-30
**Status:** draft (deletes data; third review required before it is built)
**Complexity:** complex
**Review cadence:** 1
**Check-ins:** quiet
**Size:** L, four phases of about 130, 270, 300 and 120 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** `/srv/assets` only grows. **Success:** the operator can see and reclaim what no manifest names; an object a manifest names is never removed, and a store the code does not fully understand is not touched. Research: `code-foundations/R8a/research.md`. Read it first.

## Constraints
- New test files only; `import-release-assets.test.js` passes unchanged. No migration, no npm dependency.
- Deleting is a dry run unless `--delete` is given. `now` is injected; tests move `now`, never `ctime`.
- Everything works on a root passed in, so the tests run on a temp dir without Docker.
- Operator messages in Ukrainian, comments in English.

## Chosen Approach
Shared manifest reader, fail-closed classifier, a locked sweep that moves, re-checks and removes, run as root in the container; the API only reports. **Fallback:** the store keeps growing, as today.

## Rejected Approaches
- **Deleting from the API:** the process cannot write the store (research fact 11). **Skipping manifests it cannot read:** deletes their objects.

## Implementation Phases

### Phase 1: asset-manifest.js, one home for the URL list
**Skills:** code-foundations:cc-refactoring-guidance
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/asset-manifest.js, backend/scripts/import-release-assets.mjs, backend/test/unit/asset-manifest.test.js
**AC:** MS-3 (to be assigned): the importer and every later tool read a manifest's URLs through the same two functions.
**Risk:** risk

**Goal:** a pure move, behaviour unchanged.
**Scope:**
- IN: `urlHolders(manifest)` is the expression of the script, literally: `[...(manifest.scripts ?? []), ...(manifest.assets ?? []), ...(manifest.assets ?? []).flatMap(a => a.lods ?? [])].filter(entry => typeof entry.url === 'string')`. `storePath(url)` is moved with its comment. The script imports both and loses its own copies.
- OUT: any other change of the script (R8b).

**Produces:** `module.exports = { urlHolders, storePath }`.
**Done when:**
- [ ] DW-1.1: `urlHolders` on a manifest with two scripts, one asset with a `url`, one asset with two `lods` and one without either returns the five holders in script, asset, lod order, as the same objects (a write to one is visible in the manifest).
- [ ] DW-1.2 (dirty): `storePath`: `../objects/aa/x.js` and `objects/aa/x.js` give `objects/aa/x.js`; `x.js`, `objects/zz/x.js` and an empty string throw.
- [ ] DW-1.3: the script's source no longer contains `function storePath` or `flatMap(a => a.lods`; `import-release-assets.test.js` passes unchanged.

**Done when (command):** `cd backend && node --test test/unit/asset-manifest.test.js test/unit/import-release-assets.test.js`

### Phase 2: asset-gc.js, read-only classification
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: backend/asset-gc.js, backend/test/unit/asset-gc.test.js
**AC:** MS-3 (to be assigned): the classification names as orphans only objects no manifest mentions and refuses any store it does not fully understand.
**Risk:** risk

**Goal:** what is referenced, what is not, or a refusal.
**Scope:**
- IN: `ASSET_ROOT = process.env.ASSET_ROOT || '/srv/assets'`; `OBJECT_KEY = /^[0-9a-f]{2}\/[0-9a-f]{64}\.[A-Za-z0-9]{1,10}$/`; `class AssetGcUnsafe extends Error` with `code`; `parseMinAge(raw)`: `undefined` and `''` give 3600000, otherwise a finite number of at least 0, else `AssetGcUnsafe('bad-min-age')`.
- `readReferences(root, manifestUrls)`, async: returns `{keys: Set, newestMs, manifests: number}`. Top-level entries by `lstat`: files named `<id>.json` are manifests; the directory `objects`; names matching `^\.(import|trash)-[0-9a-f-]{36}$` and `.lock` are ours and skipped; other plain files are skipped; any other directory, and a link named `*.json` or `objects`, throws `unknown-entry`. Each manifest is read and parsed (`bad-manifest` on any error); it must be an object whose `scripts` and `assets` are absent or arrays of objects, and each `lods` absent or an array of objects (`bad-manifest`); a `baseUrl` key throws `base-url`; `urlHolders` each through `storePath`, a throw becomes `bad-url`; keys are the two last segments. Added to them: every match of `[0-9a-f]{2}\/[0-9a-f]{64}\.[A-Za-z0-9]{1,10}` in the raw text. `newestMs` is the largest `max(mtimeMs, ctimeMs)` of the manifests.
- `manifestUrls` are the non-null `scenarios.manifest_url` values: one that starts with `/a/` must match `^\/a\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})\.json$` (`unknown-manifest-url`) and its file must be among the manifests (`missing-manifest`); other values are ignored.
- `classifyAssets({root, manifestUrls, now, minAgeMs})`, async: `{referenced, orphans, tooNew, leftovers}`; the first three hold `{key, sha256, bytes, changedMs}`. A missing root gives empty lists when no `manifestUrls` entry starts with `/a/`. Objects are the regular files of `objects/<shard>/` whose `<shard>/<name>` matches `OBJECT_KEY`; everything else there is ignored and never deleted. With at least one object, no manifest throws `no-manifests` and an empty key set throws `nothing-referenced`. An unreferenced object is `tooNew` when it is younger than `minAgeMs` **or** the newest manifest is; otherwise an orphan. `leftovers` are the `.import-` and `.trash-` directories with their age.
- OUT: deleting, SQL.

**Edge cases:** a manifest naming an absent object (allowed, it is not the cleanup's problem); upper-case shards (ignored); a read error other than `ENOENT` of the root throws `unreadable`.
**Produces:** `module.exports = { ASSET_ROOT, OBJECT_KEY, AssetGcUnsafe, parseMinAge, readReferences, classifyAssets }`.
**Done when:**
- [ ] DW-2.1: two manifests whose objects are named **only in `lods`** and in `scripts`, sharing one object, plus one unnamed object, all old: three referenced, one orphan. One manifest younger than `minAgeMs`: no orphan, one `tooNew`.
- [ ] DW-2.2 (dirty, unreadable manifest): invalid JSON, `[]`, `{"assets":{}}`, `{"assets":[null]}`, a directory named `x.json` each make it throw the code given above and name the file in the message.
- [ ] DW-2.3 (dirty, nothing referenced): objects with no manifest throw `no-manifests`; a manifest without any URL throws `nothing-referenced`.
- [ ] DW-2.4 (dirty): a holder `objects/zz/x.js` throws `bad-url`; `baseUrl` throws `base-url`; a `manifestUrls` entry `/a/gone.json` throws `missing-manifest` and `/a/x/y.json` throws `unknown-manifest-url`; `https://x/y.json` is ignored.
- [ ] DW-2.5 (dirty): an old-`mtime` file (`utimes` ten days back) created just now is `tooNew`, because `ctime` is new.
- [ ] DW-2.6 (dirty): a key that appears only in an unknown field of a manifest is referenced; a file with a 63-digit name is in no list.
- [ ] DW-2.7: `parseMinAge`: `'abc'`, `'-1'` and `'Infinity'` throw.

**Done when (command):** `cd backend && node --test test/unit/asset-gc.test.js`

### Phase 3: lock, sweep, command
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** virtual-lab: backend/asset-lock.js, backend/asset-sweep.js, backend/scripts/gc-assets.mjs, backend/package.json, backend/test/unit/asset-sweep.test.js
**AC:** MS-3 (to be assigned): `gc-assets` without `--delete` changes nothing; with it, only objects that are orphans both before and after they were moved are gone.
**Risk:** risk
**Rollback:** until the final `rm` every moved object is renamed back (on any error and after the re-check); a crash in between is recovered by the next run; after the `rm`, point of no return -- mitigation: run `import:assets` from the release again, or restore `assets.tar.gz`.

**Goal:** reclaim space under a lock.
**Scope:**
- IN `asset-lock.js`: `withStoreLock(root, owner, work)`: `fsp.mkdir(<root>/.lock)`; `EEXIST` throws `StoreLocked` (its message names the owner file's text and says to remove `.lock` by hand when nothing runs); `EACCES`/`EPERM` throw a message with `docker compose exec -u root`; writes `.lock/owner.txt` (`owner`, pid, ISO time); removes `.lock` in `finally`, also when `work` throws.
- `asset-sweep.js`: `sweepAssets({root, loadManifestUrls, now, minAgeMs})`, the caller holds the lock; returns `{deleted, restored, recovered, protectedByAge}` (arrays of `{key, bytes}`). Steps: (0) `classifyAssets`; a refusal moves nothing; (1) recovery: every `<shard>/<name>` in a `.trash-<uuid>` that matches `OBJECT_KEY`, is referenced and is absent from `objects/` is renamed back; (2) classify again; (3) if there are orphans, `fsp.mkdir` `<root>/.trash-<new uuid>` and rename each to `.trash-<uuid>/<shard>/<name>`; (4) `readReferences` again with a fresh `loadManifestUrls()`; if any moved key is now referenced, or `newestMs` or the number of manifests differs from step 2, **every** moved object is renamed back and reported as restored, and nothing is deleted; (5) `fsp.rm` that trash; (6) remove the leftovers found in step 2 whose age is at least `minAgeMs`. An error in step 3 or 4, a refusal included, renames everything moved back and rethrows. Before each rename the key is tested against `OBJECT_KEY` again.
- `scripts/gc-assets.mjs`: arguments `--delete` and `--root <dir>` only, anything else exits 1 with usage. Prints counts and bytes of referenced, orphans, protected and leftovers. Dry run: classification only, no lock, no recovery, exit 0. `--delete`: `withStoreLock` around `sweepAssets`, then one `storage.gc` audit row through `audit.record` in `inTransaction` with principal `{keyId: null, label: 'gc-assets'}` and details `{assets: {count, bytes, restored, recovered}}`. A refusal prints its code and message and exits 1. `loadManifestUrls` is `SELECT manifest_url FROM scenarios WHERE manifest_url IS NOT NULL`; a database error is a refusal. `GC_MIN_AGE_MS` goes through `parseMinAge`.
- `backend/package.json`: `"gc:assets": "node scripts/gc-assets.mjs"` and nothing else.
- OUT: the API, scheduling.

**Edge cases:** an object re-published during the run (its key exists in `objects/` again): renaming back would replace it with equal bytes, allowed; no orphans: no trash directory is made.
**Produces:** `asset-lock.js` `module.exports = { withStoreLock, StoreLocked }`; `asset-sweep.js` `module.exports = { sweepAssets }`.
**Done when:**
- [ ] DW-3.1: a sweep removes only the orphan; `.lock` and `.trash-*` are gone; every referenced object is byte-equal.
- [ ] DW-3.2 (dirty, nothing referenced; unreadable manifest): with an emptied manifest list and with a corrupt manifest the sweep rejects and the recursive listing of the root is unchanged.
- [ ] DW-3.3 (dirty, newer manifest than min age): nothing is deleted, the orphan is under `protectedByAge`.
- [ ] DW-3.4 (dirty, reused during the run): a `loadManifestUrls` that, on its call after the move (it sees a `.trash-*` in the root), writes a manifest naming one of two moved objects: both are back and reported as restored, `deleted` is empty, the trash is gone.
- [ ] DW-3.5 (dirty): the same moment writes a corrupt manifest, or throws: the sweep rejects and every object is back.
- [ ] DW-3.6 (dirty, crash between rename and rm): a root prepared with `.trash-<uuid>/<shard>/<name>` of a referenced and of an unreferenced object: the first is recovered, the second is removed when the trash is old enough and stays when it is not.
- [ ] DW-3.7 (dirty, lock): with `.lock` present `withStoreLock` rejects with `StoreLocked`, runs nothing and leaves the lock; when `work` throws the lock is gone.
- [ ] DW-3.8: the script run with `process.execPath` and `--nope` exits 1 with usage; its source takes `--delete` as the only way to reach `sweepAssets`.

**Done when (command):** `cd backend && node --test test/unit/asset-sweep.test.js`

### Phase 4: the storage report
**Skills:** code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** virtual-lab: backend/asset-report.js, backend/routes/storage-admin.js, backend/test/unit/asset-report.test.js, backend/test/integration/asset-report.test.js
**AC:** MS-3 (to be assigned): `GET /api/admin/storage` has an `assets` section or the reason it cannot be computed, and the API never deletes from the streamed store.
**Risk:** normal

**Goal:** the operator sees the number before running the command.
**Scope:**
- IN `asset-report.js`: `assetReport({root, loadManifestUrls, now, minAgeMs, describe})` resolves to `{...describe({referenced, orphans, tooNew}), leftovers: number}`, or `{error: code}` for `AssetGcUnsafe`, or `{error: 'failed'}` after `console.error`; it never rejects. `storage-admin.js`: the GET adds `assets: await assetReport(...)`, with `parseMinAge(process.env.GC_MIN_AGE_MS)` evaluated inside it. The POST is unchanged.
- OUT: UI, deletion.

**Edge cases:** no streamed store: zeros.
**Done when:**
- [ ] DW-4.1: unit: counts and the `sha256` sample for a store with one orphan; `{error: 'no-manifests'}` for objects without a manifest.
- [ ] DW-4.2 (dirty): unit: a `loadManifestUrls` that rejects gives `{error: 'failed'}` and the promise resolves.
- [ ] DW-4.3: integration (returns early without a database; `ASSET_ROOT` set before requiring the server): the GET carries `assets`; a POST with `dryRun: false` leaves the streamed orphan on disk.

**Done when (command):** `cd backend && node --test test/unit/asset-report.test.js test/integration/asset-report.test.js`

## Test Coverage
**Level:** 100% of the new modules.

## Test Plan
- [ ] DW-1.* to DW-4.*; every unit file fails on the base (modules missing).
- [ ] Integration: DW-4.3. Manual (Docker on): `docker compose exec -u root backend npm run gc:assets`, then the same with `-- --delete`, on the scratch stack.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| The volume's file system updates `ctime` on copy and rename | high | 2 (DW-2.5) | stop and report; age is then unknowable |
| Stored names are `<64 hex>.<ext>` | high | 2 | others are never deleted |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Literal holder list, one home | a second copy | research D2 | 1 |
| Refuse on anything unknown | skip it | research D4 | 2 |
| Command as root, report in the API | delete route | research D6 | 3, 4 |

## Notes
- Serial files: `import-release-assets.mjs` (R8b edits it after Phase 1), `backend/package.json` (P4a, R8b), `routes/storage-admin.js` (P4d first). Phase 4 may run beside Phase 3. risk (destructive): `premerge-queue.md`.
