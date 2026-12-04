# C4r8b — editor half of C4r8 (AC-10): Phase 2 of `code-foundations/C4r8/plan-ms2.md`
**Status:** ready
**File scope:** WebEngineTSEditor: app/e2e/scenariocreator-components.mjs, app/e2e/fixtures/c4r8-unknown-component/, app/e2e/fixtures/c4r8-library-component/
**AC:** AC-10, U-7
**Risk:** risk
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none (the engine half, Phase 1, landed as `b20e8b3`)

Build Phase 2 of that plan as written (DW-2.1–DW-2.5), from `origin/ms/2`. The Phase 1 bundle is
`dist/WebEngineTS.standalone.js` of a WebEngineTS checkout on `origin/ms/2` after `npm run build`. **No `release:local`, no tarball:**
the earlier reason for deferring AC-10 was wrong, `--engine <bundle>` is the whole point. DW-2.5 runs inside `editor-e2e.lock`.
**Done when:** `node app/e2e/scenariocreator-components.mjs app/e2e/fixtures/c4r8-unknown-component` exits 1 naming `C4r8.Ghost`, and the
library-component fixture exits 0 with `--engine <bundle>`.
