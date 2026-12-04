# HO1l W2 Report — selfhost-check failure reporting, args/USAGE/overlay, port-probe retry

## Branch / Worktree
- Branch: `HO1l-ho1l-selfhost-report` (pushed to origin)
- Worktree: `/e/Projects/WebstormProjects/WebEngine/.workers/W2/virtual-lab`
- Base: `origin/ms/2` @ c7990ba

## Commits (origin/ms/2..HEAD)
```
6bc588d Add Phase 3: portFree retry with jittered delay (-37, -50)
8d02603 Commit Phase 1: failure reporting tests and selfhost-check.mjs edits
169ae31 Add Phase 2: parseArgs guard, USAGE fix, editor overlay in containerVerifyArgs, abortableDelay default sleep
```

## Changed files
```
scripts/selfhost-check.mjs                     | 170 +++++++++++++------
scripts/test/selfhost-args-ho1l.test.mjs       | 100 ++++++++++++
scripts/test/selfhost-port-retry-ho1l.test.mjs |  81 ++++++++++
scripts/test/selfhost-report-ho1l.test.mjs     | 215 +++++++++++++++++++++++++
4 files changed, 521 insertions(+), 45 deletions(-)
```

## Tests written and what each pins

### Phase 1 — selfhost-report-ho1l.test.mjs (8 tests)
| Test | DEBT | Pins |
|------|------|------|
| DW-1.1 | -42 | aborted up → no `docker compose logs` spawn; failed=interrupted |
| DW-1.2 | -43 | smoke spawn error → detail names the error message |
| DW-1.3a | -44 | down spawn failure (status null, ENOENT) → "failed: ENOENT", not "exited null" |
| DW-1.3b | -44 | down status 2 → "exited 2" |
| DW-1.3c | -44 | down ok + removeDir throws → EPERM in teardown detail (plan amendment D2b) |
| DW-1.4 | -45 | editorSourceHint: editor+source → hint line; no editor → null |
| DW-1.5 | -26 | why(): both stderr and stdout tails appear; empty input → '' |
| DW-1.6 | -55 | stray `// File: selfhost-check.mjs` comment removed |

### Phase 2 — selfhost-args-ho1l.test.mjs (7 tests)
| Test | DEBT | Pins |
|------|------|------|
| DW-2.1 | -52 | `--editor-source` without `--editor` throws /needs --editor/ |
| DW-2.1b | -52 | `--editor --editor-source d` and reversed order both parse fine |
| DW-2.1c | -52 | `--editor-source` last with no value → "needs a value" (wins over editor guard) |
| DW-2.2 | -56 | USAGE contains `../../WebEngineTSEditor`, not "sibling" |
| DW-2.3a | -71 | containerVerifyArgs with editor includes `docker-compose.selfcheck-editor.yml` |
| DW-2.3b | -71 | containerVerifyArgs without editor deep-equals today's array |
| DW-2.4 | -29 | waitHealthy with default sleep + abort during sleep → no unhandled rejection |

### Phase 3 — selfhost-port-retry-ho1l.test.mjs (4 tests)
| Test | DEBT | Pins |
|------|------|------|
| DW-3.1 | -37 | listener released after 50 ms → portFree with retries resolves true |
| DW-3.2 | -50 | held listener → false; sleep called attempts-1 times |
| DW-3.2b | -50 | attempts:1 → one probe, no sleep |
| DW-3.3 | -37 | default opts on a free port → true (no regression) |

## Test results (raw)
All three test files + full `npm run test:scripts`:
```
ℹ tests 481
ℹ suites 10
ℹ pass 481
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

## C# evidence
Not applicable (JavaScript port, no C# original).

## What remains / risks / deviations
- **DEBT -37, -50 (flaky note)**: The four runCheck harness files
  (`selfhost-{teardown-report,interrupt,abort-nonzero,run-command}.test.mjs`)
  still depend on port 8051 being free for ~0.3 s. The retry now tolerates a
  transient holder, but a holder that stays longer still gives false.
  Frozen files that remain flaky (test guard, not repairable here):
  - `selfhost-interrupt.test.mjs:229` — 500 ms timing assertion
  - `selfhost-port-ipv6.test.mjs` — no IPv6 early return
  - `selfhost-port.test.mjs` — vacuous case
  - `selfhost-interrupt.test.mjs:497` and `selfhost-incontainer-verify.test.mjs:166` — always-true assertions

- **Deviation (plan amendment D2b)**: DW-1.3c was amended per the binding
  review amendment: "down failure plus a throwing removeDir cannot happen"
  (HO1f3 skips removeDir when down fails). The test now covers case (b):
  down ok + removeDir throws → EPERM text only.

- **No existing test files or configs were edited.** All new tests are in
  three new files created via shell (noclobber-safe).

## Verify criteria covered
- MS-3 AC: an interrupted up spawns no log dump ✓ (DW-1.1)
- MS-3 AC: smoke/down/removeDir failures keep their error text ✓ (DW-1.2, 1.3a-c)
- MS-3 AC: editor stack cleanup hint names SELFCHECK_EDITOR_SOURCE ✓ (DW-1.4)
- MS-3 AC: why() shows both streams ✓ (DW-1.5)
- MS-3 AC: --editor-source alone is refused ✓ (DW-2.1)
- MS-3 AC: USAGE states the real default ✓ (DW-2.2)
- MS-3 AC: in-container verify child carries the editor overlay ✓ (DW-2.3)
- MS-3 AC: aborted health wait leaves no pending default timer ✓ (DW-2.4)
- MS-3 AC: a port held for a moment is reported free once the holder leaves ✓ (DW-3.1)
- MS-3 AC: a port held longer is still busy ✓ (DW-3.2)
