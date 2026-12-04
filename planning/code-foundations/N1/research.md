# Research: N1 — KTX2 transcoder without 'unsafe-eval' (own build)

**One line:** upstream Basis Universal can now build an eval-free glue, but nothing ships it and the engine's pinned tests still demand `'unsafe-eval'`.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (code); web facts are from public pages, not re-run.
**Base read:** WebEngineTS `db8aa0f`, virtual-lab `9ded4f5`. **Still open:** owner decisions D3, D4.

## Facts (code)
1. The engine ships no transcoder. `scripts/release-local.mjs:159-176` copies `node_modules/three/examples/jsm/libs/basis/basis_transcoder.{js,wasm}` (three 0.182.0) into each target of `transcoderTargets` (`scripts/lib/release-targets.mjs:61`); virtual-lab keeps its copy in `frontend/src/assets/basis/`.
2. Three's glue is embind-generated and builds wrappers at run time (`createNamedFunction`, `craftInvokerFunction` are in the file). `KTX2Loader.init()` (`KTX2Loader.js:~280-316`) inlines the glue text into a Blob worker; the worker calls `BASIS(BasisModule)` with `{wasmBinary, onRuntimeInitialized}` (`:610-612`). So the new glue must stay `MODULARIZE` with `EXPORT_NAME=BASIS` and must accept `wasmBinary`.
3. **The `'unsafe-eval'` lives in the player frame, not on the platform page.** `src/player/static/player.nginx.conf:25` (`script-src $scheme://$http_host blob: 'unsafe-eval'`). The page CSP (`virtual-lab/nginx/csp.conf:38-43`) already lacks it; `backend/test/unit/csp-conf.test.js:25` and `e2e/tests/csp.spec.ts:65` pin its absence. The row's "update `nginx/csp.conf`" is wrong: the file to change is the engine's `player.nginx.conf` (+ `scripts/player-smoke/policy.mjs:20`).
4. **Test guard hits.** Existing tests pin the string: `tests/PlayerShippedFiles.test.ts:31`, `tests/PlayerSmokePolicy.test.ts:62`, `virtual-lab/e2e/tests/player-serving.spec.ts:28`. Removing `'unsafe-eval'` cannot land without editing them.
5. Nothing else in the player needs eval: scenarios load from blob URLs (`blob:` is in script-src); the transcoder is the only recorded reason (`player.nginx.conf:13`, `virtual-lab/docs/tech-stack.md:126`).
6. No `emcc`, `cmake`, `toktx`, `basisu` on this machine. Docker Desktop exists (`docker` on PATH), often off.
7. The row's "Benchscene3 texture VRAM 200 → 69.3 MB" is the gain of KTX2 itself, not of this change; N1 changes only the glue.

## Facts (web, public pages)
8. Upstream `webgl/transcoder/CMakeLists.txt` has options `NO_DYNAMIC_EXECUTION` (adds `-s DYNAMIC_EXECUTION=0`, default OFF) and `EMBIND_AOT` (adds `-s EMBIND_AOT=1`, default ON, only with the first). Other link flags: `--bind`, `ALLOW_MEMORY_GROWTH=1`, `MALLOC=emmalloc`, `MODULARIZE=1`, `EXPORT_NAME=BASIS`.
9. PR #474 "opt-in WebGL builds that work under a strict CSP" is merged into upstream master (page showed 2026-10-23, commit 254c5b8); build with `webgl/build.sh -DNO_DYNAMIC_EXECUTION=ON`. Glue 59,857 bytes with AOT; the `.wasm` is byte-identical to the default build. Tested with Emscripten 6.0.9; Emscripten 6.0.13 drops `wasmBinary` from the default `INCOMING_MODULE_JS_API` (a Babylon.js note), which three's loader needs. No release tag seen: pin a commit.
10. Licence: Apache-2.0 (three's own `libs/basis/README.md`). Keep `LICENSE` beside the vendored files.
11. A Babylon.js forum report of a CSP failure after dropping `unsafe-eval` came from a Worker made from a string Blob; here the player already allows `blob:` scripts, so only `'wasm-unsafe-eval'` must be added when `'unsafe-eval'` goes.

## Decisions
- **D1** Build the glue from a pinned upstream commit with `-DNO_DYNAMIC_EXECUTION=ON` (AOT on). Rejected: patching three's glue by hand; waiting for three to ship it.
- **D2** Vendor the result in `WebEngineTS/vendor/basis/` (glue, wasm, LICENSE, `SOURCE.txt` with commit, emscripten tag, command) and make `release:local` prefer it over three's copy. Rejected: rebuilding on every release (toolchain dependency each time).
- **D3 (owner)** Toolchain: recommend the official `emscripten/emsdk:6.0.9` Docker image (no host install; one image pull of about 1 GB). Rejected: installing emsdk on the host. Needs owner OK because it downloads software.
- **D4 (owner / lead)** Dropping `'unsafe-eval'` is **blocked: test guard** (fact 4). Recommend the lead lifts the guard for exactly those three assertions in a later row, once the build is verified.
- **D5** Proof the glue works: a static no-eval test (new file) plus the existing `npm run player-smoke` ktx2 check, run once locally with the policy edited by hand.

## Still open
D3 and D4. Whether upstream has a tagged release by build time (else the commit pin stays).
