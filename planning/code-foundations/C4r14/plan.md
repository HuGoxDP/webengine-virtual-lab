# Plan: C4r14 fix the path casing in the BuildInfo e2e scenario

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 2: node_modules is `resolve(dirname(fileURLToPath(import.meta.url)), "../../node_modules")`.
> 2. DW-1.2: use `git show --stat <phase-1-commit>`.
> 3. If committing or pushing the branch is refused, stop and report. Never set `WE_OWNER_OVERRIDE`, never use `--no-verify`. The owner lands the Phase 1 commit; Phase 2 (a new file) can land alone only after it.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (1 changed line in a guarded file, about 50 lines of a new check). **Base:** WebEngineTSEditor `ms/2` (`14e00ec`).
---
## Context
**Problem:** `app/e2e/run.mjs:1646` reads `../node_modules/webenginets/dist/WebEngineTS.esm.js`; the package folder is `WebEngineTS`. ENOENT on a case-sensitive file system. Facts: `code-foundations/C4r14/research.md`.
**Success:** the path has the installed casing, and a new check fails on the base for exactly this reason.
**Authorisation:** owner decision #33 (2026-11-30): Phase 1 is the one separate exception commit in WebEngineTSEditor that touches only `app/e2e/run.mjs`; worker on a task BRANCH, fresh Claude review, owner lands. Workers never set `WE_OWNER_OVERRIDE`.

## Constraints
- Phase 1 changes exactly one line. Not allowed: changing any `check(...)`, scenario name or order, or any other line.
- The editor gate only type-checks. The new check is `app/e2e/checks/C4r14.mjs` (contract in `app/e2e/run-checks.mjs`, helpers in `app/e2e/lib/harness.mjs`; neither is edited). It runs inside `editor-e2e.lock`; this check needs no browser.
- No engine change, no tarball change.

---
## Implementation Phases

### Phase 1: the one-line fix (guard exception commit)
**Skills:** none -- one string
**Model:** haiku
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTSEditor: app/e2e/run.mjs
**AC:** MS-3 (to be assigned): the BuildInfo scenario reads the installed package at its real casing.
**Risk:** normal

**Goal:** `node_modules/webenginets` becomes `node_modules/WebEngineTS` at the one place it occurs.

**Scope:**
- IN: replace `../node_modules/webenginets/dist/WebEngineTS.esm.js` with `../node_modules/WebEngineTS/dist/WebEngineTS.esm.js`, once (line 1646 at base; find it with `grep -n "node_modules/webenginets" app/e2e/run.mjs`).
- OUT: everything else.

**Edge cases:** the grep finds exactly one line before and none after.

**Done when:**
- [ ] DW-1.1: `git diff -U0 14e00ec -- app/e2e/run.mjs` shows exactly one `-` line and one `+` line, equal except `webenginets` against `WebEngineTS`.
- [ ] DW-1.2: `git diff --stat 14e00ec` lists `app/e2e/run.mjs` only, "1 insertion(+), 1 deletion(-)".
- [ ] DW-1.3: counts unchanged (Test Plan 1).

**Done when (command):** `cd app && node --check e2e/run.mjs && ! grep -n "node_modules/webenginets" e2e/run.mjs`

### Phase 2: a check that pins the casing
**Skills:** none -- small script
**Model:** haiku
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/e2e/checks/C4r14.mjs
**AC:** MS-3 (to be assigned): a check fails whenever an e2e file names a `node_modules` folder in the wrong case.
**Risk:** normal

**Goal:** the mistake cannot return unseen on Windows.

**Scope:**
- IN: new file `app/e2e/checks/C4r14.mjs`. Imports `check` and `runCheck` from `../lib/harness.mjs` and `readdirSync`, `readFileSync`, `existsSync` from `node:fs`, `resolve`, `dirname`, `basename` from `node:path`, `fileURLToPath` from `node:url`. Content:
  1. `pathsIn(text)`: returns every `node_modules/<seg>` match, where `<seg>` is `@scope/name` when it starts with `@`, else `[A-Za-z0-9._-]+`.
  2. Dirty self-test first: `check("pathsIn reads a plain name", JSON.stringify(pathsIn('x "../node_modules/webenginets/dist/a.js"')) === '["webenginets"]')` and the same for `pathsIn("node_modules/@scope/pkg/x")` giving `["@scope/pkg"]`.
  3. If `app/node_modules` does not exist: `check("node_modules is installed", true, "skipped")` and return.
  4. Read every `*.mjs` in `app/e2e`, `app/e2e/lib`, `app/e2e/checks`, except this file. For each distinct seg: `check(seg + " is a real folder name", <exact match in readdirSync(app/node_modules) or, for a scope, in readdirSync(app/node_modules/@scope)>)`.
  5. Wrap in `runCheck(async () => { ... })` like `checks/C4r15.mjs`.
- OUT: editing `run-checks.mjs` or the harness.

**Edge cases:** no match found passes with one check "no node_modules paths found"; `readdirSync` returns stored names, so the comparison is case-exact on Windows too.

**Done when:**
- [ ] DW-2.1: on a checkout of the base `14e00ec` with this file copied in, `node e2e/checks/C4r14.mjs` exits 1 and prints `FAIL  webenginets is a real folder name`.
- [ ] DW-2.2: on the branch it exits 0.
- [ ] DW-2.3 (dirty): the two `pathsIn` self-checks print PASS.

**Done when (command):** `cd app && node e2e/checks/C4r14.mjs` (needs `app/node_modules`; no URL, no browser).

---
## Test Coverage
**Level:** per phase. Phase 1 is a data fix proven by diff plus the Phase 2 check.

## Test Plan
**Reviewer: how the diff weakens nothing** (base `14e00ec`, run from `app/`):
1. Counts of checks, scenarios and lines, before and after, must be equal:
   `git show 14e00ec:app/e2e/run.mjs | grep -cE "^\s*check\("` against `grep -cE "^\s*check\(" e2e/run.mjs`; the same with `'^scenario\('`; `git show 14e00ec:app/e2e/run.mjs | wc -l` against `wc -l < e2e/run.mjs`. All three pairs equal.
2. Syntax: `node --check e2e/run.mjs`.
3. The Phase 1 commit touches only `app/e2e/run.mjs` (`git show --stat HEAD`).
4. Phase 2 fails on the base: DW-2.1.
5. Dirty case: DW-2.3.

## Assumptions
- `app/node_modules/WebEngineTS` is what `npm install` makes on every OS (package name is the folder name).

## Decision Log
- D1 fix the string, not `createRequire` resolve. D2 add the check instead of trusting Windows (see `research.md`).

## Notes
- Serial files: `app/e2e/run.mjs` is not in the in-flight list (C4r8b edits `app/e2e/scenariocreator-components.mjs`). A one-line diff rebases cleanly if another row touches elsewhere in the file.
- Phase 1 lands as its own commit; Phase 2 is a normal new file, a second commit on the same branch.
- No engine release is involved.
