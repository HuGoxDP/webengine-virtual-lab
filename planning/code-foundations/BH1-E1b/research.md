# BH1-E1b research: coroutine safety, reusable waits, next-frame resume, Start before Update
**Status:** confirmed (autonomous). **Date:** 2026-12-03. Read against `origin/ms/3` (`7227c05`).
Spec: MS-3 AC-3…AC-6; shared decision "Start order"; U-1.
## Findings (verified in code)
- r1-2 — `src/engine/core/Coroutine.ts:221` `tickUpdate` (and `tickLateUpdate:294`, `tickFixedUpdate:315`) walk the **live** `_coroutines` array backwards. `stopAllCoroutines()` (`:191`, `length = 0`) from inside a resumed coroutine leaves `i` past the end → `co` undefined → TypeError; `stopCoroutine(earlier)` (`:182`, splice) shifts indices so a coroutine is visited twice in one tick.
- r1-3 — `Coroutine.ts:239,249`: `WaitForSeconds._elapsed` / `WaitForSecondsRealtime._elapsed` live on the instruction and are never reset, so a cached instance yielded again resumes after one frame.
- r1-4 — `src/engine/core/ScriptableBehaviour.ts:476-488` `_runUpdate` calls `start()`/`update()` and then `tickUpdate()`; `startCoroutine` (`Coroutine.ts:167`) runs to the first yield and pushes, so a coroutine started in `start`/`update` has its `yield null` resumed in the same frame.
- r1-7 — the same `_runUpdate` does `start(); update();` per behaviour in walk order, so A.update runs before B.start in the first frame. Walk: `Scene._update` → `_runPass(PASS_UPDATE)` → `_walk` → `GameObject._systemUpdate` (`Scene.ts:435-510`, `GameObject.ts:1128-1148`).
- Existing tests drive coroutines three ways: `runner.tickUpdate()` directly (`tests/Coroutine.test.ts`), `go._systemUpdate()` directly (`tests/CoroutineWhileDisabled.test.ts`, repro r1-4), and `Application.updateEditMode` / `scene._update()` (`tests/EditModeCompat.test.ts`). The fix must work for all three.
## Chosen fix
1. Ticks iterate a **snapshot** in start order (forward), skip `_isFinished`, then compact the live array.
2. Elapsed time moves onto the `Coroutine` (`_waitElapsed`), reset to 0 by `_advance` on every new yield.
3. A coroutine created while a `start()`/`update()` callback runs is marked `_deferUpdateTick`; the first `tickUpdate` that sees it, **or** the first `tickLateUpdate`, clears the mark instead of advancing. So it resumes on the next frame's update tick, also when it was started on another behaviour already ticked this frame. The window is a static depth counter on `CoroutineRunner`, raised by `ScriptableBehaviour` around the two callbacks.
4. A start pass: `Scene._update` runs `PASS_START` (new walk, same execution-order passes) before `PASS_UPDATE`; `GameObject._systemStart` → `ScriptableBehaviour._systemStart` calls a pending `start()`. `_runUpdate` keeps its `if (!_started) start()` fallback for a behaviour enabled/created after the start pass and for direct `go._systemUpdate()` callers.
## Rejected
- Frame-number stamps (`Time.frameCount`) for "next frame": tests that call `_systemUpdate`/`tickUpdate` without `Time._update` would never resume. The callback window needs no clock.
- Start pass in `Application._loop` before the fixed phase (Unity runs Start before the first FixedUpdate): changes first-frame `fixedUpdate` counts (U-1) and would not cover `updateEditMode`. Kept inside `Scene._update`.
- Resetting `_elapsed` on the shared instruction: two coroutines sharing one instance would still interfere.
## Unity reference
Start of every newly enabled script runs before the first Update of that frame; `yield return null` resumes after
the next frame's Update; a `WaitForSeconds` instance can be cached and yielded repeatedly; StopAllCoroutines from
inside a coroutine is safe.
## Risks to unchanged behaviour
- Forward order changes resume order among several coroutines of one behaviour (base: newest first). No existing test pins it (checked `tests/Coroutine*.test.ts`); Unity order is start order.
- U-1: update/fixed counts unchanged; only intra-frame ordering of `start` vs other behaviours' `update` changes.
- Start pass adds one hierarchy walk per frame — no allocation (same `_walk` machinery).
