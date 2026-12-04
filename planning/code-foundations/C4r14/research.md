# C4r14 research: the BuildInfo e2e reads a path with the wrong casing
**Summary:** `app/e2e/run.mjs` reads `node_modules/webenginets/...` while npm installs `node_modules/WebEngineTS`; one string, still wrong today; on a case-sensitive file system the scenario throws ENOENT.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTSEditor `14e00ec` (ms/2).

1. The row's line number is stale. The string is now `app/e2e/run.mjs:1646`: `readFileSync(resolve(HERE, "../node_modules/webenginets/dist/WebEngineTS.esm.js"), "utf8")`, inside the scenario "the running engine is the installed tarball (BuildInfo)" (:1647). Still not fixed.
2. The installed folder is `app/node_modules/WebEngineTS` (its `dist/` holds `WebEngineTS.esm.js`, `.cjs.js`, `.d.ts`). `app/package.json:24` names the dependency `"WebEngineTS": "file:WebEngineTS-0.1.0.tgz"`; `package-lock.json:7092` has `"node_modules/WebEngineTS"`. The file name inside `dist/` already has the right case.
3. It is the only `node_modules/` path in `app/e2e/*.mjs`, `app/e2e/lib`, `app/e2e/checks`: a grep for `node_modules/` returns line 1646 alone (the `createRequire` at :44 resolves `playwright` by name, which is case-correct).
4. `HERE` is `dirname(fileURLToPath(import.meta.url))` (:36), so `../node_modules` is `app/node_modules`.
5. On Windows and default macOS the wrong case still resolves, which is why nobody saw it. On Linux it throws ENOENT at the start of that scenario.
6. `e2e/` is under the test guard, so the edit is the #33 exception: one commit, only that file, written by a worker on a branch, reviewed by a fresh Claude, landed by the owner.

## Decisions
- D1: change the one string to `../node_modules/WebEngineTS/dist/WebEngineTS.esm.js` (rejected: `createRequire(import.meta.url).resolve("WebEngineTS")`; it returns the CJS entry `dist/WebEngineTS.cjs.js`, and the scenario's stamp regexes are written for the ESM file, so more lines change).
- D2: add a new check `app/e2e/checks/C4r14.mjs` that compares every `node_modules/<name>` path used in the e2e files with the real directory listing, case-exactly (rejected: relying on the scenario alone; it passes on Windows with the wrong case).

## Still open
- Nothing for the owner. The new check needs `app/node_modules` installed; it passes with a "skipped" line when that folder is missing.
