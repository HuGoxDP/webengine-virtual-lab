# BH1-E1b plan: coroutine safety, reusable waits, next-frame resume, Start before Update

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** risk (loop ordering). **Research:** research.md.
**Spec:** `.workers/milestones/MS-3/spec.md` AC-3, AC-4, AC-5, AC-6 (U-1, decision "Start order").
Rule: existing tests are never modified; new test files only. Comments few and short.

**Order with BH1-E1a:** E1a (`Application.ts` only) lands first; this row touches no file of E1a, so it may be
built in parallel and rebased; its full gate runs on top of E1a.
**Hub files:** `src/engine/core/GameObject.ts` — also BH1-E7a (`layer` accessor, top of class) and possibly BH1-E1c
(scene re-homing); this row only adds `_systemStart` next to `_systemUpdate` (~line 1128).
`src/engine/core/Scene.ts` — possibly BH1-E1c (scene registry); this row only touches the pass constants,
`_update` and `_runObject`. `CHANGELOG.md` — every engine row.

## Phase 1 — Coroutine runner: snapshot ticks and per-coroutine wait time
**File scope:** WebEngineTS: `src/engine/core/Coroutine.ts`, `tests/CoroutineMutation.test.ts` (new)
**AC:** AC-3, AC-4
**Risk:** risk
Steps:
1. `Coroutine`: add `/** @internal */ public _waitElapsed = 0;`.
2. `_advance(co)`: after storing `co._currentYield = result.value`, set `co._waitElapsed = 0`.
3. `tickUpdate`: `WaitForSeconds` → `co._waitElapsed += dt; if (co._waitElapsed >= y._duration) advance`;
   `WaitForSecondsRealtime` same with `udt`. Leave `_elapsed` fields on the instructions unused (do not delete —
   public-ish shape) or delete them if nothing else reads them (`grep -rn "_elapsed" src` shows only UITween's own).
4. All three ticks: replace the reverse live-index loop with a private helper
   `_tick(resolve: (co: Coroutine) => boolean)`: copy `_coroutines` into a reusable private scratch array
   (`this._scratch.length = 0; push(...)`), loop it forward; skip `co._isFinished`; when `resolve(co)` is true call
   `_advance(co)`. After the loop, compact `_coroutines` in place removing finished entries (keeps coroutines
   started during the tick). Each tick's existing branch logic becomes its `resolve` (no per-call closures: write
   the three as private methods or a `switch` on a phase constant).
New test `tests/CoroutineMutation.test.ts` (drive `new CoroutineRunner()` like `tests/Coroutine.test.ts`, setting
`Time` deltas with `Time._update`):
- coroutine A (index 0) and B; B calls `runner.stopAllCoroutines()` on resume → tick throws nothing; A and B finished.
- B calls `runner.stopCoroutine(A)` when A is earlier → each coroutine's step counter advanced at most once that tick.
- one `const w = new WaitForSeconds(0.5)` yielded three times: total ticks of 0.1 s needed each time ≥ 5 (≥ 0.5 s).
- same with `WaitForSecondsRealtime` and `timeScale 0`.
- two coroutines yielding the **same** `WaitForSeconds` instance started 0.2 s apart each wait their own 0.5 s.
- dirty: a coroutine that throws is finished and removed; the rest still advance.
**Done when:** `npx vitest run tests/CoroutineMutation.test.ts tests/Coroutine.test.ts tests/CoroutineWhileDisabled.test.ts` passes; `npm run typecheck` clean.
- [ ] DW-1.1 stopAll/stopCoroutine inside a coroutine: no throw, no double advance
- [ ] DW-1.2 a reused wait instance waits its full duration each time
- [ ] DW-1.3 existing coroutine suites green

## Phase 2 — Coroutines started in start/update resume next frame
**File scope:** WebEngineTS: `src/engine/core/Coroutine.ts`, `src/engine/core/ScriptableBehaviour.ts`,
`tests/CoroutineNextFrame.test.ts` (new)
**AC:** AC-5
**Risk:** risk
**Depends on:** Phase 1 (same file)
Steps:
1. `CoroutineRunner`: `/** @internal */ public static _deferDepth = 0;`. `Coroutine`: `/** @internal */ public _deferUpdateTick = false;`.
2. `startCoroutine`: after the first `_advance`, if not finished and `CoroutineRunner._deferDepth > 0`, set
   `co._deferUpdateTick = true`.
3. `tickUpdate` resolve: first `if (co._deferUpdateTick) { co._deferUpdateTick = false; return false; }`.
   `tickLateUpdate`: for every unfinished coroutine clear `_deferUpdateTick` (before the WaitForEndOfFrame check).
4. `ScriptableBehaviour._runUpdate`: wrap the `start()` and `update()` calls in
   `CoroutineRunner._deferDepth++; try { … } finally { CoroutineRunner._deferDepth--; }` (one try around both;
   `tickUpdate` stays outside the window). Same wrap in the new `_runStart` of phase 3.
New test `tests/CoroutineNextFrame.test.ts`:
- repro shape: `update()` starts a coroutine that logs "a", `yield null`, logs "b"; `go._systemUpdate()` → `["a"]`;
  again → `["a","b"]`.
- same with the coroutine started in `start()`.
- A.update starts a coroutine on B where B is earlier in the walk: through `scene._update(); scene._lateUpdate();`
  it resumes in the next `scene._update()`, not two frames later.
- coroutine started from test code (outside callbacks) then `runner.tickUpdate()` resumes immediately (base kept).
- dirty: `update()` throws after `startCoroutine` with `isolateCallbackErrors` on → `_deferDepth` is back to 0.
**Done when:** `npx vitest run tests/CoroutineNextFrame.test.ts tests/Coroutine.test.ts tests/CoroutineWhileDisabled.test.ts tests/EditModeCompat.test.ts` passes; typecheck clean.
- [ ] DW-2.1 first `yield null` resumes on the next frame for start/update starts
- [ ] DW-2.2 cross-behaviour start resumes exactly one frame later
- [ ] DW-2.3 depth counter restored on throw

## Phase 3 — Every pending start() before any update()
**File scope:** WebEngineTS: `src/engine/core/Scene.ts`, `src/engine/core/GameObject.ts`,
`src/engine/core/ScriptableBehaviour.ts`, `tests/StartBeforeUpdate.test.ts` (new)
**AC:** AC-6
**Risk:** risk
**Depends on:** Phase 2 (same file `ScriptableBehaviour.ts`)
Steps:
1. `Scene.ts`: add `const PASS_START = 3;` (extend the `UpdatePass` type), `_runObject` case →
   `go._systemStart(order, walk)`. `_update()` becomes `this._runPass(PASS_START); this._runPass(PASS_UPDATE);`.
2. `GameObject.ts`: `_systemStart(order, walk)` — copy of `_systemUpdate` calling `component._systemStart()`.
3. `ScriptableBehaviour.ts`: `_systemStart()` with the same guards as `_systemUpdate` (exists, activeInHierarchy,
   `_lifecycleAllowed`, isolation try/catch → `_onCallbackError("start", error)` — check the accepted names of
   `_onCallbackError`; use `"update"` if `"start"` is not a member). Body `_runStart()`:
   `if (this.enabled && !this._started) { defer-window { this.start(); } this._started = true; }` — **no**
   coroutine tick here. `_runUpdate` keeps its own `!_started` fallback unchanged.
New test `tests/StartBeforeUpdate.test.ts`:
- roots [A, B] each logging start/update; `SceneManager.activeScene._update()` → `["A.start","B.start","A.update","B.update"]`.
- child objects: start of a child precedes the root sibling's update.
- `@ExecutionOrder` classes: starts in order passes, then updates.
- behaviour added during A.update: no start this frame; next frame start then update.
- behaviour with `enabled = false` at the start pass, enabled in A.update: its fallback start+update still run once
  before its first update (no double start).
- `Application.updateEditMode` with an `@ExecuteAlways`-style decorated script (see `tests/EditModeCompat.test.ts`) still starts once.
- dirty: A.start throws with isolation on → B.start and both updates still run; A.start retried next frame (base rule).
**Done when:** `npx vitest run tests/StartBeforeUpdate.test.ts tests/EditModeCompat.test.ts tests/EditModeFrame.test.ts` passes; typecheck clean.
- [ ] DW-3.1 all pending starts precede every update of the frame
- [ ] DW-3.2 no double start; late-enabled behaviour still started before its update
- [ ] DW-3.3 edit mode and execution-order passes unchanged apart from the order

## Phase 4 — Integrator
**File scope:** WebEngineTS: `CHANGELOG.md`
**AC:** AC-3…AC-6
**Risk:** normal
`## [Unreleased]` → `### Fixed`: stop*Coroutine inside a coroutine is safe; cached `WaitForSeconds` waits each time;
`yield null` from start/update resumes next frame. `### Changed`: Start of every new behaviour now runs before any
Update of the frame (Unity order); coroutines of one behaviour resume in start order. No measured number changes.
Full gate: `npx vitest run`, `npm run typecheck`.
- [ ] DW-4.1 CHANGELOG entries present
- [ ] DW-4.2 full suite and typecheck green

**Parallelism:** phases 1 → 2 → 3 are sequential (shared files). Phase 3's `Scene.ts`/`GameObject.ts` edits could
start beside phase 2 if a second coder takes them, merging `ScriptableBehaviour.ts` last.
