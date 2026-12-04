# Research: C5 — Stage 13, Play and the Game view (overview; the rows are C5a…C5i)

**One line:** Play should run the engine's own loop and the scenario's entry point in a Game tab of the editor; the spike
C5a decides whether that happens in the editor's page or in the engine's sandboxed player frame.
**Date:** 2026-11-30. **Status:** confirmed (checkpoints delegated). **Base read:** WebEngineTSEditor `14e00ec`,
WebEngineTS `db8aa0f`, virtual-lab `9ded4f5` (all `ms/2`); the editor's committed tarball `0.1.0-local.1794476123298`.
Read only: nothing was run in a browser. Engine paths are under `WebEngineTS/src/engine/core/`, editor paths under
`WebEngineTSEditor/app/src/app/`. The plans C4r9a and EdInput (same day, not built yet) were read.

## Facts: what Play is today
1. Play is a hand-copied loop (`services/play-mode.service.ts:107-136`): `Time`, fixed update + `Physics._step`, `_update`,
   `Animation`, `_lateUpdate`. Against `Application._loop` (`Application.ts:890-1070`) it misses Gamepad, plugins, `Animator`,
   particles, timed destroys, audio, tweens, UI layout, `EventSystem`, `Selectable`, LOD, lines, streaming, render, canvas
   paint, input reset and the Profiler.
2. **The scenario's entry point never runs in Play.** Nothing in `app/src` calls `Scenario` or `loadScenario*` (grep: 0).
   A scenario that builds anything in `Scenario.awake()` shows a different world on the platform.
3. Play/Stop are an in-place switch on the edit world plus a snapshot (C4r9 R-1, R-2).
4. There is no Game view. The Scene view draws `SceneManager.activeScene._internalThreeScene` with its own `WebGLRenderer`
   (`scene-view/scene-view-renderer.ts`).
5. **The editor has no packer and no Build And Run** (grep zip/PlayerHost: 0). B7 is open, behind B2→B3→B4. Docking (C1) is
   open too. So the row's dependency list ("C4") is incomplete, and the card's "Play shows what Build And Run shows" has
   nothing to be compared with. C5 compares with the engine's shipped player instead (C5a Q11).

## Facts: the engine inside a page that is not its own
6. `Application._resize` uses `window.innerWidth/innerHeight` (`Application.ts:1180-1199`), and `WebGLRenderBackend.setSize`
   (`:203`) lets three write the canvas CSS size. In a panel the canvas becomes window-sized. `app.graphics.setSize(w, h)` is
   public and corrects it until the next window resize. UI `Canvas` already follows the host canvas (`ui/Canvas.ts:738-760`).
7. `Input._init` listens for keys on `window` (`Input.ts:232`): typing in the Inspector would drive the game.
8. `stop(); run();` in one task starts **two loops**: the frame scheduled by the old one is never cancelled and sees
   `isPlaying` true again (`Application.ts:505-520, 890-892`). There is no single-frame step.
9. `Application.dispose()` does not reset `PostProcessing` (effects and `enabled` are static; `_reset()` has no caller in
   `src/`). Physics is reset on ms/2 but not in the editor's tarball (built 2026-11-12).
10. `Scenario.run()` destroys every loaded scene (`createScene` → Single load) and refuses edit mode. C2 D6 therefore asks for
    the reload model: serialize, clear, `enterPlayMode`, load; Stop: unload, `enterEditMode`, deserialize.
11. **Class identity.** The loader imports the ZIP's scripts as new modules; their decorators meet the editor's classes in
    `TypeRegistry.register`, which logs an error and **keeps the editor's class**. Then `getComponent(Rotator)` in the entry asks
    for a class no object has. If the ZIP instead holds one-line **proxy modules** that re-export the modules the editor already
    imported, there is one class and no loader change. Module-level variables then survive from edit into Play unless the
    runtime reloads every module first (Unity's domain reload).
12. `TextureRelease` drops CPU pixels once the *engine's* renderer has uploaded them; the Scene view's second renderer may
    upload later and find nothing. Render targets and PMREM results exist in one context only.
13. The tarball ships the sandboxed player (`dist/player/*`, export `./player-host`): opaque origin, its own engine, ZIP blob
    in, pause by `timeScale`, capture, metrics. No message reads or writes the scene, none steps a frame.
14. Trust: every project module is evaluated in the editor's realm on **open**, for edit mode (C4r17 facts 1–3, 7). Isolating
    Play does not remove that; C4r17's gate (in `_reloadPass`) does. C4r17 D10 sets `frame-src 'none'` on `/editor/`; its later
    row C4r17d is "project code in an opaque frame, the edit world gets class metadata only".
15. Existing checks that may not be edited: `.tb-btn[title='Play'|'Stop']` (harness `play`/`stop`); the object stays selected
    after Play and is read through `__wetsProbe.transformOf` (`e2e/run.mjs:814-826`); exactly one wake per instance
    (`checks/C4r9.mjs`). Both seed an entry that loads `scenes/main.scene.json`, so running the entry is compatible if the
    selection is restored.
16. Harness GL is software (swiftshader): absolute frame-time limits are meaningless, ratios and counts are not.

## The realm, compared
| | I: engine `Application` in the editor page | S: same-origin frame, own engine | P: `PlayerHost`, opaque sandbox |
|---|---|---|---|
| Isolation of state | none: statics must be reset on Stop (facts 9, 12) | full | full |
| Isolation of code (C4r17) | none, as edit mode today | none (same origin) | full, for Play only (fact 14) |
| Endless loop in a script | editor hangs | editor hangs (same thread) | measured by C5a Q11 |
| Live Hierarchy / Inspector | free, same classes | `instanceof`, `TypeRegistry` fail across realms | needs a new remote protocol |
| Script reload | existing runtime | second linker | restart only |
| Input | needs focus scoping (fact 7) | native | native |
| Canvas size, UI | needs host sizing (fact 6) | native | native |
| Engine build | the editor's tarball, one copy | second copy (~1.5 MB parse) | the standalone bundle from the tarball |
| Same picture as students | same loop and loader | same | identical |
| GPU/CPU | two renderers, one scene | two contexts, two scenes | two contexts, two scenes |
| Engine work | small: C5b, C5e | none | large: protocol for tree, fields, step |

## Decisions
- **D1** Recommended realm: **I**, subject to C5a. It is the owner's decision 4 (`docs/unity-editor-plan.md:24`, §3.1), the only
  one with a live Inspector at acceptable cost, and it gives project code no reach it does not have in edit mode. **S** is
  rejected outright: it pays for a second realm and gets neither code isolation nor a live Inspector. **P** is the fallback, and
  stays the answer for Build And Run (B7).
- **D2** Trust: Play never evaluates code that C4r17's gate did not pass. C5f lands only after C4r17; a restricted project plays its
  built-ins only, without its entry. Rejected: a second trust question at Play.
- **D3** Play goes through the real loader with an in-memory ZIP (reload model, C2 D6), the open scene's current state replacing its
  file, scripts as proxies (fact 11) after a full module reload. Rejected: raw compiled scripts (fact 11); calling
  `_systemInit` by hand (a second loader).
- **D4** A project without a usable entry plays the open scene directly on the `Application` loop, with one info row.
- **D5** The spike drives everything from Playwright through `globalThis.__wetsEngine`; **no app code changes**.
- **D6** Engine defects that exist either way (facts 8, 9) are fixed now in C5b; host sizing and key focus (facts 6, 7) wait for the
  verdict (C5e), because P needs neither. C5e gets the key switch only if EdInput's filter is not enough after C5a's Q6.
- **D7** `EdInput` is built first, as planned (it repairs Play now). C5f then moves its canvas to the Game view and drops `_init`/`_resetFrame` (the
  `Application` owns them) but keeps `play-input-rules.ts` and the key filter, which already answers fact 7 for text fields and dialogs.
- **D8** Every consumer of C5b/C5e waits for the next engine release and the tarball bump that brings it into the editor.
- **D9** Game is a second tab of the centre pane until C1; with C1 it becomes a dockable tab. Rejected: waiting for C1.

## Still open
- Owner, only in branch P: give up the live Hierarchy/Inspector in Play, or pay for a player protocol (~2 weeks of engine work).
- Branch I needs no owner decision. The order C4r9a → EdInput → C4r17 → C5f is fixed.
