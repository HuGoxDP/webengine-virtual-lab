# Plan: R8b — safe publication of a streamed scenario

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 1: a throw of `urlHolders` (`assets: [null]`, an object) is a refusal of that manifest; the `!manifest.id` branch, the reserved `objects` branch and `baseUrl` all set `incomplete`.
> 2. Phase 2 applies the URL rule of R8a amendment 1. The removal in `finally` is inside the lock and only after `from` was validated.


**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M, three phases of about 170, 260 and 130 changed lines
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** `import:assets` writes objects and manifests in place with one `docker compose cp`, and publishes a manifest even when an object is missing. A student can read a manifest whose objects are not there yet, or a half-written file that the browser then keeps for a year. **Success:** inside the volume every object and every manifest appears by rename, objects first; an incomplete scenario is not published. Research: `code-foundations/R8a/research.md` facts 4 to 10, 12, D2, D7, D9, D10.

## Constraints
- New test files only; `import-release-assets.test.js` passes unchanged (exit code 0 for a format refusal beside a good manifest, 1 when nothing was imported).
- Tests need no Docker: the publisher works on a root passed in, the host side is tested through `--stage-only` and through the list of commands it would run.
- No npm dependency, no migration. Operator messages in the language each file already uses, new messages in Ukrainian.

## Chosen Approach
The host copies the staged tree into `/srv/assets/.import-<uuid>`; a command inside the container verifies and renames under the store lock. **Fallback:** the old manifest keeps serving.

## Rejected Approaches
- **Two `docker compose cp` calls:** still writes in place. **Skipping objects that exist:** leaves their age old, so a cleanup could take them.

## Implementation Phases

### Phase 1: stage only complete scenarios
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/scripts/import-release-assets.mjs, backend/test/unit/import-complete-only.test.js
**AC:** MS-3 (to be assigned): a manifest with a missing object, a bad URL, a `baseUrl` or an unsafe id stages nothing, is not registered, and the command exits 1.
**Risk:** risk

**Goal:** what is staged can be played.
**Scope:**
- IN: after the format check and before any copy: the id must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$` and not be `objects`; a `baseUrl` key is refused; every holder (`urlHolders`) resolves through `storePath`, its name matches `^[0-9a-f]{64}\.[A-Za-z0-9]{1,10}$`, its shard equals the first two digits of the name, and its source exists as a file. The first failure adds one problem line with the id and sets `incomplete = true`; nothing of that manifest is copied, written or registered; the loop goes on. Only then the existing copy and rewrite run.
- The id and `baseUrl` checks come before any use of the id in a path. At the end, when `incomplete`, `process.exitCode = 1` (also after a successful push of the others). Format refusals do not set it.
- OUT: the push, `storePath`, `urlHolders`.

**Edge cases:** two manifests sharing an object, one of them incomplete: the shared object is staged through the complete one; no complete manifest: the existing "Nothing imported" exit.
**Done when:**
- [ ] DW-1.1 (dirty): a release with one good manifest and one whose `lods` object is missing, run with `--stage-only`: the good one is staged, of the other neither the JSON nor any object it alone names is staged, stderr names it, exit code 1.
- [ ] DW-1.2 (dirty): ids `../evil`, `a/b` and an empty string, a `baseUrl`, a shard that differs from the name, a 63-digit name: each refused the same way, and nothing is written outside the staging directory (a sentinel directory beside it is unchanged).
- [ ] DW-1.3: `import-release-assets.test.js` passes unchanged.

**Done when (command):** `cd backend && node --test test/unit/import-complete-only.test.js test/unit/import-release-assets.test.js`

### Phase 2: publish inside the volume
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/asset-publish.js, backend/scripts/publish-assets.mjs, backend/package.json, backend/test/unit/asset-publish.test.js
**AC:** MS-3 (to be assigned): objects reach the store before manifests, both by rename, and a tree with a missing or damaged object changes nothing a student can read.
**Risk:** risk
**Rollback:** the source tree stays on the host; before the first manifest rename nothing visible changed (extra objects are orphans for the cleanup); a manifest rename is undone by publishing the previous release.

**Goal:** one command that turns `.import-<uuid>` into a publication.
**Scope:**
- IN `asset-publish.js`: `publishToStore({root, from, rename = fsp.rename})`, async, returns `{manifests: [id], objects: number}`. `from` is a directory name matching `^\.import-[0-9a-f-]{36}$` directly under `root` (else refuse). Inside `withStoreLock(root, 'publish-assets', …)`: (1) read the tree by `lstat`: top level only `objects/` and `<id>.json` files, shards of two lower-case hex digits, names matching `<64 hex>.<ext>`, regular files only; a link or anything else refuses; (2) every object's sha256 equals its name; (3) every manifest parses, has no `baseUrl`, its `id` equals its file name, and every `urlHolders` URL through `storePath` is in the tree or is already a regular file in `<root>/objects`; (4) files are set to `0o644`, directories made with `0o755`; rename every object to `<root>/objects/<shard>/<name>`, replacing an existing one; (5) rename every manifest to `<root>/<id>.json`. In `finally` the `from` directory is removed (the host still has the tree).
- An object already present and named by a manifest but absent from the tree gets `fsp.utimes(now)` in step 4, so its age is fresh.
- `scripts/publish-assets.mjs`: `--from <name>` and `--root <dir>` (default `ASSET_ROOT`); prints the ids; exit 1 with the message on refusal. `backend/package.json`: `"publish:assets": "node scripts/publish-assets.mjs"` and nothing else.
- OUT: the host script.

**Edge cases:** an empty tree refuses; a locked store refuses with the lock's message; an object on Windows that is open (`EPERM`) aborts before any manifest.
**Produces:** `module.exports = { publishToStore, IMPORT_NAME }` (`IMPORT_NAME` is the pattern above).
**Done when:**
- [ ] DW-2.1: with a recording `rename`, every object rename precedes every manifest rename; afterwards the store holds the manifests and the objects, `from` and `.lock` are gone.
- [ ] DW-2.2 (dirty): a manifest naming a missing object, an object whose bytes do not match its name, a symlink (on platforms that let the test create one), an unknown top-level file, an `id` that differs from the file name: each rejects, the recursive listing of the store without `from` is unchanged and the previous manifest's bytes are equal.
- [ ] DW-2.3 (dirty): a `rename` that throws on the second object: no manifest changed, the lock is gone.
- [ ] DW-2.4: re-publishing the same tree gives every object a newer `ctime`, and an object only present in the store gets a fresh `mtime`.
- [ ] DW-2.5 (dirty): `from` of `../x`, `objects` and an absolute path are refused; with `.lock` present nothing happens and the lock stays.

**Done when (command):** `cd backend && node --test test/unit/asset-publish.test.js`

### Phase 3: the importer uses it
**Skills:** code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1, Phase 2
**File scope:** virtual-lab: backend/asset-push.js, backend/scripts/import-release-assets.mjs, backend/test/unit/asset-push.test.js
**AC:** MS-3 (to be assigned): `import:assets` never writes `/srv/assets` in place, and `--stage-only` prints the commands that do not either.
**Risk:** normal

**Goal:** the push is copy, publish, register.
**Scope:**
- IN `asset-push.js`: `pushSteps(staging, importName)` returns exactly `[['docker', ['compose', 'cp', staging + '/.', 'backend:/srv/assets/' + importName + '/']], ['docker', ['compose', 'exec', '-T', '-u', 'root', 'backend', 'node', 'scripts/publish-assets.mjs', '--from', importName]]]`; `newImportName()` is `.import-` and a `crypto.randomUUID()`; `pushToStack({staging, importName, cwd, run})` runs the steps in order and stops at the first failure.
- The script: the push block calls `pushToStack`; the first failure prints the child's stderr and the existing hint and exits 1 **before** registration; `--stage-only` prints both commands, one per line, with the staging path in double quotes. The copied comment block is updated.
- OUT: registration, staging.

**Edge cases:** an old backend image without the publisher: the second step fails, nothing is registered, the message says to rebuild the stack; a `.import-` directory left by a failed copy is removed by R8a's cleanup.
**Done when:**
- [ ] DW-3.1: `pushSteps` equals the arrays above for a path with a space; `newImportName()` matches `IMPORT_NAME`.
- [ ] DW-3.2 (dirty): `pushToStack` with a `run` that rejects on the first step does not call the second, and the rejection reaches the caller.
- [ ] DW-3.3: the script with `--stage-only` prints both commands; its source contains no `:${CONTAINER_PATH}/` copy into the store root.

**Done when (command):** `cd backend && node --test test/unit/asset-push.test.js test/unit/import-complete-only.test.js test/unit/import-release-assets.test.js`

## Test Coverage
**Level:** 100% of the new routines and of the changed branches of the script.

## Test Plan
- [ ] DW-1.* to DW-3.*; `asset-publish`, `asset-push` fail on the base (modules missing), `import-complete-only` on DW-1.1 and DW-1.2.
- [ ] Integration: the spawned script in DW-1.1 and DW-3.3. Manual (Docker on): import a release twice on the scratch stack; `/a/<id>.json` answers throughout.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `docker compose cp SRC/. svc:DIR/` creates `DIR` | high | 3 (manual) | a first step `exec -T -u root backend mkdir <dir>` in `pushSteps` |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Publish inside the container | two copies | research D9 | 2 |
| Refuse incomplete, exit 1 | report only | research D10 | 1 |

## Notes
- Row predecessors: R8a Phases 1 and 3 (`asset-manifest.js`, `asset-lock.js`). Serial files: `import-release-assets.mjs`, `backend/package.json`. Phases 1 and 2 may run in parallel. Pre-merge review: the order of step 4 and 5, and that no path reaches the store root with a manifest first.
