# Plan: P4a — engine versions, tarball reader, import command (virtual-lab backend)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. DW-2.3: a valid tarball with a wanted member over 1024 bytes; `unpacked` = its size succeeds, 1024 throws.
> 2. `isCompleteEngine` treats `ENOTDIR` as false.
> 3. A malformed pax record is refused.


**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M, three phases of about 120, 250 and 200 changed lines, tests included
**Base:** virtual-lab `ms/2` `9ded4f5`

## Context
**Problem:** the platform can serve one engine. It must know which extra engines are installed, pick one for a built-for version, and let the operator add one from a release tarball without trusting the tarball.
**Success:** an imported engine is either complete or absent, whatever the tarball contains and wherever the import stops. Facts and decisions: `code-foundations/P4a/research.md`. Read it first.

## Constraints
- New test files only, `node --test`, under `backend/test/unit/`. Tests build their tarballs in memory with Node (no system `tar`, no early return, no network).
- No npm dependency, no migration, no version literal tied to the installed engine. Messages to the operator in Ukrainian, comments in English.
- Files under `backend/` root are CommonJS and reach the image through `COPY *.js`; `backend/scripts/` through `COPY scripts`.

## Chosen Approach
Three CommonJS modules (`engines.js`, `engine-tarball.js`, `engine-import.js`) and a thin CLI. **Fallback:** copy an engine into the volume by hand.

## Rejected Approaches
- **System `tar`:** research D6. **Per-file renames:** research D7. **A stored pin:** research D1.

## Implementation Phases

### Phase 1: engines.js
**Skills:** code-foundations:aposd-designing-deep-modules
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/engines.js, backend/test/unit/engines.test.js
**AC:** MS-3 (to be assigned): for a built-for version the platform picks the installed engine of the same minor with the highest patch that is not older, and nothing else.
**Risk:** normal

**Goal:** one module for parsing, resolution, listing and URLs.
**Scope:**
- IN: `ENGINE_ROOT = process.env.ENGINE_ROOT || '/srv/engines'`. `ENGINE_FILES = ['WebEngineTS.standalone.js', 'player/player.html', 'player/player.js']`.
- `parseVersion(s)` returns `{major, minor, patch, suffix}` (`suffix` is `''` when absent) or `null`. Valid: a string of at most 100 characters matching `^([0-9]{1,6})\.([0-9]{1,6})\.([0-9]{1,6})(?:-([0-9A-Za-z.]+))?$`. `isValidVersion(s)` is `parseVersion(s) !== null`.
- `resolveEngine(builtFor, installed)` per research D3; invalid entries of `installed` are ignored; returns a string or `null`.
- `isCompleteEngine(dir)`: async; `lstat` of `dir` is a directory (not a link), every `ENGINE_FILES` entry is a regular file by `lstat`, and `dir/player` is a directory by `lstat`; `ENOENT` gives `false`, any other error rejects.
- `listInstalled(root = ENGINE_ROOT)`: async; sorted names that are valid versions and complete; a missing root gives `[]`; any other error is logged with `console.error` and gives `[]`.
- `engineUrls(version)` returns `{engineUrl: '/engine/' + version + '/WebEngineTS.standalone.js', playerUrl: '/player/' + version + '/player.html'}` and throws `TypeError` for an invalid version.
- OUT: HTTP, DB, deletion.

**Edge cases:** `0.1.0-local.1786479071411` resolves like `0.1.0`; `1.2`, `../x`, `0.2.0/..`, a 101-character string, a number and `null` are invalid; `.import-x` and `.trash-x` are never listed.
**Produces:** `module.exports = { ENGINE_ROOT, ENGINE_FILES, parseVersion, isValidVersion, resolveEngine, isCompleteEngine, listInstalled, engineUrls }`.
**Done when:**
- [ ] DW-1.1: `resolveEngine`: `('0.2.0', ['0.2.3','0.3.0'])` is `'0.2.3'`; `('0.2.4', ['0.2.3'])` is `null`; `('0.2.0', ['0.2.1-local.5','0.2.1'])` is `'0.2.1'`; `('0.2.0', ['0.2.1-local.5','0.2.1-local.7'])` is `'0.2.1-local.7'`; `('0.2.0', ['0.3.0'])`, `(null, ['0.2.0'])` and `('x', ['0.2.0'])` are `null`.
- [ ] DW-1.2 (dirty): in a temp root holding a complete `0.2.0`, a plain file named `0.2.1`, a `0.2.2` without `player/player.js`, a complete directory named `.trash-a`, a directory `..x`, `listInstalled` is exactly `['0.2.0']`; a missing root gives `[]`.
- [ ] DW-1.3 (dirty): `engineUrls('../x')` throws.

**Done when (command):** `cd backend && node --test test/unit/engines.test.js`

### Phase 2: engine-tarball.js
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: backend/engine-tarball.js, backend/test/unit/engine-tarball.test.js
**AC:** MS-3 (to be assigned): a tarball with a link, a duplicate, a path escape, a damaged header or an oversize payload is refused as a whole and nothing is written anywhere.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** read named members of an untrusted `.tgz` in memory.
**Scope:**
- IN: `readMembers(tgz, wanted, limits = LIMITS)` where `tgz` is a `Buffer` and `wanted` an array of member names; returns `Map<name, Buffer>` with every wanted name, or throws `EngineTarballError`. `LIMITS = { packed: 32 * 1024 * 1024, unpacked: 64 * 1024 * 1024 }`. Order: refuse `tgz.length > limits.packed`; `zlib.gunzipSync(tgz, {maxOutputLength: limits.unpacked})`; walk 512-byte headers until an all-zero block.
- Every header, wanted or not: the checksum matches; the size field is plain octal (a base-256 size is refused) and the payload lies inside the buffer; the name is `prefix + '/' + name` when the ustar prefix is set; refused when the name is empty, absolute, contains a backslash, a colon or a `..` segment; type `0` or NUL is a file, `5` a directory; `x` and `g` (pax) are skipped, but refused when a record key is `path`, `linkpath` or `size`; every other type (`1`, `2`, `3`, `4`, `6`, `L`, `K` and so on) is refused.
- A wanted name seen twice is refused; a missing or empty wanted member is refused; end of data without a zero block is refused.
- OUT: the file system, writing, the version.

**Edge cases:** truncated gzip; trailing bytes after the zero block are ignored; a directory entry that carries a size is refused.
**Produces:** `module.exports = { readMembers, EngineTarballError, LIMITS }`.
**Done when:**
- [ ] DW-2.1: a tarball built in the test (header writer and `zlib.gzipSync` inside the test file) with the four members of Phase 3 and two extra files returns exactly the four buffers.
- [ ] DW-2.2 (dirty): each alone throws `EngineTarballError`: a symlink member with a wanted name and link target `/srv/lti/tool-key.pem`; a hardlink; a wanted name twice; `package/../evil`; `/etc/x`; `package\evil`; a pax `path=` record; a GNU `L` member; a bad checksum; a base-256 size; a size past the end; truncated gzip bytes.
- [ ] DW-2.3 (dirty): with `limits = {packed: 1048576, unpacked: 1024}` a gzip of 100 000 zero bytes throws; with `limits = {packed: 10, unpacked: 1024}` an 11-byte buffer throws a message about the packed size.

**Done when (command):** `cd backend && node --test test/unit/engine-tarball.test.js`

### Phase 3: import-engine
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1, Phase 2
**File scope:** virtual-lab: backend/engine-import.js, backend/scripts/import-engine.mjs, backend/package.json, backend/test/unit/engine-import.test.js
**AC:** MS-3 (to be assigned): importing an engine tarball puts exactly three files under `<root>/<version>/` by one directory rename; a refused import leaves the root as it was.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** `npm run import:engine -- --tgz <file> [--sha256 <64 hex>] [--root <dir>]`.
**Scope:**
- IN: `importEngine({tgz, root = ENGINE_ROOT, sha256 = null, writeFile = fsp.writeFile})`, async, returns `{version, sha256}` (hash of the tgz file). Order: `stat` the file and refuse more than `LIMITS.packed` before reading; read; hash; when `sha256` is given and differs (case-insensitive), refuse **before** parsing; `readMembers` for `package/package.json`, `package/dist/WebEngineTS.standalone.js`, `package/dist/player/player.html`, `package/dist/player/player.js`; `package.json` is at most 1 MB, parses, `name === 'WebEngineTS'`, `version` passes `isValidVersion`; refuse when `<root>/<version>` exists (`lstat`).
- Write to `<root>/.import-<uuid>/` made with `fsp.mkdir` (never `mkdtemp`, research fact 10): `WebEngineTS.standalone.js`, `player/player.html`, `player/player.js`, files `0o644`, directories `0o755`; one `fsp.rename` to `<root>/<version>`; in `finally` remove the `.import-<uuid>` directory if it still exists.
- `EACCES` on the root: the message says the volume is not writable by the process. An error of the final rename (`ENOTEMPTY`, `EEXIST`, `EPERM`) says the version is already installed.
- `scripts/import-engine.mjs` only parses arguments, calls `importEngine`, prints `<version> <sha256>` and sets exit code 1 with the message on failure. `backend/package.json` gets `"import:engine": "node scripts/import-engine.mjs"` and nothing else.
- OUT: network, deletion, overwriting a version.

**Edge cases:** a second import of one version; two imports at once (the rename loses for one of them); an unknown CLI argument or a missing `--tgz` exits 1 with usage.
**Produces:** `module.exports = { importEngine }`.
**Done when:**
- [ ] DW-3.1: importing a valid tarball yields exactly the three files, `listInstalled(root)` names the version, no entry starting with `.import-` is left.
- [ ] DW-3.2 (dirty): a wrong `name`, version `../0.2.0`, a wrong `sha256`, a duplicate import and a tarball without `player.js` each reject and the recursive listing of `root` equals the one before.
- [ ] DW-3.3 (dirty): with a `writeFile` that throws on its second call the import rejects and the listing of `root` is unchanged.
- [ ] DW-3.4: the real script run with `process.execPath` prints the version and exits 0; with `--nope` it exits 1.

**Done when (command):** `cd backend && node --test test/unit/engine-import.test.js`

## Test Coverage
**Level:** 100% of the new routines.

## Test Plan
- [ ] DW-1.* to DW-3.*. All three test files fail on the base (modules missing).
- [ ] Integration: DW-3.4. Manual (Docker on, after P4b): `docker compose cp <tgz> backend:/tmp/e.tgz`, then `docker compose exec backend npm run import:engine -- --tgz /tmp/e.tgz`.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `npm pack` output has only types `0`, `5`, `x`, `g` | high | 3 (manual import of a real tarball) | report it; do not widen the accepted types |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| In-memory ustar reader | system tar | research D6 | 2 |
| One directory rename | per-file renames | research D7 | 3 |

## Notes
- Serial file: `backend/package.json` (R8a Phase 3 and R8b Phase 2 add a script each). Predecessor of P4b (real use), P4c, P4d. Phases 1 and 2 may run in parallel. risk (security): a line in `premerge-queue.md`.
