# Plan: R2rt — KTX2 transcode at runtime: close the stale row, fix the manual-check text
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (≈ 20 doc lines, 0 code). **Base:** `origin/ms/2` (virtual-lab `9ded4f5`).

## Context
**Problem:** the roadmap says the transcode is never called at runtime. Today it is (research facts 1-3); only the Benchscene3 spec self-skips (fact 4) and the Ukrainian manual check says otherwise (fact 6).
**Success:** the manual check names the two automatic specs and the real reason Benchscene3 skips. Facts and decisions: `code-foundations/R2rt/research.md`.

## Constraints
- Test guard: no test file edited. No code change. `«Що нового»` in `docs/self-host.md` untouched. Docs in Ukrainian.
- Not touched: `ktx2.spec.ts`, `ktx2-render.spec.ts`, ScenarioCreator, the engine.
- Docker is not needed to build this phase; the confirming spec run is a lead action (Notes).

## Implementation Phases

### Phase 1: Correct manual-browser-checks §5
**Skills:** none -- Ukrainian doc edit
**Model:** haiku
**Gate:** Minimal
**Depends on:** none
**File scope:** virtual-lab: docs/manual-browser-checks.md
**AC:** MS-3 (to be assigned): the §5 note states that the runtime transcode is proven by `e2e/tests/ktx2-render.spec.ts` and that Benchscene3 loads `.jpg` because `Resources.preferExtension` is null.
**Risk:** normal

**Goal:** a reader of §5 is not told the transcoder is never invoked.

**Scope:**
- IN: replace only the blockquote at lines 290-295 (starts `> **Станом на 2026-08-13`) with a 4-line Ukrainian note: (a) `ktx2-render.spec.ts` (DW-5.5) loads a `.ktx2` in the player and checks transcoder fetch + a compressed GPU format; (b) Benchscene3 still loads `.jpg` because `Resources.preferExtension` is `null` outside the benchmark harness, so `ktx2.spec.ts` test 3 skips itself; (c) the expected ≈ 242 MB is therefore not a failure.
- OUT: lines 256-290; every other section; any `.ts`.

**Edge cases:** keep the surrounding `---` and the heading `## 5a.` unchanged; no new Markdown heading.

**Done when:**
- [ ] DW-1.1: the file contains `ktx2-render.spec.ts` and `preferExtension` inside §5, and no longer contains the sentence `жодного разу не запитується`.
- [ ] DW-1.2: `git diff --stat` shows only `docs/manual-browser-checks.md`.
**Done when (command):** `cd virtual-lab && node --test backend/test/unit` (existing docs-pinning tests still pass).

## Test Coverage
Doc-only. Two grep checks (DW-1.1) plus the existing unit suite as a regression guard. No dirty test: no code path.

## Test Plan
- Fails on base: `grep -c "ktx2-render.spec" docs/manual-browser-checks.md` is 0 before, 1 after.
- Lead action (not a phase): with Docker on, `cd virtual-lab/e2e && npx playwright test ktx2-render.spec.ts ktx2.spec.ts`; expect render spec green, Benchscene3 test skipped.

## Decision Log
- Row kept as "already fixed + docs"; rejected: a new Ktx2Probe scenario (needs an encoder, `*.ktx2` is gitignored) and forcing the flag in Benchscene3 (breaks the A/B).

## Notes
Serial files: `docs/manual-browser-checks.md` is touched by no in-flight row (HO1i edits `docs/self-host.md`, HO1j `scripts/selfhost-check.mjs`). PLAN.md §2.3 item 3 should be deleted by the lead when the row closes (CHANGELOG entry). Row text wrong: "never called at runtime".
