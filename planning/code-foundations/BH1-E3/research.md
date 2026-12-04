# BH1-E3 research: gamepad, Input lifecycle, mouse, touch, wheel

Findings: E3-input-r1-0..5, r2-0..2. AC-12..AC-15. Base 7227c05. Files: src/engine/core/Input.ts, src/engine/core/input/Gamepad.ts, src/engine/core/input/Touch.ts.

## Root causes
- NaN stick, Gamepad.ts:246 `_applyDeadzone`: `mag < deadzone` is false for (0,0) with deadzone 0, then `/ mag` = 0/0. Fix: `if (mag === 0 || mag <= deadzone) v.set(0,0)`. This also covers deadzone 1 (division by 1-1).
- Stick Y, Gamepad.ts:108/115: W3C axes[1], axes[3] pass through (up = -1). Unity and `Input.getAxisRaw("Vertical")` use up = +1. Fix: `0 - (axes[1] ?? 0)` and `0 - (axes[3] ?? 0)` (the `0 -` form avoids -0). The `axes` getter stays raw.
- Dispose, Input.ts:251: `_dispose` removes listeners but leaves `_currentKeys`, `_mouseButtons`, downs/ups, deltas and `_cursorLocked`; it also returns early when never initialised. Reset all of it first, unconditionally.
- Double init, Input.ts:152: `_init` overwrites `_handlers`, orphaning the first listener set (each adds to the static deltas). Fix: `_init` begins with `Input._dispose()`.
- mouseup, Input.ts:240: registered on the canvas only, so a release outside never arrives. Fix: register `mouseup` on `window` (a canvas mouseup bubbles to it); remove it in `_dispose`. Guard: ignore when `!_mouseButtons[b]` (r2-2).
- keyup, Input.ts:164: sets `_upKeys` without a held check. Fix: `if (!_currentKeys.delete(code)) return;` then `_upKeys.add`. A key held across `_clearHeldState` (blur) then released raises no Up (matches the documented trade).
- Mouse rect, Input.ts:180: `_canvasRect` cached at init and on `resize`. Fix: call `canvas.getBoundingClientRect()` inside `mousemove`; delete `_canvasRect`, its resize listener field and handler.
- Touch, Touch.ts:127 `updateFromEvent`: a `touchmove` after `touchstart` in one frame overwrites phase Began with Moved and replaces the delta. Fix: for an existing touch, `deltaPosition` accumulates (`+=`), and phase Moved does not replace Began (`if (!(phase === Moved && info.phase === Began)) info.phase = phase`). Ended/Canceled still win. `_postUpdate` already zeroes the delta.
- Wheel, Input.ts:122: `_LINE_PX = 16` gives 3 lines = 0.48. Make line mode `delta / 3` notches (Unity's default 3 lines per notch, equal to a 100 px notch). Page mode unchanged.

## Rejected
- Dispatching a synthetic Up on blur: documented decision in `_clearHeldState`.
- Keeping the rect cache but invalidating on scroll: a per-event `getBoundingClientRect` on mousemove is cheap and always right.
- Listening for mouseup on `document`: a test dispatching on `window` would miss it; `window` gets both.

## Unity
Stick up is +1; a release with no press raises no `GetKeyUp`/`GetMouseButtonUp`; wheel is notch based; touch Began persists through its first frame.

## Risks
- U-3 keyboard axes: untouched (keydown/keyup still maintain `_currentKeys`).
- Existing tests: tests/Gamepad.test.ts "rightStick reads axes 2,3" asserts `s.y` = -0.5 for axes[3] = -0.5: the spec's allowed flip (assertion to +0.5, `toBeCloseTo(0.5)`), name it in the review note. tests/InputScrollScale.test.ts line mode (0.2..2) stays green (becomes 1). tests/InputFocusLoss.test.ts and ApplicationDisposeInput.test.ts drive `_init`/`_dispose`: re-run them.
- Hub: Input.ts is also read by E1a/E1b? No; only this row edits it.
