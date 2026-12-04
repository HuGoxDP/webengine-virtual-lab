# Plan: C2r — restore Unity's wording in a GameObject comment

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (1 line)
**Base:** WebEngineTS db8aa0f (ms/2)

## Context
Re-verified: `src/engine/core/GameObject.ts:643` still reads "inactive during start startup". Unity's sentence is "inactive during start up".

## Constraints
Comment only. No test change. No CHANGELOG entry needed (no behaviour change).

## Implementation Phases
### Phase 1: fix the comment
**Skills:** none -- one-word comment edit
**Model:** haiku
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/GameObject.ts
**AC:** MS-3 (to be assigned): the comment quotes "inactive during start up".
**Risk:** normal
Goal: replace `start startup` with `start up` on line 643 only.
Scope IN: that word. OUT: any code.
**Done when:**
- DW-1.1: `grep -c "start startup" src/engine/core/GameObject.ts` prints 0 and the line contains "inactive during start up".
**Done when (command):** `git diff --stat` shows one file, one line; `npx tsc --noEmit` passes.

## Test Coverage / Test Plan
A comment has no test; the typecheck is the check. No new test file (nothing to fail on base).

## Notes
Serial-file conflict: C6r3+M0.2hr6 touches Application.ts, not GameObject.ts; none expected.
