# Plan: N1 — eval-free Basis transcoder, vendored and shipped by release:local

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Status is effectively BLOCKED on OWNER-DECISIONS #32 (Docker image `emscripten/emsdk`, about 1 GB, and a `git clone` of basis_universal from GitHub in Phase 2). Workers build nothing of this plan until it is answered; Phases 1 and 3 have no value without Phase 2.
> 2. Phase 3: `--dry-run` exits before the transcoder section, so DW-3.2 as written cannot pass. Print the chosen `transcoderSourceDir` in the dry-run block as well, and check that line.
> 3. Phase 3 File scope also has `scripts/lib/transcoder-source.d.mts` (pattern: `scripts/lib/release-targets.d.mts`), otherwise `npm run typecheck` fails on the new test.
> 4. Phase 1 regexes are exactly `/\bnew\s+Function\b/`, `/\beval\s*\(/` and `/(^|[^\w$.])Function\s*\(/`. The Phase 1 test passes on the base; the test that must fail on the base is Phase 3's `TranscoderSource`.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (≈ 150 lines of script/test, plus two vendored binaries). **Base:** `origin/ms/2` (`db8aa0f`).

## Context
**Problem:** the KTX2 transcoder glue evaluates strings, so the player frame must grant `'unsafe-eval'` (research 2-3).
**Success:** the repo carries an eval-free glue + wasm built from a pinned upstream commit, `release:local` delivers it, and a test proves the glue has no dynamic execution. Dropping the CSP token is a separate, blocked step. Facts and decisions: `code-foundations/N1/research.md`.

## Constraints
- Test guard: no existing test edited. The CSP edit (`player.nginx.conf`, `policy.mjs`) is **blocked: test guard** (PlayerShippedFiles, PlayerSmokePolicy, virtual-lab player-serving.spec).
- No `release:local`, no tarball, no consumer change. Phase 2 needs owner decision D3 (Docker image pull); do not start it before the lead says yes.
- Nothing paid, no external publishing.

## Chosen Approach
Script + vendor dir + release-local source preference (D1, D2). The engine owns the file, so every consumer gets it through the existing copy step.

## Rejected Approaches
Hand-patched three glue; host emsdk install; waiting for three; leaving `'unsafe-eval'` forever (the fallback if D4 is refused).

## Implementation Phases

### Phase 1: Build script and the no-eval test
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: scripts/basis/build.sh, tests/BasisTranscoderNoEval.test.ts, .gitignore
**AC:** MS-3 (to be assigned): `vendor/basis/basis_transcoder.js`, when present, contains none of `new Function`, `eval(` or a `Function(` constructor call, and the sibling wasm starts with the bytes `00 61 73 6d`.
**Risk:** risk

**Goal:** a reproducible build recipe and the guard that judges its output.

**Scope:**
- IN: `scripts/basis/build.sh` (bash, `set -euo pipefail`), one argument `<upstream-commit-sha>`. It runs `docker run --rm -v "$PWD/.basis-build:/src" -w /src emscripten/emsdk:6.0.9 bash -c "git clone https://github.com/BinomialLLC/basis_universal . && git checkout $SHA && cd webgl && ./build.sh -DNO_DYNAMIC_EXECUTION=ON"`, then copies `webgl/transcoder/build/basis_transcoder.js`, `.wasm` and the upstream `LICENSE` into `vendor/basis/` and writes `vendor/basis/SOURCE.txt` (sha, emscripten tag, command, date). Exit 2 if `$1` is not 40 hex chars; exit 3 if the glue lacks the text `wasmBinary` (fix: pass `-sINCOMING_MODULE_JS_API=wasmBinary,onRuntimeInitialized` through the cmake call); exit 4 with the message `docker not running` if `docker info` fails. Test file: reads `vendor/basis/basis_transcoder.js`; if the directory is missing each test returns early; asserts the three patterns absent, `wasmBinary` and `BASIS` present, wasm magic bytes. `.gitignore`: one line `.basis-build/`.
- OUT: running the script; CSP files; `release-local.mjs`.

**Edge cases:** Docker off; sha of wrong length; glue present but wasm missing (test fails with a clear message).

**Done when:**
- [ ] DW-1.1: `bash -n scripts/basis/build.sh` passes; `bash scripts/basis/build.sh zzz` exits 2 (dirty).
- [ ] DW-1.2: with a temporary copy of three's current glue placed in `vendor/basis/`, the new test **fails**; with no directory it passes by early return. (Check by hand, then remove the temporary copy.)
**Done when (command):** `npx vitest run tests/BasisTranscoderNoEval.test.ts` ; `npx tsc --noEmit`

### Phase 2: Build and vendor (blocked on owner decision D3)
**Skills:** none -- operational step, no code design
**Model:** sonnet
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** WebEngineTS: vendor/basis/basis_transcoder.js, vendor/basis/basis_transcoder.wasm, vendor/basis/LICENSE, vendor/basis/SOURCE.txt
**AC:** MS-3 (to be assigned): `vendor/basis` holds the glue and wasm built from the pinned commit, and Phase 1's test passes on them.
**Risk:** risk

**Goal:** the binaries exist in the repo.

**Scope:** IN: run `bash scripts/basis/build.sh <sha>` with the sha the lead picks (upstream master at or after `254c5b8`) and commit the four files. OUT: edits to the script (a needed flag fix is a one-line follow-up in Phase 1's file).
**Edge cases:** exit 3 (no `wasmBinary`) → apply the flag in the script and rerun.

**Done when:**
- [ ] DW-2.1: `SOURCE.txt` names a 40-char sha and `emscripten/emsdk:6.0.9`.
- [ ] DW-2.2: the Phase 1 test is green on the real files.
- [ ] DW-2.3: `npm run player-smoke` reports "KTX2 transcodes in the frame" with the vendored files served (needs the Playwright browser; if it cannot run, say so, do not claim).
**Done when (command):** `npx vitest run tests/BasisTranscoderNoEval.test.ts`

### Phase 3: release:local prefers the vendored transcoder
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** WebEngineTS: scripts/release-local.mjs, scripts/lib/transcoder-source.mjs, tests/TranscoderSource.test.ts, CHANGELOG.md
**AC:** MS-3 (to be assigned): `release:local` copies `vendor/basis/*` when both files exist, otherwise three's copy with a warning line.
**Risk:** normal

**Goal:** consumers get the eval-free glue with no manual copying.

**Scope:**
- IN: pure function `transcoderSourceDir(engineRoot, exists)` in `scripts/lib/transcoder-source.mjs` returning `<engineRoot>/vendor/basis` when both files exist there, else `<engineRoot>/node_modules/three/examples/jsm/libs/basis`; `release-local.mjs:159` calls it and prints which one. New test with a fake `exists`. CHANGELOG `[Unreleased]` bullet under *Changed*: "release:local ships the eval-free Basis transcoder from vendor/basis".
- OUT: `release-targets.mjs`; `tests/ReleaseTargets.test.ts` (not edited).

**Edge cases:** only one of the two files present → three's path (dirty case); neither → three's path.

**Done when:**
- [ ] DW-3.1: both files → vendor path; one file → three path; none → three path.
- [ ] DW-3.2: `node scripts/release-local.mjs --dry-run` prints the chosen directory and writes nothing.
**Done when (command):** `npx vitest run tests/TranscoderSource.test.ts tests/ReleaseTargets.test.ts`

### Phase 4: drop 'unsafe-eval' from the player CSP — blocked: test guard
Not a builder phase. Needs the lead to lift the guard for `tests/PlayerShippedFiles.test.ts:31`, `tests/PlayerSmokePolicy.test.ts:62` and `virtual-lab/e2e/tests/player-serving.spec.ts:28`. Then: `player.nginx.conf:25` and `policy.mjs:20` lose `'unsafe-eval'` (keeping `'wasm-unsafe-eval'`), the comment at line 13 is rewritten; `virtual-lab/nginx/csp.conf:38-43` and `docs/tech-stack.md:126,368` follow in a consumer row after the engine release.

## Test Coverage
New: `BasisTranscoderNoEval` (static content of the glue), `TranscoderSource` (selection). Real transcode proof: `player-smoke` ktx2 check.

## Test Plan
Fails on base: BasisTranscoderNoEval fails against three's glue (DW-1.2); TranscoderSource fails (module missing).

## Decision Log
D1-D5 in research. Rejected for Phase 4: editing the pinned tests inside this row.

## Notes
Serial files: `scripts/release-local.mjs` (no in-flight row), `CHANGELOG.md` (C6r2, C6r3, E-V4a also add bullets: keep both on conflict). Row text wrong: the CSP file is the engine's `player.nginx.conf`, not `nginx/csp.conf`; the 200 → 69.3 MB is KTX2's gain, not N1's. N2 does not depend on N1 technically.
