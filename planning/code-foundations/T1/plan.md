# Plan: T1 warm the engine import in a `beforeAll` in 8 engine test files

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Design (changes the plan's form, same 8 files): instead of a `beforeAll` warm-up use a top-level `await import("../src/engine/core/Application")` (or the file's own loader), as 26 other files already do. It has no timeout, so the flake is gone, not moved. One added line per file, adjacent to the imports, no blank line, no vitest import change. The reviewer's allow-list is exactly `^\+await import\("\.\./src/engine/core/Application"\);$`; every other added or removed line is a finding. Stubs a file installs before importing must still come first: read each file; if one needs stubs at import time, leave that file out and report it.
> 2. If committing or pushing the branch is refused, stop and report. Never set `WE_OWNER_OVERRIDE`, never use `--no-verify`, never edit gate files. Workers push a task branch; the owner lands it.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (about 30 added lines in 8 test files, 0 source lines). **Base:** WebEngineTS `ms/2` (`db8aa0f`).
---
## Context
**Problem:** eight engine test files call `await import("../src/engine/core/Application")` (and a few siblings) from a helper that a test or hook body runs, so the first test pays the 10-30 s cold transform against the 30 s test budget and times out under load.
**Success:** the same tests, with the same assertions, import in a `beforeAll` (hook budget). Facts: `code-foundations/T1/research.md`; read it first.
**Authorisation:** owner decision #33 (2026-11-30): one separate commit in WebEngineTS that touches only the files below, written by a worker on a task BRANCH, reviewed by a fresh Claude session, pushed as the branch and landed by the owner. Workers never set `WE_OWNER_OVERRIDE` and never merge it.

## Constraints
- Touch exactly these 8 files and nothing else: `tests/ApplicationCaptureFrame.test.ts`, `tests/ApplicationDisposeInput.test.ts`, `tests/CameraTargetTexture.test.ts`, `tests/DestroyBeforeRender.test.ts`, `tests/LoopFrameIntegrity.test.ts`, `tests/PhysicsResetOnDispose.test.ts`, `tests/RenderBackend.test.ts`, `tests/TimeResetOnDispose.test.ts`. The other 26 of the 34 files stay untouched (they import at top level; research fact 3).
- Must not change: any assertion, any test or describe name, test order, the count of tests, `vitest.config.ts`, any timeout, any `skip`/`todo`.
- Test guard: this commit edits guarded files, so the gate refuses it for agents. It is the #33 exception; nothing else may ride in it (no source, no CHANGELOG).
- Serial files: none of the 8 is touched by an in-flight row. RenderTextureFrame (C6r8) is deliberately not in this plan.

---
## Implementation Phases

### Phase 1: add a warm-up `beforeAll` to the 8 files
**Skills:** none -- mechanical test edit
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: tests/ApplicationCaptureFrame.test.ts, tests/ApplicationDisposeInput.test.ts, tests/CameraTargetTexture.test.ts, tests/DestroyBeforeRender.test.ts, tests/LoopFrameIntegrity.test.ts, tests/PhysicsResetOnDispose.test.ts, tests/RenderBackend.test.ts, tests/TimeResetOnDispose.test.ts
**AC:** MS-3 (to be assigned): the eight files import the engine in a `beforeAll`, and the suite has the same tests and assertions as before.
**Risk:** normal

**Goal:** the cold transform is paid by a hook, not by the first test.

**Scope:**
- IN: per file, exactly two edits.
  1. Add `beforeAll` to the existing `import { ... } from "vitest";` line (append it after the existing names).
  2. Add one top-level block just before the file's first top-level `beforeEach(` or `describe(` (whichever comes first; for CameraTargetTexture, RenderBackend and others where `beforeEach` is inside `describe`, before the first `describe(`):
  ```ts
  // Warm the module cache in a hook: the cold transform of the engine is charged to hookTimeout, not to the first test.
  beforeAll(async () => { await <WARM-UP>; });
  ```
  `<WARM-UP>` per file (only imports the file already makes, same specifiers):
  | File | WARM-UP |
  |---|---|
  | ApplicationCaptureFrame | `Promise.all([import("../src/engine/core/Application"), import("../src/engine/core/ui/Canvas")])` |
  | ApplicationDisposeInput | `loadApplication()` |
  | CameraTargetTexture | `Promise.all([loadApplication(), import("../src/engine/core/SceneManager")])` |
  | DestroyBeforeRender | `loadApplication()` |
  | LoopFrameIntegrity | `loadApplication()` |
  | PhysicsResetOnDispose | `Promise.all([loadApplication(), loadPhysics(), loadPhysicsWorld()])` |
  | RenderBackend | `Promise.all([loadApplication(), import("../src/engine/core/diagnostics/MemoryProfiler")])` |
  | TimeResetOnDispose | `Promise.all([loadApplication(), loadTime()])` |
- OUT: helper bodies, test bodies, `vitest.config.ts`, the other 26 files, RenderTextureFrame.

**Edge cases:** the import now runs before `installDomStubs()`. Run each file alone after editing (`npx vitest run tests/<File>.test.ts`). If a file throws at import for a missing `window` or `document`, wrap the warm-up in that file's own stub installer and restore it in the same hook (`const restore = installDomStubs(); try { await ...; } finally { restore(); }`; in ApplicationCaptureFrame the installer is `installDom({ width: 1, height: 1 })` and its `.restore()`). Do nothing else to fix a failure; report it.

**Done when:**
- [ ] DW-1.1: `git diff --stat db8aa0f -- .` lists exactly the 8 files and no other path.
- [ ] DW-1.2: the names and counts check (Test Plan 1) prints no `DIFF`.
- [ ] DW-1.3: removed lines are only the 8 vitest import lines; every added line is that import line or one of the 2 warm-up lines (Test Plan 2 prints `OK`).
- [ ] DW-1.4 (dirty): each of the 8 files passes when run alone, so the import without DOM stubs works.

**Done when (command):** `npx vitest run tests/ApplicationCaptureFrame.test.ts tests/ApplicationDisposeInput.test.ts tests/CameraTargetTexture.test.ts tests/DestroyBeforeRender.test.ts tests/LoopFrameIntegrity.test.ts tests/PhysicsResetOnDispose.test.ts tests/RenderBackend.test.ts tests/TimeResetOnDispose.test.ts && npx tsc --noEmit`

---
## Test Coverage
**Level:** no new test. This changes the harness of existing tests, so no new test can fail on the base for it. The proof is the before/after comparison below.

## Test Plan
**Reviewer verification that nothing is weakened** (run on the branch; base is `db8aa0f`; `TMP` is the OS temp dir):
1. Test and describe names, and `expect(` counts, before and after:
   ```
   for f in ApplicationCaptureFrame ApplicationDisposeInput CameraTargetTexture DestroyBeforeRender LoopFrameIntegrity PhysicsResetOnDispose RenderBackend TimeResetOnDispose; do
     P='^\s*(test|it|describe)(\.each)?\(\s*("[^"]*"|`[^`]*`)'
     git show db8aa0f:tests/$f.test.ts | grep -oE "$P" > $TMP/$f.b
     grep -oE "$P" tests/$f.test.ts > $TMP/$f.a
     B=$(git show db8aa0f:tests/$f.test.ts | grep -oE 'expect(\.[a-zA-Z]+)?\(' | wc -l)
     A=$(grep -oE 'expect(\.[a-zA-Z]+)?\(' tests/$f.test.ts | wc -l)
     cmp -s $TMP/$f.b $TMP/$f.a && [ "$A" = "$B" ] || echo "DIFF $f $B $A"
   done; echo checked
   ```
   Expected: no `DIFF` line. Baseline tests/`expect(` per file: ApplicationCaptureFrame 8/19, ApplicationDisposeInput 5/12, CameraTargetTexture 9/33, DestroyBeforeRender 4/10, LoopFrameIntegrity 4/7, PhysicsResetOnDispose 3/15, RenderBackend 10/26, TimeResetOnDispose 2/8.
2. Only the allowed lines changed (prints `OK` or the offending lines then `BAD`):
   `git diff -U0 db8aa0f -- tests | grep -E '^[-+]' | grep -vE '^(\+\+\+|---)' | node -e "let bad=0;for(const l of require('fs').readFileSync(0,'utf8').split('\n').filter(Boolean)){const ok=/^[-+]import \{[^}]*\} from \"vitest\";$/.test(l)||/^\+\/\/ Warm the module cache in a hook/.test(l)||/^\+beforeAll\(async \(\) => \{ await .*; \}\);$/.test(l);if(!ok){bad++;console.log(l)}}console.log(bad?'BAD':'OK')"`
3. Runner totals before and after: on the branch `npx vitest run --reporter=json --outputFile=$TMP/after.json`; on a clean checkout of `db8aa0f` the same into `before.json`; then `node -e "const r=require(process.argv[1]);console.log(r.numTotalTests,r.numPassedTests,r.numFailedTests,r.numPendingTests,r.numTodoTests)" <file>`. Expected: equal `numTotalTests`, `numFailedTests` 0, pending 0, todo 0. Put both lines in the commit message.
4. No config touched: `git diff --stat db8aa0f -- vitest.config.ts package.json` is empty.

**Regression check (builder, once, last):** run the whole suite with `--maxWorkers` equal to the CPU count while `npm run build` runs in a second shell; record green in the commit message. If it fails, do not raise a timeout; report it.

## Assumptions
- Application has no import-time DOM access (research fact 7); DW-1.4 proves it.

## Decision Log
- D1 touch 8 files, not 34. D2 warm-up hook, no helper rewrite. D3 no timeout change. D4 PlayerRuntime and ClaudeTypecheckHooks stay out (all in `research.md`).

## Notes
- Serial-file conflicts: none with in-flight rows (they touch `src/`). RenderTextureFrame.test.ts belongs to C6r8's exception commit and is not edited here.
- Branch: one commit, tests only, pushed as a task branch; fresh Claude review runs the four checks; the owner lands it (#33).
- Honest limit: `hookTimeout` equals `testTimeout` (30 s), so the gain is a separate budget for the import, not more total time.
