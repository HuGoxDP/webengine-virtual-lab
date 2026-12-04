# Plan: C4r17a — a page that ran a disk project's code reloads before another project opens (MS-3)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Unsaved script text: `_confirmDiscard` (C4r11 Phase 2 and here) returns true only when neither `_doc.dirty()` nor `_code.dirty()`. Save saves the buffer first (the panel's current text), then the scene if dirty; either false means false. Cancel returns false. DW: only the script dirty → the question appears; Cancel keeps the text and does not reload; Save puts it on disk.
> 2. Old code must not be able to block the reload. After the questions, when `used`: `status.set('closed'); _resetScene(); _code.resetForProject(); _doc.releaseLock(); void _project.close().catch(() => {}); await _realm.restart();`. No await stands between the discard answer and `restart()`. The same in `closeProject` and in `_settle`'s check. Dirty DW: a later-saved module with a never-resolving top-level await; Close still reloads.
> 3. A pending `_settle` captures the session once the lock is held and returns on a mismatch after each await.
> 4. After C4r17c1 lands, `_reloadPass` marks the page on `!own || foreign` (imported projects count as foreign).

**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 1
**Check-ins:** quiet
**Size:** S (≈ 90 non-test lines, 2 phases). **Base:** `ms/2`, WebEngineTSEditor `14e00ec`.
**Predecessors:** C4r11 Phases 1–4, the C4r16 group, C4r17 Phases 1–4 (all with their amendments).
---
## Context
**Problem:** a project's module-level timers, listeners and patched globals keep running after it is closed or replaced, inside the next project's page.
**Success:** a page that evaluated code of a project outside the browser's own store opens no other project: leaving it reloads the page onto the
start screen. Projects inside own storage behave exactly as before. Facts 1–12, decisions D1–D8: `code-foundations/C4r17a/research.md`. **Read it first.**

## Constraints
- **Test guard:** nothing existing under `app/e2e/` is edited. Every existing check passes unchanged (research fact 8). No test bypass in `app/src`.
- C4r11's `resetForProject()` methods and their calls are not removed (research fact 10).
- Nothing is written to `sessionStorage`, `localStorage`, the URL, IndexedDB or `window.name` for the reload (D4).
- The gate type-checks only; checks run in `editor-e2e.lock` against `ng serve`. Keys go into `en.ts` and `uk.ts`. No `package.json`, `tsconfig`
  or engine change.

---
## Implementation Phases

### Phase 1: The mark and the reload
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/script-realm.service.ts, app/src/app/services/script-runtime.service.ts, app/e2e/lib/script-realm-mark.test.mjs
**AC:** MS-3 (to be assigned): the editor knows whether this page has run code of a project from the disk, and which one.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** `ScriptRealmService` holds the mark; `_reloadPass` sets it before it imports anything.

**Scope:**
- IN, new `script-realm.service.ts`, `@Injectable({providedIn: 'root'})`, injects nothing:
  - `private _session: number | null = null`
  - `get used(): boolean` — `_session !== null`
  - `mark(session: number): void` — sets `_session` only when it is null (the first disk project of the page stays recorded)
  - `foreignTo(session: number): boolean` — `_session !== null && _session !== session`
  - `restart(): Promise<never>` — `location.reload(); return new Promise<never>(() => {});`
- IN, `script-runtime.service.ts` `_reloadPass`: inject `ScriptRealmService`. Directly after `admit` returned true and the session check that
  follows it, `const own = await this._project.insideOwnStorage().catch(() => false);` and compare the session once more (a mismatch returns, like
  the other checks). Directly before the import loop: `if (!own && fresh.size > 0) this._realm.mark(session);` (`session` is the one the pass
  captured first).
- OUT: `commands.service.ts`, any dialog, `resetForProject`, the existing session and generation checks.

**Edge cases:** a throw of `insideOwnStorage` counts as "not own"; a pass with nothing fresh marks nothing; a second pass of the same project keeps the mark.

**Produces:** `ScriptRealmService.used / mark(session) / foreignTo(session) / restart()` (Phase 2 calls `used`, `foreignTo`, `restart`).

**Done when** (`script-realm-mark.test.mjs`, `node --test`; source tests with comments stripped):
- [ ] DW-1.1: in `_reloadPass` the positions are: `this._trust.admit(` < `insideOwnStorage()` < `this._realm.mark(` < the only non-literal `import(`.
- [ ] DW-1.2: `.mark(` is called once in `app/src`, under a condition that contains `!own` and `fresh.size`.
- [ ] DW-1.3 (dirty): `insideOwnStorage()` there is followed by `.catch(() => false)`; the test feeds its own matcher a copy with `() => true` and the matcher rejects it.
- [ ] DW-1.4: `script-realm.service.ts` contains `location.reload()` and none of `sessionStorage`, `localStorage`, `indexedDB`, `history.`, `window.name`, `webdriver`.
**Done when (command):** `cd app && node --test e2e/lib/script-realm-mark.test.mjs && npx tsc -p tsconfig.app.json --noEmit`

### Phase 2: Leaving a marked page
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/commands.service.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C4r17a.mjs
**AC:** MS-3 (to be assigned): after a disk project with scripts is closed or left for another one, none of its timers or globals exists any more.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** every way out of a marked page goes through the reload, before a picker, wizard or recent is used.

**Scope:**
- IN, `commands.service.ts`, inject `ScriptRealmService` as `_realm`:
  - `private async _leaveRealm(): Promise<void>`. When `this._project.isOpen()`: first `dialog.confirm({title: t('realm.title'),
    message: t('realm.message', {name}), confirmLabel: t('realm.restart'), cancelLabel: t('dialog.cancel')})`, false → return; then `_confirmDiscard()`,
    false → return. Then, open or not, in this order: `_resetScene()`, the awaited C4r11 pair (`_code.resetForProject()`, `_runtime.resetForProject()`),
    `_doc.releaseLock()`, `await _project.close()`, `await _realm.restart()`.
  - first statement inside `run(async () => {` of `createProject`, `openProject` and `openRecent`: `if (this._realm.used) { await this._leaveRealm(); return; }`
    (`used` is synchronous, so `openRecent` still reaches the permission request with nothing awaited before it).
  - `closeProject`: the last statement inside its `run`, after `await this._project.close()`: `if (this._realm.used) await this._realm.restart();`
  - `_settle`, first statement: `if (this._realm.foreignTo(this._project.session)) { await this._project.close(); await this._realm.restart(); }`
- IN, keys (en / uk): `realm.title` "Reload the editor?" / «Перезавантажити редактор?»; `realm.message` "Scripts of “{name}” ran in this tab. The page reloads
  so that they stop; choose the next project afterwards." / «Скрипти “{name}” виконувалися в цій вкладці. Сторінка перезавантажиться, щоб їх зупинити;
  після цього оберіть наступний проєкт.»; `realm.restart` "Reload" / «Перезавантажити».
- OUT: the start screen, `project.service.ts`, removing any C4r11 call, carrying anything over the reload.

**Edge cases:** Cancel in either dialog leaves project, scene and buffer untouched; the reload refused by a `beforeunload` of the old project → start screen,
every entry tries again; a recent clicked while a marked project settles (`_settle` check); a lock refusal (`close()` already ran, no mark, no reload).

**Done when** (`C4r17a.mjs`; disguise of research fact 9 through `addInitScript`, plus an init script that counts picker calls in `window.__picked` by
wrapping the harness's `showDirectoryPicker`; then a second `goto`; fixture `A`: a scene and `scripts/Tick.ts` with
`const g = globalThis as any; g.__a = 0; setInterval(() => g.__a++, 50); export {};`; the first open answers the C4r17 dialog with *Run scripts*;
every leg sets `window.__same = 1` after the project is open):
- [ ] DW-2.1: *Close Project*: `.start-card` is visible, `__same` and `__a` are undefined, still undefined after 300 ms, `A` is in the recents,
  `page.beforeUnloads` unchanged, `page.nativeDialogs` 0. Clicking the recent opens `A` with no dialog and `__a` counts again.
- [ ] DW-2.2: *Open Project* from the workspace: dialog `Reload the editor?`; Cancel → workspace stays, `__same` 1, `__picked` unchanged. Again, *Reload* →
  start screen, `__a` undefined, no picker call; *Open folder…* then opens `B` (no scripts) and `__a` is still undefined.
- [ ] DW-2.3: the same for *New Project*: *Reload* comes before the wizard (no `New project` dialog in the old page).
- [ ] DW-2.4: unsaved scene and unsaved script buffer, *Open Project* → *Reload* → *Don't save*: the page reloads with `page.beforeUnloads` unchanged.
- [ ] DW-2.5: `A` opened with *Open without scripts*, *Close Project*: `__same` is still 1 (no reload).
- [ ] DW-2.6: no disguise (own storage): *Close Project* and a switch keep `__same` 1.
- [ ] DW-2.7 (dirty): `Tick.ts` also adds a `beforeunload` listener that calls `preventDefault()` and sets `returnValue`; the check replaces the page's
  dialog handler with one that dismisses. After *Close Project* the start screen shows; a click on a recent and on *Open folder…* open nothing
  (`.work` count 0, `__picked` unchanged).
- [ ] DW-2.8: all checks green: `node e2e/run-checks.mjs http://localhost:4200/`; `npm run e2e` against a built editor: the same PASS count as on the base.
**Done when (command):** `cd app && npx tsc -p tsconfig.app.json --noEmit && ONLY=C4r17a node e2e/run-checks.mjs http://localhost:4200/`

---
## Test Coverage
**Level:** every DW item; source guards for Phase 1 (this repo has no unit harness for Angular services).
## Test Plan
- [ ] Source guards DW-1.1–1.4; browser DW-2.1–2.8. Must fail on the base ("fails on base: yes" in the commit body): all of Phase 1; DW-2.1, 2.2, 2.3, 2.7.
- [ ] Manual (owner, once): a real disk folder with a script that ticks in the Console: close it, the ticking stops.

## Notes
- **Serial files:** `script-runtime.service.ts` after C4r17 P3; `commands.service.ts` after C4r17 P4 and before C4r17c Phase 2; `en.ts`/`uk.ts` keep every hunk.
- If `project.session` or `insideOwnStorage` is missing, C4r17 has not landed: stop, do not invent them.
- A later way to open a project (C4r17c's archive import, C5, R4) starts with the same `if (this._realm.used)` line.
- Pre-merge review: no path to `adopt` / `createInBrowser` without the check; nothing carried over the reload; the limit of D8 is in the report.
