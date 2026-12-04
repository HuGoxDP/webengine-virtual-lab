# Plan: HO1j — interrupt path of `selfhost-check`; HO1b3 — the verify child's own words (MS-2)
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (≈ 50 non-test lines). **Base:** `origin/ms/2` (HO1b2 landed, `9ded4f5`). Covers ROADMAP rows **HO1j** and **HO1b3**.
---
## Context
**Problem:** with a `signal`, a rejection of the injected `sleep` is swallowed; a second Ctrl+C between the clone and
`up` prints nothing and leaves a temp clone the admin does not know about; and a failed `--verify-in-container` child
reports compose's progress line instead of the verifier's reason.
**Success:** AC-18 (hidden), AC-17's "child's output tail" with a chatty compose, the CLI wiring part of AC-26 (manual),
U-8. Facts 1–11 and decisions D1–D6: `code-foundations/HO1j/research.md`. **Read it first.**

## Constraints
- **Test guard:** no existing test file, `e2e/` file or `test*` script is modified, deleted or renamed. New tests go in
  the new files below (the `scripts/test/*.test.mjs` glob runs them). No `skip`/`todo`. No test spawns `git diff` against
  a branch name.
- U-8: every docker/git command, step, detail and `parseArgs` output stays the base's, except the failed verify
  child's detail (D6). `installSignalHandlers`, `manualTeardownCommand` and `why()` are not edited (D5).
- Not touched: `package.json`, compose files, `backup/**`, `docs/**`.
- One branch, two commits (phase order), one landing. risk (concurrency) → a line in `premerge-queue.md`.

---
## Implementation Phases

### Phase 1: The rejecting sleep, `interruptMessage`, the CLI wiring
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: scripts/selfhost-check.mjs, scripts/test/selfhost-interrupt-message.test.mjs
**AC:** AC-18, AC-26 (CLI wiring), U-8
**Risk:** risk

**Goal:** a rejection of `sleep` is never lost, and a second Ctrl+C from the moment the clone dir exists names what the
admin has to clean up.

**Scope:**
- IN: `sleepInterruptible` per D1; new export `interruptMessage` beside `manualTeardownCommand` per D3 (with JSDoc); the
  `isMain` block per D4 (`git` wrapper, `exec` wrapper, `command`) and its comments.
- OUT: everything in Constraints; a seam or env switch for the CLI block.

**Edge cases:**
- abort and rejection together (a signal-aware sleep that rejects *because of* the abort) → `interrupted`, no throw;
- a sleep that throws synchronously → rejects with that error, listener removed;
- a rejection arriving after the abort already resolved the wait → no unhandled rejection;
- `--editor` and `--https` runs: the post-`up` text carries the same overlays as today;
- the temp dir already removed by teardown → `command()` is null, exit 130 without a line (D4).

**Produces:** `sleepInterruptible` / `interruptMessage` as in D1/D3. Phase 2 edits the same file.

**Done when:**
- [ ] DW-1.1 (AC-18): `waitHealthy` with a sleep rejecting `err` rejects with the **same object** with and without a
  `signal`; a synchronously throwing sleep too.
- [ ] DW-1.2: with a counting fake signal, adds equal removes after resolve, abort, reject and sync throw (DEBT -34, live).
- [ ] DW-1.3: an abort during a never-resolving sleep returns `{ok: false, reason: 'interrupted'}` with no wall-clock
  assertion (DEBT -33); a sleep that rejects on the abort gives the same result; a rejection one tick after the abort
  raises no `unhandledRejection` (listener removed in `finally`).
- [ ] DW-1.4 (AC-18): `interruptMessage({cloneDir, upStarted: false, https})` is one line with `cloneDir` and
  `path.dirname(cloneDir)` and without `docker`; with `upStarted: true` it equals `manualTeardownCommand({https, cloneDir})`
  for https true and false, and `manualTeardownCommand({https, editor: true, cloneDir})` with `editor: true`.
- [ ] DW-1.5 (DEBT -35): `runCheck` with abort **and** non-zero status in each of the backup run, the restore child,
  `npm ci`, `playwright install` and smoke → `failed === 'interrupted'`, both teardown commands ran, temp dir gone. If one
  does not hold on the base, stop and report it; do not change `runCheck`.
- [ ] DW-1.6 (wiring, static): in the `isMain` source the clone target is set before `runCommand` is called, `upStarted`
  before the `up` child, and `editor` is passed to `interruptMessage`.
- [ ] DW-1.7: `npm run test:scripts` green; run by hand (not in a test):
  `git diff --name-only --diff-filter=MDR origin/ms/2... -- scripts/test backup package.json package-lock.json docs e2e` prints nothing.

**Difficulty:** LOW · **Uncertainty:** low.

### Phase 2: A failed in-container verification shows the verifier's output (HO1b3)
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** virtual-lab: scripts/selfhost-check.mjs, scripts/test/selfhost-incontainer-detail.test.mjs
**AC:** AC-17, U-8
**Risk:** risk

**Goal:** the `backup` step's detail names the reason even when compose writes progress to stderr.

**Scope:**
- IN: `childTail(res)` per D6, used in place of `why(child)` for the failed verify child only.
- OUT: `why()`, every other child, `containerVerifyArgs`.

**Edge cases:** both streams empty (`why` fallback: exit status or signal); `status: null` with `error` (ENOENT,
timeout); a stdout longer than the cap (the last line survives); CRLF output; `undefined` streams.

**Done when:**
- [ ] DW-2.1 (AC-17): `runCheck({verifyInContainer: true})` with a verify child `{status: 1, stdout: 'FAIL volumes\nnot verified: X\n', stderr: ' Container VLCheckDatabase  Running\n'}`
  → `failed === 'backup'`, the detail contains `not verified: X`, and both teardown commands ran.
- [ ] DW-2.2: stdout empty → the detail has the stderr tail; both empty → equals `why(child)`; `error` set → its message is in the detail.
- [ ] DW-2.3: a 10 000-character stdout ending in `not verified: X` → detail ≤ 300 characters and contains `not verified: X`.
- [ ] DW-2.4 (env clause, fact 11): the verify child's `opts.env` **is an object** that has PATH (any case) and none of
  `COMPOSE_INTERPOLATED`, with those names exported in the parent's environment during the test.
- [ ] DW-2.5: `npm run test:scripts` green, `selfhost-incontainer-verify.test.mjs` unchanged.
**Done when (command):** `npm run test:scripts`

**Difficulty:** LOW · **Uncertainty:** low.

---
## Test Coverage
**Level:** 100% of the changed routines; the CLI block by DW-1.6 and the manual AC-26 run.
## Test Plan
- [ ] DW-1.1–DW-1.6 in `selfhost-interrupt-message.test.mjs`, DW-2.1–DW-2.4 in `selfhost-incontainer-detail.test.mjs`; the
  `runCheck` harness is copied from `selfhost-interrupt.test.mjs`, never imported from a test file.
- [ ] Must fail on the base (record "fails on base: yes" in the commit body): DW-1.1 with a signal, DW-1.2 sync throw,
  DW-1.4, DW-2.1, DW-2.3.
---
## Notes
- DEBT closed on landing: `D-20261123T1540Z-30`, `D-20261124T1857Z-32`, `-33`, `-34`, `-35` (the last three by new tests).
- Pre-merge review: D4's order, that no path prints a directory that is gone, the listener order of D1, and that no secret
  can reach `childTail` (the verifier prints file names only).
