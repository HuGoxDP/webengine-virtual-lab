# Plan: A10b — ScenarioCreator on `v0.3.0` now; the platform half parked on OWNER-DECISIONS #31 (MS-2)
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** XS + XS. **Base:** `origin/ms/2` of each repo. **Workers build Phase 1 only.**
---
## Context
**Problem:** both consumers run the `v0.2.0` release. **Success:** AC-23 now; AC-22 when the owner answers #31.
Facts 1–6 and decisions D1–D3: `code-foundations/A10b/research.md`. **Read it first.**

## Constraints
- The published release only: no `release:local`, no tarball in a repo, no `--force`/`--legacy-peer-deps`.
- The lock changes in the `WebEngineTS` entries only (npm must not re-resolve anything else).
- No existing test file is modified. ScenarioCreator's `package.json`/lock belong to A10b alone (spec, file ownership).

---
## Implementation Phases

### Phase 1: ScenarioCreator on the v0.3.0 tarball
**Skills:** code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** ScenarioCreator: package.json, package-lock.json, CLAUDE.md, tests/engine-version.test.mjs
**AC:** AC-23
**Risk:** normal

**Goal:** scenarios compile against, and declare, engine 0.3.0.

**Scope:**
- IN: `npm install https://github.com/HuGoxDP/WebEngineTS/releases/download/v0.3.0/WebEngineTS-0.3.0.tgz --save-exact`, checked to give exactly that URL in `package.json`;
  the prose of `CLAUDE.md:41-42`, and `:148` reworded so it stays true (prefab version 2 is read since v0.2.0; the platform still runs v0.2.0); a new test.
- OUT: scenario content, the builders, `contentVersion` of any scenario, virtual-lab.

**Edge cases:** npm rewriting unrelated lock entries or `lockfileVersion` (revert and redo with the same npm); CRLF in the lock; a cached 0.2.0 in
`node_modules` (verify the installed `package.json` says 0.3.0).

**Done when:**
- [ ] DW-1.1 (AC-23): `package.json` and the lock name the v0.3.0 URL; the lock has an `integrity`; `sha256sum` of the downloaded tgz equals
  `89afd2627725231bc970c51cb71c5e42225a8511674fe1f66d183eeb683daf23`; the lock diff touches only the `WebEngineTS` entries.
- [ ] DW-1.2 (AC-23): `tests/engine-version.test.mjs`: the dependency URL's version, the lock's version and the installed package's version agree (read from the
  files, **no version literal in the test**); building `TestScenarios/GuidFromMeta` writes that version as `engineVersion` in its `manifest.json`
  (build and unzip as `tests/meta.test.mjs` does).
- [ ] DW-1.3: `npm test` green; `npx tsc -p tsconfig.json` clean; `npm run build:all` exits 0; `npm run build -- --all --tests` exits 0.
- [ ] DW-1.4: `npm run manifest:all -- --tests && npm run manifest:verify` exit 0, and `node verify-render.mjs --scenario AtomStructure` passes (headless Edge).
- [ ] DW-1.5: no `0.2.0` left: `git grep -n "WebEngineTS-0\.2\.0"` prints nothing, and `v0.2.0` remains only in the reworded sentence of `CLAUDE.md`.
**Done when (command):** `npm test && npm run build:all`

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: virtual-lab on v0.3.0 — PARKED, not for workers until OWNER-DECISIONS #31 is answered
**Skills:** code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: frontend/package.json, frontend/package-lock.json, frontend/angular.json, frontend/src/app/player/player-config.ts, frontend/src/app/pages/viewer/viewer-lifecycle.spec.ts, e2e/helpers/engine.ts, e2e/tests/compression.spec.ts, e2e/tests/player-serving.spec.ts, backend/player-formats.js, CLAUDE.md, Readme.md
**AC:** AC-22
**Risk:** normal

**Goal:** the platform serves and runs engine 0.3.0 from `/engine/0.3.0/`.

**Scope:**
- IN: every place of research facts 4 and 5, literal for literal (`0.2.0` → `0.3.0`), nothing else in those test files; prose updated.
- OUT: nginx, test semantics, the format lists of `player-formats.js` (0.3.0 reads the same versions).

**Edge cases:** the transcoder in `frontend/src/assets/basis` (compare with the release's, ignoring line endings; replace only on a real difference).

**Done when:**
- [ ] DW-2.1 (AC-22): dependency, lock integrity, installed version, `angular.json` output and `ENGINE_URL` all say 0.3.0.
- [ ] DW-2.2: the diff of the four test files is the version literal only (`git diff -U0` shows one changed token per line).
- [ ] DW-2.3: `git grep -n "engine/0\.2\.0"` prints nothing outside `.code-foundations/`.
- [ ] DW-2.4: frontend build and tests, backend tests, and the full e2e inside `vl-db.lock` are green.
**Done when (command):** `npm --prefix frontend test && npm --prefix frontend run build`

**Difficulty:** LOW · **Uncertainty:** none except #31.

---
## Test Coverage
**Level:** 100% for Phase 1 (the new test), Per-phase for Phase 2.
## Test Plan
- [ ] DW-1.2 in `tests/engine-version.test.mjs` (dirty leg: a hand-made package/lock pair with different versions in a temp dir fails the same comparison helper).
---
## Notes
- C4r8b and AC-10 keep working: 0.3.0 predates C4r8 too, so the default-engine leg still names `Rotator`.
- The ROADMAP row stays open after Phase 1 lands ("half: ScenarioCreator"); it is ✅ only with Phase 2.
