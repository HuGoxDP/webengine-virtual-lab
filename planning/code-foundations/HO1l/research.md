# HO1l research — selfhost-check correctness and flaky tests

Summary: twelve open review notes on `scripts/selfhost-check.mjs` and its tests, re-verified on `ms/2`; nine are fixable in code with new tests, the rest cannot be repaired under the test guard.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** virtual-lab `ms/2` @ `9ded4f5`.

## Fact table (DEBT id: today)
1. -42 open: `runCheck` after `up` (~line 801-808): a failed `up` logs `FAIL up` and spawns `docker compose logs --tail 40 backend` before the abort checkpoint. The health path skips the dump on abort. Existing `selfhost-abort-nonzero.test.mjs:136` pins that the `up` step stays recorded, so only the logs spawn may be skipped.
2. -43 open: `smokeDetail()` (~line 925) returns the failure/summary lines and drops `smoke.error` (e.g. ETIMEDOUT) when stdout has any failure line.
3. -44 open: `teardown()` (~line 657-668): `teardownFailed = `${…} exited ${r.status}`` prints `exited null` for a spawn failure; a later `removeDir` failure overwrites the `down` failure.
4. -45 open: `manualTeardownCommand` (line 451) in editor mode has no `SELFCHECK_EDITOR_SOURCE`, which `docker-compose.selfcheck-editor.yml:19` interpolates (`context: ${SELFCHECK_EDITOR_SOURCE}`). The function is pinned by existing tests (`selfhost-editor`, `selfhost-interrupt`, `selfhost-abort-nonzero`) and HO1j's `interruptMessage` must equal it, so its output stays; a separate hint line is added.
5. -48 fixed in code: `portFree` uses `server.listen({port, host, ipv6Only: true})` (line ~183). The old vacuous test `selfhost-port.test.mjs` stays vacuous (cannot be edited); HO1f2's new test covers it.
6. -50 open: the runCheck harnesses of `selfhost-{teardown-report,interrupt,abort-nonzero,run-command}.test.mjs` pass no `port`, so `portFree(8051)` probes the real 127.0.0.1/0.0.0.0/:: bind. Red whenever any process holds 8051 (a kept stack, or another worktree's gate at the same moment — the gate script uses `--test-concurrency=1` within one run, so the cross-process case is the real flake, also -37).
7. -37 open: those same tests fail 0-2 of 6 runs on unmodified code; cause is fact 6 plus the 500 ms timing assertion `selfhost-interrupt.test.mjs:229` (-33; HO1j adds a non-timing replacement but the old one stays).
8. -52 open: `parseArgs` accepts `--editor-source <dir>` without `--editor`; `selfhost-editor.test.mjs:188` passes both together, so refusing the lone flag breaks nothing existing.
9. -56 open: USAGE (line 61) says "default: the sibling WebEngineTSEditor checkout"; `defaultEditorSource` resolves `<source>/../../WebEngineTSEditor`. No test pins the USAGE wording.
10. -71 open: `containerVerifyArgs(backupDir, {https})` (line 270) passes no `editor` to `composeArgs`, so with `--editor --verify-in-container` the run child has no editor overlay (orphan warning).
11. -26 open: `why()` (line 545) prefers stderr over stdout. HO1j/HO1b3 handle only the verify child through `childTail`; `why()` is declared untouched by HO1j. The `up`/restore details still lose a stdout summary when stderr has progress.
12. -29 open: the default sleep in `waitHealthy` is a bare `setTimeout` promise; an abort leaves its ≤ 1 s timer pending. HO1j changes `sleepInterruptible` only.
13. -55 (not listed, free): stray comment `// File: selfhost-check.mjs` at line 162 and review tags in comments.
14. Not planned: -51 (SIGTERM during `spawnSync`) needs an async runner, size L; -30/-32/-33/-34/-35/-36 are HO1j/HO1i; -41, -49, -72 are defects of existing test files.
15. Predecessors in flight: HO1j+HO1b3 change `sleepInterruptible`, `interruptMessage`, the `isMain` block and the verify-child detail in the same file — HO1l starts after HO1j lands.

## Decisions
- D1 Skip only the `compose logs` spawn when `signal?.aborted` after a failed `up`; keep the `FAIL up` step. Rejected: dropping the step (pinned).
- D2 `smokeDetail`: append `| <error message>` when `smoke.error`. `teardown()`: use `r.status ?? r.error?.message ?? 'no exit status'` after "exited" only when status is not a number (number output unchanged); accumulate failures with `; ` instead of overwriting.
- D3 New pure export `editorSourceHint({ editor, editorSource })` returning one line `SELFCHECK_EDITOR_SOURCE must be set to <dir> in the shell before this command` or `null`; `teardown()` logs it right after each `clean up by hand` line. Rejected: changing `manualTeardownCommand` (pinned, HO1j equality).
- D4 `parseArgs` throws `--editor-source needs --editor` after the loop. Rejected: ignoring (today).
- D5 USAGE text → "default: <source>/../../WebEngineTSEditor (for a URL source, the checkout that runs the script); pass --editor-source if your layout differs".
- D6 `containerVerifyArgs(backupDir, { https, editor })`; the call in `runCheck` passes `editor`.
- D7 `why()` joins both tails: `error | stderr tail | stdout tail` (each capped at 200 chars total ≤ 300), only non-empty parts. Existing tests pin `why` only with single-stream inputs (re-check at build: run `npm run test:scripts`); if one fails, keep the old order and report. Rejected: new function beside `why` (every caller keeps the weaker one).
- D8 Default sleep of `waitHealthy`/`waitEditor` becomes an abortable delay clearing its timer on abort. Injected sleeps unchanged.
- D9 Flakiness (-37, -50): `portFree(port, { attempts = 3, delayMs = 100 } = {})` retries a busy answer with a jittered delay (`delayMs + random(0..delayMs)`) before returning false; a real holder still gives false after about 0.3 s. This removes the cross-process race without editing the four test files. Rejected: an env switch (existing tests do not set it, and `package.json` test scripts are frozen); picking a free port inside `runCheck` (changes the documented 8051 default, U-8).
- D10 Cannot be repaired under the guard (say so in the commit): -33/-37 timing assertion at `selfhost-interrupt.test.mjs:229`; -41 `selfhost-port-ipv6.test.mjs` without an IPv6 early return; -48's vacuous old test; -49; -72; and the remaining 8051 dependence when a holder stays > 0.3 s. Marked "blocked: test guard". Owner may allow a one-time guard exception to edit those four files.
- D11 -55: delete the stray `// File:` comment only (comment edit, no behaviour).

## Still open
- Whether the owner grants a guard exception for the frozen flaky tests.
