# BH1-E3 plan: gamepad, Input lifecycle, mouse, touch, wheel

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. Spec: `.workers/milestones/MS-3/spec.md` AC-12, AC-13, AC-14, AC-15. Research: research.md.
Rule: no existing test is edited, except the spec's "Test edits" entry `tests/Gamepad.test.ts`, test "rightStick reads axes 2,3": its `expect(s.y).toBeCloseTo(-0.5)` becomes `toBeCloseTo(0.5)` (axes[3] = -0.5 is stick up, now +0.5). Name that file and assertion in the review note (merge with `WE_OWNER_OVERRIDE`). Everything else goes in new files.
Fake DOM for new Input tests: copy the per-target listener maps from `E:/Projects/WebstormProjects/WebEngine/planning/code-foundations/BH1/repros/WebEngineTS/E3-input-r1-2.test.ts` (fake `window`, `document`, `canvas` with `getBoundingClientRect`); a mouseup outside the canvas reaches `document` then `window`, never the canvas. Touch tests: `new EventTarget()` canvas as in repro `E3-input-r1-5.test.ts`.

## Phase 1 - Gamepad (independent)
**File scope:** WebEngineTS: src/engine/core/input/Gamepad.ts, tests/GamepadStickBH1.test.ts (new), tests/Gamepad.test.ts (one assertion)
**AC:** AC-12. **Risk:** normal
Steps:
- `leftStick`: `this._leftStick.set(this._axes[0] ?? 0, 0 - (this._axes[1] ?? 0))`; `rightStick`: same with axes[2], axes[3]. Fix the doc comments ("up is +1, as in Unity"); the `axes` getter and its comment stay raw.
- `_applyDeadzone`: `if (mag === 0 || mag <= Gamepad._deadzone) { v.set(0, 0); }` else unchanged.
- Flip the one assertion named in the Rule.
New test cases: stick (0,0), deadzone 0: leftStick and rightStick are `(0, 0)` with `Number.isFinite` and `Object.is(y, 0)`; axes[1] = -1 gives `leftStick.y = +1`, axes[3] = -1 gives `rightStick.y = +1`, deadzone 0; axes[1] = +1 gives -1; `Input.getAxisRaw("Vertical")` for W is +1 (same sign; use the Input fake from the repro, key W held); deadzone 1 with a full stick gives (0,0) not NaN; raw `axes` getter unchanged.
**Done when:** `npx vitest run tests/GamepadStickBH1.test.ts tests/Gamepad.test.ts` passes.
- [ ] DW-1.1 centred stick with deadzone 0 reads (0,0), never NaN or -0
- [ ] DW-1.2 up reads +1 on both sticks
- [ ] DW-1.3 only the named Gamepad.test.ts assertion changed

## Phase 2 - Input lifecycle and mouse
**File scope:** WebEngineTS: src/engine/core/Input.ts, tests/InputLifecycleBH1.test.ts (new)
**AC:** AC-13, AC-14. **Risk:** normal
Steps (all in `Input._init` / `_dispose`):
- `_dispose`: first (before the `!_handlers` early return) call `_clearHeldState()`, `_resetFrame()`, set `_cursorLocked = false`, `_mousePosition.set(0,0)`; then the existing listener removal. Also remove the new window `mouseup` listener.
- `_init`: first line `Input._dispose();` (drops a previous registration, so one listener set remains).
- `keyup` handler: `if (!Input._currentKeys.delete(e.code)) return; Input._upKeys.add(e.code);`.
- `mouseup` handler: `if (e.button < 0 || e.button > 2 || !Input._mouseButtons[e.button]) return;` then clear held and set up. Register it on `window` instead of the canvas (removal likewise).
- `mousemove`: `const rect = canvas.getBoundingClientRect();` at event time. Remove the `_canvasRect` field, the `resize` handler and its listener (keep the `_handlers` type in step).
- Doc: update the `_clearHeldState` remark ("or released outside the canvas") to say the window now sees the release.
New test cases: hold W and left button, `_dispose()`, `_init(canvas)`: `getKey(W)` false, `getMouseButton(0)` false, `cursorLocked` false (set `_cursorLocked` true first via the pointerlockchange handler or the private field). Two `_init` on one canvas without dispose: one wheel event adds its delta once. Button down on canvas, mouseup dispatched on document/window only: `getMouseButton(0)` false and, after the next `_resetFrame` boundary semantics as the existing tests use, `getMouseButtonUp(0)` true in the frame of release. A `keyup` with no keydown: `getKeyUp` false; a `mouseup` with no press: `getMouseButtonUp` false. mousePosition: change what `getBoundingClientRect` returns after init (no resize event), fire mousemove, position uses the new rect.
**Done when:** `npx vitest run tests/InputLifecycleBH1.test.ts tests/InputFocusLoss.test.ts tests/ApplicationDisposeInput.test.ts tests/InputScrollScale.test.ts` passes.
- [ ] DW-2.1 dispose then init: nothing held, cursor unlocked
- [ ] DW-2.2 double init leaves one listener set
- [ ] DW-2.3 a release outside the canvas ends the hold and raises Up once
- [ ] DW-2.4 unmatched keyup/mouseup raise no Up
- [ ] DW-2.5 mouse position uses the rect at event time
- [ ] DW-2.6 U-3: keyboard axes tests unchanged and green

## Phase 3 - Touch and wheel
**File scope:** WebEngineTS: src/engine/core/input/Touch.ts, src/engine/core/Input.ts (the `_notches` helper only: phase 2 edits the same file, so run after phase 2), tests/TouchWheelBH1.test.ts (new)
**AC:** AC-15. **Risk:** normal
Steps:
- `Touch.updateFromEvent`: for an existing touch use `info.deltaPosition.set(info.deltaPosition.x + x - info.position.x, info.deltaPosition.y + y - info.position.y)`; set `info.phase = phase` unless `phase === Moved && info.phase === Began`.
- `Input._notches`: line mode returns `delta / 3` (three lines per notch); delete `_LINE_PX`; the page and pixel modes unchanged.
New test cases: touchstart at x=10, touchmove to 12 then 15 in one frame: phase Began, `deltaPosition.x` 5; after `Touch._postUpdate()` it is Stationary with delta 0; a later touchmove gives Moved; touchend after Began in one frame gives Ended. Wheel: `deltaMode 1, deltaY 3` and `deltaMode 0, deltaY 100` give identical `mouseScrollDelta.y` (-1 sign as the existing mapping); `deltaMode 1, deltaY -3` the opposite sign.
**Done when:** `npx vitest run tests/TouchWheelBH1.test.ts tests/InputScrollScale.test.ts` passes.
- [ ] DW-3.1 Began survives a same-frame move, delta is the sum
- [ ] DW-3.2 3 lines equal 100 px
- [ ] DW-3.3 existing InputScrollScale green and untouched

## Phase 4 - Integrator
CHANGELOG (engine `CHANGELOG.md`, newest section). *Changed*: "Gamepad stick Y is up-positive (`leftStick.y` = -`axes[1]`), matching Unity and `getAxisRaw('Vertical')`; code that negated it must stop. A wheel notch in line mode (Firefox, 3 lines) reads 1, the same as a 100 px notch." *Fixed*: centred stick with deadzone 0 no longer NaN; `Input._dispose` resets held keys, buttons and cursor lock and a second `_init` replaces the first; a release outside the canvas ends a mouse hold; unmatched key/mouse releases raise no Up; the mouse position follows the canvas; a touch keeps Began through a same-frame move. Full gate: `npm run typecheck && npx vitest run`.
- [ ] DW-4.1 CHANGELOG entries
- [ ] DW-4.2 full gate green

**Parallelism:** phase 1 is independent. Phases 2 and 3 both edit Input.ts: run 2 then 3 (or one session). **Hub files:** CHANGELOG.md (every MS-3 engine row); Input.ts is edited by no other MS-3 row in this set, but BH1-E1a/E1b/DE1 touch Application.ts, which calls `Input._init/_dispose/_resetFrame`: those signatures do not change.
