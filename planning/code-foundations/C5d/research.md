# Research: C5d — Play in the shell: Ctrl+P, tinted UI, Clear on Play

**One line:** the parts of stage 13's shell that hang on `isPlaying` only and are the same in every branch of the spike.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTSEditor `14e00ec`, paths under `app/src/app/`.

## Facts
1. `services/shortcuts.service.ts` has no Play key; its handler returns early in a dialog and in text fields, so `Ctrl+P` opens the browser's print
   dialog. `e.key` is layout-bound (`з` on a Ukrainian layout); `e.code === 'KeyP'` is not. The listener is attached only while the workspace exists.
2. The only signs of Play are the red button, the `LIVE` badge (`shell/toolbar.component.ts`) and the status bar.
3. `ConsoleService` has `clear()` and no stored settings, and injects nothing, so `PlayModeService` can inject it. Rows logged by `awake` appear during
   `Application.enterPlayMode()`, so clearing must come before it.
4. Harness selectors `.tb-btn[title='Play']` / `[title='Stop']` are exact: the titles must not gain "(Ctrl+P)".
5. Play by key does not blur the active element; an Inspector field that commits on blur would miss the snapshot.
6. `.work` is the workspace root (`shell/workspace.component.ts`, `src/styles.css:377`). What is refused during Play is C4r9a's; this row adds no guard.
   EdInput (first) injects `PlayModeService` into the shortcuts service and silences single keys in Play; Ctrl combinations stay.

## Decisions
- **D1** `Ctrl+P` / `Cmd+P` (no Shift, no Alt) toggles Play, from a text field too, as in Unity; the active element is blurred first. While a dialog is open, or on
  key repeat, it only prevents printing. Rejected: `e.key`.
- **D2** `Ctrl+Shift+P` and `Ctrl+Alt+P` come with Pause/Step (C5h).
- **D3** Tint: class `playing` on `.work`; it overrides the token `--bg-1` with a fixed colour per theme, which every panel already uses. Rejected: a colour preference (stage 15).
- **D4** Clear on Play is a Console toggle kept in `localStorage` `wets:console:v1`, **off** by default: the C4r20 check and existing scenarios read the Console around
  Play. Unity's default is on; recorded as a deviation.
- **D5** Error Pause waits for Pause (C5h).

## Still open
Nothing.
