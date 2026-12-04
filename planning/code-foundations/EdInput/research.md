# Research: EdInput — the editor's Play feeds the engine's `Input`

**One line:** Play wires `Input` to the Scene canvas, resets it every frame, keeps typing and dialogs out of it, and releases it on Stop.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (checkpoints delegated). **Still open:** nothing that blocks the plan;
one engine gap to register (below).
**Base read:** WebEngineTSEditor `ms/2` `14e00ec`, WebEngineTS `ms/2` `db8aa0f`; the editor's committed tarball has the same `Input`
(`_init`, `_dispose`, `_clearHeldState`, `_resetFrame` are declared in its `.d.ts`).

## Facts
1. The row is right: no `Input.` call exists in `app/src` outside the Library sources; `play-mode.service.ts:106-136` ticks `Time`, fixed
   update, physics, update, animation, late update. `Input.getKeyDown` is always false in editor Play.
2. **Row errors:** `Mover` reads no input (it moves by `speed`·`direction`). The only key-driven Library behaviour is `ToggleVisibility`; three are
   mouse-driven: `Clickable`, `QuizQuestion`, `ShowTextOnClick` (`Input.getMouseButtonDown(0)` + a ray from `Camera.main`).
3. Engine, `Application`: `Input._init(canvas)` in the constructor, before any script runs (`Application.ts:417`); `Input._resetFrame()` in the `finally` of
   the loop (`:1054`); `Input._dispose()` in `dispose()` (`:737`).
4. `Input._init` (`Input.ts:157`): keyboard, blur, resize on `window` (bubble phase); mouse, wheel, contextmenu on the canvas. It does not remove
   earlier handlers and does not clear state. `_dispose` removes the handlers of the **last** `_init` only and leaves held keys, pulses and
   `_cursorLocked` as they were. `_clearHeldState` drops held keys and buttons, `_resetFrame` drops pulses.
5. `mousePosition` uses a rect cached at `_init`, re-read only on window `resize`; a splitter drag moves the canvas without one.
6. **The left button never arrives:** `viewport.service.ts:669` calls `preventDefault()` on every left `pointerdown` (and `scene-view-controller.ts:424`
   on the others), so the browser suppresses the compatibility `mousedown`/`mouseup` and the `mousemove` while pressed. `Input._init(canvas)` alone gives
   hover moves and wheel, no buttons.
7. Keyboard conflicts: `shortcuts.service.ts` (window, attached before Play) acts on Q W E R Y F, Delete, Backspace, F2 and on Ctrl/Meta combos. It stands
   down for text fields and dialogs; `Input` does not, so typing in the inspector, Monaco or a dialog would drive the scripts.
8. A Scene-view fly (right button + WASDQE) stops propagation in the capture phase, so its `keydown`s do not reach `Input`. Good as it is.
9. `keydown` handlers on `window` run in registration order: one added after `Input._init` runs right after `Input`'s own.
10. The Play button keeps focus after its click and becomes disabled; keys must go to `body`.
11. `e2e/checks/C4r15.mjs` (frozen) calls `Input._init(canvas)` itself **before** Play and dispatches key events on `window` (the target is `window`,
    not an element). It must stay green.
12. DI: `ViewportService` → `HistoryService` → (after C4r9a) `PlayModeService`, so `PlayModeService` must not inject `ViewportService`. The canvas comes
    from `workspace.component.ts` (`ngAfterViewInit`).
13. **Engine gap:** `Input._updateAxes` (`Input.ts:324`) has no caller anywhere in `WebEngineTS/src`, so `Input.getAxis` is always 0 on the platform
    too (`getAxisRaw` works). ScenarioCreator content does not use `getAxis`. Not worked around here (ECOSYSTEM rule).
14. `Camera.screenPointToRay` goes through the scenario's own camera, while the editor shows the Scene-view camera: in editor Play a click ray
    does not match the picture until C5's Game view. Out of scope.
15. Node here is v24: it imports a `.ts` file with erasable types, so a pure rules module is testable by plain `node`.

## Decisions
- **D1** New `PlayInputService` owns the bridge (`setCanvas`, `start`, `endFrame`, `release`); `PlayModeService` calls it. Rejected: code inside
  `PlayModeService` (DOM listeners beside the mode switch); `ViewportService` (DI cycle, fact 12).
- **D2** `start()` calls `_dispose`, `_clearHeldState`, `_resetFrame`, then `_init` (facts 4, 11), before `enterPlayMode` (fact 3), and blurs the active element (fact 10).
- **D3** `endFrame()` = `_resetFrame()` in a `finally` around the whole loop body: a throwing callback must not leave a pulse set.
- **D4** Typing and dialogs: a `keydown`/`keyup` listener added after `_init`; when the event's target is a text field, or a dialog is open, it drops what
  `Input` just took (`keydown`: `_clearHeldState` + `_resetFrame`; `keyup`: `_resetFrame`). Rejected: stopping propagation (breaks the editor's own handlers).
- **D5** Ctrl/Meta combos stay the editor's **and** are visible to scripts, as on the platform page. Single-key shortcuts (Q W E R Y F, Delete,
  Backspace, F2) stand down while playing. Rejected: focus-dependent shortcuts (the canvas is not focusable; no Game view before C5).
- **D6** Mouse buttons: window bubble listeners for `pointerdown/move/up/cancel`; when the event's target is the canvas and `pointerdown` was
  `defaultPrevented`, dispatch the suppressed `mousedown`/`mousemove`/`mouseup` on the canvas (`bubbles: false`). Rejected: removing the Scene view's
  `preventDefault` (text-selection bug returns). A second button pressed while one is down is not seen (the DOM sends a move).
- **D7** A `ResizeObserver` on the canvas dispatches window `resize` while playing (fact 5).
- **D8** `release()` (Stop, or the workspace going away): own listeners off, `Input.unlockCursor()`, `_dispose`, `_clearHeldState`, `_resetFrame`, and `_cursorLocked`
  set to false through a cast (fact 4: nothing else can; otherwise the next Play cannot lock).
- **D9** Not here: `Touch`, `Gamepad`, the UI `EventSystem`, `getAxis` smoothing (fact 13), the Game-view camera (C5).

## For the lead (ENGINE-GAPS row text)
`Input.getAxis` always returns 0: `Input._updateAxes` (`WebEngineTS/src/engine/core/Input.ts:324`) has no caller; `Application._loop` should call it
after `Gamepad._update()` with the unscaled frame delta. Found by the EdInput plan against `db8aa0f`.
