# Plan: C5d — Ctrl+P, tinted UI in Play, Clear on Play
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (≈ 110 non-test lines). **Base:** `ms/2` with C4r9a, EdInput and the C4r16 group landed.
---
## Context
**Problem:** Play has no key, the editor looks almost the same while playing, and the Console cannot start empty. **Success:** the three work; nothing else
about Play changes. Facts 1–6, D1–D5: `code-foundations/C5d/research.md`.

## Constraints
- Existing checks unedited and green; the toolbar titles unchanged (fact 4). No new engine call.
- If C4r9a moved or renamed `PlayModeService.play`, `stop` or `toggle`, use its names; if it made them asynchronous, do not await in the key handler (`void`).

---
## Implementation Phases

### Phase 1: The key and the tint
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/shortcuts.service.ts, app/src/app/shell/workspace.component.ts, app/src/app/settings/settings-dialog.component.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/src/styles.css, app/e2e/checks/C5d.mjs
**AC:** MS-3 (to be assigned): Ctrl+P starts and stops Play from anywhere in the workspace, and the panels are tinted while it plays.
**Risk:** normal

**Goal:** D1, D3.

**Scope:**
- IN: first statement of `_onKeyDown`: `if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyP')` → `e.preventDefault()`; return if `e.repeat` or a dialog is open; blur
  `document.activeElement` when it is an `HTMLElement`; `this._play.toggle()` (`_play` is the `PlayModeService` EdInput injected); return.
  `.work` gets `[class.playing]="play.isPlaying()"` with `public readonly play = inject(PlayModeService)` in `WorkspaceComponent`.
  Styles, after the existing `.work .pane` rule: `.work.playing { --bg-1: #232c40; }` and `:root[data-theme="light"] .work.playing { --bg-1: #dfe8fa; }`.
  Preferences → Shortcuts: `{ label: 'sc.play', keys: 'Ctrl+P' }` after the `edit.rename` row; `'sc.play'`: `Play / Stop` and `Запустити / зупинити`.
- OUT: Pause, Step; what is refused during Play (C4r9a); the toolbar.

**Edge cases:** Monaco has the focus; a rename input is open in the Hierarchy; the key held down; a Ukrainian layout.

**Done when:**
- [ ] DW-1.1: `C5d.mjs`: Ctrl+P → Stop is enabled, `.work` has class `playing` and the computed background of `.pane.left` differs from before; Ctrl+P again → both back, the background equal to the first value. **Fails on base.**
- [ ] DW-1.2: with the Code tab focused, Ctrl+P toggles Play and the editor text is unchanged.
- [ ] DW-1.3: type a new X position into the Inspector, press Ctrl+P without leaving the field, Ctrl+P again, save: the file holds the typed value.
- [ ] DW-1.4 (dirty): with Preferences open Ctrl+P does not start Play; Ctrl+Shift+P does not either; a counter in place of `window.print` stays 0; the event is `defaultPrevented` in the dialog case.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; inside the lock `ONLY=C5d npm run e2e:checks`.

### Phase 2: Clear on Play
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/console.service.ts, app/src/app/services/play-mode.service.ts, app/src/app/panels/console/console.component.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C5dclear.mjs
**AC:** MS-3 (to be assigned): with Clear on Play on, the Console shows only what happened since Play.
**Risk:** normal

**Goal:** D4.

**Scope:**
- IN: `ConsoleService.clearOnPlay = signal(false)`, read once from `localStorage['wets:console:v1']` (`{"clearOnPlay":true}`) and written by `setClearOnPlay(on: boolean)`; every storage access in `try/catch`; only the exact boolean `true` counts.
  `PlayModeService.play()`: after the guards at its top and before the snapshot, `if (this._console.clearOnPlay()) this._console.clear();` with `ConsoleService` injected. In the Console toolbar, after Collapse, a `.cons-toggle.clear-on-play` (class `on` when set),
  text `'cons.clearOnPlay'`: `Clear on Play` and `Очищати під час запуску`.
- OUT: Error Pause; clearing on Stop, open or rebuild.

**Edge cases:** storage throws or holds `"yes"`, `[]` or broken JSON; the C4r20 warning row and rows of `awake` come after the clear and stay; a Play that C4r9a refuses must not clear.

**Done when:**
- [ ] DW-2.1: `C5dclear.mjs`: a row logged before Play (`console.warn("before")` in the page), toggle on, Play with a script whose `awake` logs `woke`: no `before` row, one `woke` row. **Fails on base.**
- [ ] DW-2.2: off (default): both rows are there.
- [ ] DW-2.3: after a page reload the toggle is still on.
- [ ] DW-2.4 (dirty): `wets:console:v1` = `{"clearOnPlay":"yes"}` and = `{` → off, no error row, Play works.
**Done when (command):** `npx tsc --noEmit -p tsconfig.app.json`; inside the lock `ONLY=C5d npm run e2e:checks` (both files), `ONLY=C4r9 npm run e2e:checks`, and `npm run e2e` once.

---
## Test Coverage
**Level:** Per-phase.
## Test Plan
- [ ] DW-1.1–1.4, DW-2.1–2.4. Must fail on the base: DW-1.1, DW-2.1. Dirty: DW-1.4, DW-2.4.
---
## Notes
- Serial files: `play-mode.service.ts` C4r9a → EdInput → C4r16 phase 6 → C5d → C5f; `console.service.ts` C4r16 phase 2 → C5d; `shortcuts.service.ts` and `workspace.component.ts` EdInput → C5d; i18n files: keep both sides.
- Branch P keeps all of this: it reads `PlayModeService.isPlaying` and the head of `play()` only.
