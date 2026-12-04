# Plan: HO1l — selfhost-check correctness and flaky-port retry

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. DW-1.3 and D2: `teardown()` calls `removeDir` only when `down` did not fail, so 'down failure plus a throwing removeDir' cannot happen. Test two separate cases: (a) `down` returns `{status: null, error: ENOENT}` → detail has `failed: ENOENT`, not `exited null`; (b) `down` ok and `removeDir` throws → its text.
> 2. D8: `runCheck` defaults `sleep` itself and always passes it on, so changing the default in `waitHealthy` does nothing. In `runCheck` take `sleep = undefined` and pass `sleep: sleep ?? (ms => abortableDelay(ms, signal))` to `waitHealthy` and `waitEditor`.
> 3. `why()`: keep each stream's tail at 200 characters and apply no final cut (a final cut drops `error.message`, which comes first).
> 4. `smokeDetail`: append the spawn error only in the branch with parsed lines; the fallback `why(smoke)` already has it.
> 5. The editor-source hint goes beside both 'clean up by hand' lines inside `teardown()`.
> 6. DW-3.1: release the port after 50 ms, not 150.
> 7. HO1j lands first; its `childTail` falls back to `why()` only when both streams are empty, so there is no conflict.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (about 140 non-test lines in 3 phases). **Base:** `ms/2` after HO1j (and HO1b3) landed: same file `scripts/selfhost-check.mjs`. Covers DEBT -37, -42, -43, -44, -45, -52, -56, -71, -26, -29, -50 (partly), -55. Research: `code-foundations/HO1l/research.md`.
---
## Context
**Problem:** `selfhost-check` has small reporting and argument holes (interrupted `up` dumps logs, lost spawn errors, missing editor hint, silent `--editor-source`, wrong USAGE, no editor overlay on in-container verify, stderr-only details, a pending timer) and its runCheck tests are red whenever another process holds port 8051.
**Success:** each hole closed with a new test that fails on the base; `portFree` tolerates a transient holder; the frozen tests that cannot be repaired are named.

## Constraints
- Test guard: no existing test file, runner config or `test*` script edited. New tests only (list per phase). No skip/todo; a test that cannot run returns early; no `git diff <branch>`, no date/version pin, no `planning` dependency.
- U-8: every docker/git command, step list and `parseArgs` output of a default run stays as today; `manualTeardownCommand` and `installSignalHandlers` unchanged.
- Test harnesses are copied into each new file, never imported from another test file.

## Chosen Approach
Three small phases by theme, serial in one file. Flakiness is addressed in the code under test (retry in `portFree`) because the tests that flake cannot be edited.

## Rejected Approaches
- Env switch or port override read by `runCheck`: existing tests would not set it. Moving the default port: breaks U-8. Async runner for -51: size L, not in this row.

## Implementation Phases

### Phase 1: Interrupt and failure reporting (-42, -43, -44, -45, -26, -55)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: scripts/selfhost-check.mjs, scripts/test/selfhost-report-ho1l.test.mjs
**AC:** MS-3 (to be assigned): an interrupted `up` spawns no log dump; smoke, `down` and `removeDir` failures keep their error text; an editor stack's cleanup hint names `SELFCHECK_EDITOR_SOURCE`; `why()` shows both streams.
**Risk:** normal

**Goal:** no failure or interruption loses or invents information.

**Scope:**
- IN: (D1) the post-`up` dump runs only `if (upFailed && !signal?.aborted)`. (D2) `smokeDetail` appends ` | ${smoke.error.message}` when `smoke.error` is set and status is not 0; in `teardown()` the failure text uses `exited ${r.status}` when status is a number, else `failed: ${r.error?.message ?? 'no exit status'}`; `removeDir` failure is appended with `; ` to an existing `teardownFailed`. (D3) new export `editorSourceHint({ editor, editorSource })` (JSDoc), logged as `  --   ${hint}` after every `clean up by hand` line in `teardown()` when `editor`; `editorSource` is `resolvedEditorSource`. (D7) `why(res)` returns `[error?.message, stderr tail, stdout tail]` joined by ` | `, non-empty parts only, final string cut to the last 300 characters. (D11) delete the stray `// File: selfhost-check.mjs` comment.
- OUT: `manualTeardownCommand`, `interruptMessage`, `childTail`, `installSignalHandlers`, port code.

**Edge cases:** `status: null` with `error.code ETIMEDOUT`; both `down` and `removeDir` failing → one message with both; non-editor run prints no hint line; `why` with undefined streams; `why` with only stdout equals the old output.

**Done when:**
- [ ] DW-1.1 (-42): runCheck with `up` returning status 1 and an abort fired during it → `failed === 'interrupted'`, steps include `up`, no exec call contains `logs`; fails on base.
- [ ] DW-1.2 (-43): smoke `{status:null, error:{message:'spawnSync npm ETIMEDOUT'}, stdout:'  1) a › b\n'}` → the `smoke` step detail contains `ETIMEDOUT`; fails on base.
- [ ] DW-1.3 (-44): `down` returning `{status:null, error:{message:'ENOENT'}}` → teardown detail contains `ENOENT` and not `exited null`; `down` status 2 → `exited 2`; down failure plus a throwing `removeDir` → both texts in the detail; fails on base.
- [ ] DW-1.4 (-45): `editorSourceHint({editor:true, editorSource:'D:/ed'})` contains `SELFCHECK_EDITOR_SOURCE` and `D:/ed`; `{editor:false}` returns `null`; an editor `--keep`-less failing run logs the hint after the `clean up by hand` line.
- [ ] DW-1.5 (-26, dirty): `why({stderr:' Container x Running\n', stdout:'FAIL volumes\n'})` contains both `Container x Running` and `FAIL volumes`; `why({})` is `''`; stdout-only equals the old tail.
- [ ] DW-1.6: `npm run test:scripts` green with every existing file unchanged (if an existing test pins the stderr-only `why` order, stop and report, do not edit it).
**Done when (command):** `npm run test:scripts`

**Difficulty:** MEDIUM · **Uncertainty:** low.

### Phase 2: Arguments, USAGE, in-container verify overlay (-52, -56, -71, -29)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: scripts/selfhost-check.mjs, scripts/test/selfhost-args-ho1l.test.mjs
**AC:** MS-3 (to be assigned): `--editor-source` alone is refused, USAGE states the real default, the in-container verify child carries the editor overlay, and an aborted health wait leaves no pending default timer.
**Risk:** normal

**Goal:** inputs mean what the help says.

**Scope:**
- IN: (D4) after the loop in `parseArgs`: `if (out.editorSource !== undefined && !out.editor) throw new Error('--editor-source needs --editor')` (the "needs a value" errors still win). (D5) USAGE line for `--editor-source`. (D6) `containerVerifyArgs(backupDir, { https = false, editor = false } = {})` passes `{ https, editor }` to `composeArgs`; the `runCheck` call passes `editor`. (D8) a module-level `abortableDelay(ms, signal)` (setTimeout cleared by `abort`, resolves on either) used as the default `sleep` of `waitHealthy` and `waitEditor` only when no `sleep` is injected; the default parameter value `ms => new Promise(...)` is replaced by a sentinel check `sleep ?? (ms => abortableDelay(ms, signal))`.
- OUT: injected-sleep behaviour (HO1j), `--help` text beyond that line.

**Edge cases:** `--editor-source d --editor` and `--editor --editor-source d` both fine; `--editor-source` last with no value → "needs a value"; `containerVerifyArgs` without editor equals today's array exactly; abort before the first sleep.

**Done when:**
- [ ] DW-2.1: `parseArgs(['--editor-source','D:/e'])` throws `/needs --editor/`; with `--editor` returns the key; fails on base.
- [ ] DW-2.2: `USAGE` text contains `../../WebEngineTSEditor` and not `sibling`; fails on base.
- [ ] DW-2.3: `containerVerifyArgs('/b', {editor:true})` contains `docker-compose.selfcheck-editor.yml`; `containerVerifyArgs('/b')` deep-equals today's array (recorded literal in the test); `runCheck({verifyInContainer:true, editor:true})` passes the overlay to the verify child.
- [ ] DW-2.4 (dirty): with fake timers/`process.getActiveResourcesInfo()` count, `waitHealthy` with the default sleep and an abort during the sleep leaves no `Timeout` resource added by it; no unhandled rejection.
- [ ] DW-2.5: `npm run test:scripts` green.
**Done when (command):** `npm run test:scripts`

**Difficulty:** LOW · **Uncertainty:** medium (D8 timer assertion; fall back to counting `clearTimeout` calls through a patched global if `getActiveResourcesInfo` is unreliable).

### Phase 3: Port probe retry (-37, -50)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** virtual-lab: scripts/selfhost-check.mjs, scripts/test/selfhost-port-retry-ho1l.test.mjs
**AC:** MS-3 (to be assigned): a port held for a moment is reported free once the holder leaves, a port held longer is still busy.
**Risk:** normal

**Goal:** the runCheck tests stop failing because another process touched 8051 for a moment.

**Scope:**
- IN: `portFree(port, { attempts = 3, delayMs = 100, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {})`: on a busy answer retry up to `attempts` total with `sleep(delayMs + Math.floor(Math.random() * delayMs))`; return `false` after the last busy answer. The three-address probe body becomes an inner `probeOnce(port)` unchanged. Callers pass nothing new.
- OUT: DEFAULT_PORT, runCheck's port step text, the four frozen test files.

**Edge cases:** a free port returns after one probe with no sleep; `attempts: 1` equals today's behaviour; EAFNOSUPPORT on `::` still means free.

**Done when:**
- [ ] DW-3.1: a real listener on a `freePort()` released after 150 ms by a timer, `portFree(p, {attempts:4, delayMs:100})` resolves `true`; fails on base (base is single-shot, returns `false` while held).
- [ ] DW-3.2 (dirty): a listener held for the whole test → `false`, and the injected `sleep` was called `attempts - 1` times; `attempts: 1` → one probe, no sleep.
- [ ] DW-3.3: `selfhost-port.test.mjs`, `selfhost-port-ipv6.test.mjs` unchanged and green.
- [ ] DW-3.4 (recorded, not asserted): the commit body lists what stays flaky and blocked: test guard — `selfhost-interrupt.test.mjs:229` 500 ms timing assertion, `selfhost-port-ipv6.test.mjs` without an IPv6 early return, the vacuous `selfhost-port.test.mjs` case, `selfhost-interrupt.test.mjs:497` and `selfhost-incontainer-verify.test.mjs:166` always-true assertions; and that the four runCheck files still depend on 8051 being free for about 0.3 s.
**Done when (command):** `npm run test:scripts`

**Difficulty:** LOW · **Uncertainty:** low.

---
## Test Coverage
**Level:** 100% of changed routines; the `isMain` block is not touched.
## Test Plan
- [ ] Each phase's new test file; the `runCheck` harness is copied from `selfhost-interrupt.test.mjs` into the new files.
- [ ] Must fail on base: DW-1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 3.1.
## Assumptions
- No existing test pins `why()` with both streams filled (checked by grep at plan time for the callers; DW-1.6 re-checks by running everything).
## Decision Log
- Retry over env switch (research D9); hint line over changing `manualTeardownCommand` (D3).
## Notes
- Serial-file conflicts on `scripts/selfhost-check.mjs`: HO1j+HO1b3 (start after they land: they change `sleepInterruptible`, `interruptMessage`, `isMain`, the verify-child detail), HO1i does not touch it. No other open row.
- Not in this row: -51 (async runner), -41, -49, -72 and the frozen timing assertion (blocked: test guard).
