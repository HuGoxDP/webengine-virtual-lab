# Plan: EdInput — the editor's Play feeds `Input` to scripts

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Notes: 'C4r20 Phase 2' means C4r16 Phase 6.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (≈ 170 non-test lines, 2 phases). **Base:** `origin/ms/2` with **C4r9a landed**. Covers ROADMAP row **EdInput**.
---
## Context
**Problem:** editor Play never wires the engine's `Input`, so key- and mouse-driven scripts do nothing there. Facts 1–15 and decisions D1–D9:
`code-foundations/EdInput/research.md`. **Read it first.**
**Success:** in Play a key press is one `getKeyDown` frame for scripts, a click on the canvas is one `getMouseButtonDown` frame; typing and dialogs do not
reach scripts; single-key editor shortcuts stand down; after Stop nothing of `Input` is left attached or held.

## Constraints
- **Test guard:** no existing file under `app/e2e/` changes; `C4r15.mjs` stays green unmodified (it wires `Input` itself before Play). No `package.json` change.
- Engine consumed as released; only `Input._init/_dispose/_clearHeldState/_resetFrame`, the public `Input.unlockCursor`, and the one cast of D8.
- `PlayModeService` must not inject `ViewportService` (DI cycle).
- Browser checks inside `editor-e2e.lock` against `ng serve`; every wait ≤ 30 s. risk (concurrency of listeners) → a line in `premerge-queue.md`.

## Chosen Approach
**A `PlayInputService` bridge around the engine's own `Input`**, started and released by `PlayModeService`; text-field and dialog rules in a pure
module. **Fallback:** if a `window` listener added after `_init` does not run after `Input`'s own, apply the filter at the top of the next frame and note it.

## Rejected Approaches
- **Driving `Input`'s private sets from the editor:** forks the engine's event rules.
- **Stopping propagation of typed keys:** breaks the editor's own handlers and Monaco.
- **Removing the Scene view's `preventDefault`:** brings back native text selection on Shift+click.

---
## Implementation Phases

### Phase 1: The input bridge
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/play-input.service.ts, app/src/app/services/play-input-rules.ts, app/src/app/services/play-mode.service.ts, app/src/app/shell/workspace.component.ts, app/e2e/checks/EdInput.mjs, app/e2e/checks/EdInput-rules.mjs
**AC:** MS-3 (to be assigned): in editor Play a real key press and a real canvas click reach a script for exactly one frame, and Stop releases them.
**Risk:** risk

**Goal:** scripts in Play read the same `Input` they read on the platform.

**Scope:**
- IN, `play-input-rules.ts` (no import, erasable types only, so plain `node` imports it):
  - `export interface KeyTarget { tagName?: string; isContentEditable?: boolean }`
  - `export function isTextTarget(target: unknown): boolean` — true for `tagName` `INPUT`, `TEXTAREA`, `SELECT` or `isContentEditable === true`; false for null,
    `window`, anything else.
  - `export function keyReachesGame(target: unknown, dialogOpen: boolean): boolean` = `!dialogOpen && !isTextTarget(target)`.
  - `export function isPlaySilencedKey(key: string): boolean` — true for `Delete`, `Backspace`, `F2` and, case-insensitively, `q w e r y f` (used by Phase 2).
- IN, `play-input.service.ts` — `PlayInputService` (root), injects `DialogService` only:
  - `setCanvas(canvas: HTMLCanvasElement | null): void` — null releases first.
  - `start(): void` — D2; no-op when the canvas is null or already started; then the key filter (D4), the pointer forwarding (D6), the `ResizeObserver` (D7).
  - `endFrame(): void` — `Input._resetFrame()` when started.
  - `release(): void` — D8; idempotent; never throws (body in `try/catch` with `console.error`).
- IN, `play-mode.service.ts`: constructor parameter `private readonly _input: PlayInputService`; `this._input.start()` in `play()` right before the `enterPlayMode` try;
  the loop body after the `requestAnimationFrame` line wrapped in `try { … } finally { this._input.endFrame(); }`; `this._input.release()` in `stop()` as the first
  statement of `finally`.
- IN, `workspace.component.ts`: inject `PlayInputService`; `setCanvas(this._canvasRef.nativeElement)` after `viewport.attach`, `setCanvas(null)` before `viewport.detach`.
- OUT: shortcuts (Phase 2); `viewport.service.ts`, `scene-view-controller.ts`; everything in D9.

**Edge cases:**
- a host that called `Input._init` before Play (C4r15): `start()` disposes that one first, no double listeners of ours;
- a key held when Stop is pressed: not held in the next Play; its late `keyup` changes nothing;
- `keydown` with target `window` (synthetic) reaches the game;
- a Ctrl+S in Play opens the C4r9a dialog: the same `keydown` is dropped because the dialog is already open when the filter runs;
- a pointer pressed on the canvas and released outside: pointer capture keeps the target, otherwise `pointercancel`/`blur` clears it;
- an `update` that throws: the pulse is still cleared at the end of that frame and the loop goes on.

**Produces:** `PlayInputService`; `isPlaySilencedKey(key: string): boolean`.

Check fixture: root `Probe` with a script that, per `update`, counts into `globalThis.__edInput` the frames with `getKeyDown("KeyV")`,
`getKeyUp("KeyV")`, `getKey("KeyV")`, `getMouseButtonDown(0)`, `getMouseButtonUp(0)`, and stores `mousePosition`.

**Done when:**
- [ ] DW-1.1 `key:` Play; real `keyboard.down("v")`, wait 500 ms, `up`: down count 1, up count 1, held frames ≥ 2; a second press gives 2 and 2.
- [ ] DW-1.2 `mouse:` `mouse.click` on an empty spot of the canvas: button-down count 1, button-up count 1, `mousePosition` within 2 px of the click.
- [ ] DW-1.3 `resize:` drag the left splitter by 80 px in Play, move over the canvas: `mousePosition` within 2 px again.
- [ ] DW-1.4 (dirty) `typing:` in Play focus `.name-input` and type `v`: no count changes; open Preferences with `Control+,` and press `v`: no change.
- [ ] DW-1.5 (dirty) `stop:` hold `v`, Stop, release, Play: held frames stay 0 until the next press; in edit mode a `keyboard.down("v")` leaves
  `__wetsEngine.Input.getKey("KeyV") === false`; after three Play/Stop rounds one press still gives exactly one down.
- [ ] DW-1.6 (dirty) `throw:` a second script whose `update` throws once on a flag, below `Probe` in the hierarchy, set in the frame of the press: down count 1.
- [ ] DW-1.7 `library:` add Library `ToggleVisibility` to an object with a `MeshRenderer`; a real `v` press in Play disables the renderer, a second enables it.
- [ ] DW-1.8 `EdInput-rules.mjs` (no browser; imports `../../src/app/services/play-input-rules.ts`): every branch of the three functions, including null,
  `{}`, lower-case `tagName`, `isContentEditable: "true"` (false), `"Q"`, `"F2"`, `"f2"` (false), `""`.
- [ ] DW-1.9: `npx tsc -p tsconfig.app.json --noEmit` exits 0 in `app`; every other check on the tip is green, `C4r15` unmodified included.
**Done when (command):** `node e2e/run-checks.mjs http://localhost:4200/`

**Difficulty:** MEDIUM · **Uncertainty:** low (DW-1.2 depends on D6).

### Phase 2: Single-key editor shortcuts stand down in Play
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/shortcuts.service.ts, app/e2e/checks/EdInput-shortcuts.mjs, README.md
**AC:** MS-3 (to be assigned): while playing, Q W E R Y F, Delete, Backspace and F2 go to the scripts only; after Stop they act in the editor again.
**Risk:** normal

**Goal:** a game key never changes the editor.

**Scope:**
- IN: `private readonly _play = inject(PlayModeService)`; right after the `if (mod) { … return; }` block:
  `if (this._play.isPlaying() && isPlaySilencedKey(e.key)) return;`. `README.md` "Edit mode and Play": two sentences (input reaches scripts; which shortcuts stand down).
- OUT: Ctrl/Meta combos and Alt+Shift+N (unchanged, D5); menus and toolbar; the Scene-view fly.

**Edge cases:** Shift+F (upper-case `F`); Delete with nothing selected; keys while a dialog is open (already handled above).

**Done when:**
- [ ] DW-2.1 `tool:` in Play `e` leaves the tool chip `.vp-overlay-tl .chip .v` (first) at `Move`, and a script sees one `KeyE` down; after Stop `e` shows `Rotate`.
- [ ] DW-2.2 (dirty) `delete:` with an object selected in Play, `Delete` and `Backspace` leave it in the hierarchy; after Stop and re-selecting, `Delete` removes it.
- [ ] DW-2.3 `rename:` in Play `F2` opens no inline rename input; after Stop it does.
- [ ] DW-2.4 `combo:` in Play `Control+s` still shows the dialog `The scene is playing` (C4r9a).
- [ ] DW-2.5: `npx tsc -p tsconfig.app.json --noEmit` exits 0; all checks green; `npm run e2e` green against the production build.
**Done when (command):** `node e2e/run-checks.mjs http://localhost:4200/`

**Difficulty:** LOW · **Uncertainty:** low.

---
## Test Coverage
**Level:** 100% of `play-input-rules.ts`; per-phase browser legs for the rest.
## Test Plan
- [ ] Checks `EdInput.mjs`, `EdInput-rules.mjs`, `EdInput-shortcuts.mjs`, importing only `../lib/harness.mjs` (and the rules module). Real Playwright keyboard and
  mouse events, never a direct call of `Input._init` or `_resetFrame`.
- [ ] Must fail on the base (record the FAIL lines in the commit body): DW-1.1, 1.2, 1.7, 1.8 (module missing), 2.1, 2.2.
- [ ] Dirty: DW-1.4, 1.5, 1.6, 2.2. Integration: all checks, `npm run e2e`. Manual: none.
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| C4r9a landed (dialog of DW-2.4, `session`) | high | 1 | do not start |
| `MouseEvent` init carries `movementX/Y` in Chromium | high | 1 | drop the two fields from the forwarded move, note it |
| Node ≥ 22.18 on the gate machine (type stripping; v24 here) | high | 1 | park in ATTENTION; keep the browser legs |
## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| Filter after `Input`'s own listener | capture-phase stop | the editor's handlers must still see the key | 1 |
| Forward suppressed mouse events | `_init` on the canvas only | the left button never arrives otherwise (fact 6) | 1 |
| Ctrl combos are not silenced | silence all editor keys | Save must still answer; the platform page shows them to scripts too | 2 |
---
## Notes
- **Serial files:** `play-mode.service.ts` and `README.md`: C4r9a → EdInput → (C4r20 Phase 2, C5). `shortcuts.service.ts`, `workspace.component.ts`: no other open plan.
  C4r15a is disjoint and its check works before and after this row.
- Register the `Input.getAxis` engine gap (research, "For the lead"); do not call `_updateAxes` here.
- Pre-merge review: listener symmetry between `start` and `release`, the order in `stop()` (restore always runs), no `ViewportService` import in `play-mode.service.ts`.
