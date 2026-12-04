# Plan: C4r17 — a trust gate before a project's scripts run in the editor (MS-3)

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. SECURITY, Phases 2–4: a pass must not outlive its project. `_reloadPass` captures `project.session` as its first statement and calls `admit(sources, session)`. `admit` returns false, without touching `mode`, if `project.session` differs at entry or after any await. `_reloadPass` re-checks after `admit`, before every `_compile` and before every `import()`. `close()` also increments `session`. (Otherwise opening a browser project from the start screen while a foreign disk project settles runs the foreign code unasked: own storage is trusted.) New dirty DW: hold a script read in foreign project B, open a browser recent, release → none of B's code ran.
> 2. SECURITY, the decision order in `admit`: own storage → `trusted`, true. No sources → true with `mode` UNCHANGED (a transient empty listing must not leave restricted mode). Never add to `authored` while `restricted`. New dirty DW: restricted, an empty listing, then the files again → still restricted, nothing ran.
> 3. Phase 2 step 6: a null record is created with mode `files`.
> 4. Phase 4: write the `project.session` comparison into the `project.component.ts` code too.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M (≈ 400 non-test lines, 5 phases; Phases 1 and 5 can start at once). **Base:** `ms/2`, WebEngineTSEditor `14e00ec`, virtual-lab
`9ded4f5`. **Predecessors:** C4r11 plan phases 1–4; C4r16 plan (all phases that touch `script-runtime.service.ts`, `en.ts`, `uk.ts`,
`project.component.ts`). Phases 1 and 5 need neither.
---
## Context
**Problem:** opening a project evaluates every module under `scripts/` at once, in the editor's origin, with no question. Code
from someone else reaches the other browser projects, remembered folders, the catalog session of the tab, and the network.
**Success:** code this browser did not write is not compiled or imported before the author agrees; the agreement is bound to
content; declining opens the project without scripts and loses no data; `/editor/` stops image exfiltration and framing.
Facts 1–20, decisions D1–D12 and the later rows: `code-foundations/C4r17/research.md`. **Read it first.**

## Constraints
- **Test guard:** no existing file under `app/e2e/` (editor) or `e2e/`, `scripts/test/` (virtual-lab) is edited. New files only. Every
  existing editor check must pass with **no** dialog (research D3). No test bypass in `app/src` (no `navigator.webdriver`, no debug key).
- `app/e2e/checks/*.mjs` run inside `editor-e2e.lock` against `ng serve`, through `app/e2e/run-checks.mjs`; the gate only type-checks.
- Every new key goes into both `en.ts` and `uk.ts`. No engine change, no `package.json`, lockfile or `tsconfig` change.
- The gate **fails closed**: an exception or an unreadable answer means "do not run".
- `innerHTML` is never used for paths or names from a project: the dialog renders `{{ }}` text.

## Chosen Approach
**Content-bound trust at the one choke point** (D2, D4): a pure module decides, a service asks and remembers, `_reloadPass` obeys.
**Fallback:** if `resolve()` does not recognise an OPFS folder in some browser, that project asks like a disk folder. Safe side.

## Rejected Approaches
- **Gate in `_settle`:** save, focus check and Library add go round it, and text could change between check and use.
- **Folder-only trust (VS Code):** a file changed by someone else runs silently; kept as the explicit second choice.
- **Sandbox, worker or separate origin now:** C4r17c / C4r17d (research, options table).

---
## Implementation Phases

### Phase 1: The decision module
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-designing-deep-modules
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/services/script-trust.ts, app/e2e/lib/script-trust.test.mjs
**AC:** MS-3 (to be assigned): given the stored answer, the scripts' text and what the editor wrote, the module names exactly the files that need a question.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** a dependency-free module (no Angular, no DOM; erasable TypeScript only: no enum, no parameter property) with the trust rules.

**Scope:**
- IN, exported exactly:
  - `interface ScriptSource { path: string; text: string }`
  - `interface TrustRecord { id: string; mode: 'files' | 'folder'; prints: string[]; at: number }`
  - `isScriptPath(path: string): boolean` — starts with `scripts/`, ends in `.ts` or `.js` (case-sensitive), not `.d.ts`
  - `scriptPrint(path: string, text: string): Promise<string>` — `path + '#' + lower-case hex SHA-256 of the UTF-8 text` via `crypto.subtle`
  - `printsOf(sources: readonly ScriptSource[]): Promise<Map<string, string>>` — path → print
  - `unaccepted(q: { record: TrustRecord | null; prints: ReadonlyMap<string, string>; authored: ReadonlySet<string> }): string[]` — sorted
    paths whose print is neither in `record.prints` nor in `authored`; `[]` when `record.mode === 'folder'`
  - `parseRecord(value: unknown): TrustRecord | null` — null unless every field has exactly the type above
  - `isPersistentId(id: string): boolean` — canonical lower-case UUID, 36 characters
  - `overflow(records: readonly TrustRecord[], keep: number): string[]` — ids beyond the `keep` newest by `at`
- OUT: storage, dialogs, any other file.

**Edge cases:** same text under two paths gives two prints; a deleted file asks nothing; a path with non-ASCII letters; empty text;
`parseRecord` of `null`, an array, `prints` holding a number, an unknown mode; a record with mode `files` and no prints.

**Produces:** the exports above (Phases 2–4 import them from `./script-trust`).

**Done when:**
- [ ] DW-1.1: `scriptPrint('scripts/a.ts', 'abc')` is `scripts/a.ts#ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`.
- [ ] DW-1.2: `unaccepted` — no record: every non-authored file; `files`: only new or changed ones; `folder`: none; authored: none; result sorted.
- [ ] DW-1.3 (dirty): every `parseRecord` edge case gives null; a record whose print is the same hash under another path does not accept.
- [ ] DW-1.4: `isScriptPath` true for `scripts/a.ts`, `scripts/x/b.js`; false for `scripts/a.d.ts`, `assets/a.ts`, `scripts/a.mjs`, `scripts`, `Scripts/a.ts`.
- [ ] DW-1.5: `isPersistentId('DemoScenario')` false, of a `crypto.randomUUID()` true; `overflow` of 52 records with keep 50 returns the two oldest ids.
- [ ] DW-1.6 (source guard): `script-trust.ts` has no `import` statement.
**Done when (command):** `cd app && node --test e2e/lib/script-trust.test.mjs && npx tsc -p tsconfig.app.json --noEmit`

### Phase 2: What the editor wrote, and where a project lives
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/services/project-store.ts, app/src/app/services/project.service.ts, app/src/app/services/script-trust.service.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/lib/script-trust-wiring.test.mjs
**AC:** MS-3 (to be assigned): the trust answer lives in the browser's own database, never in the project folder.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** `ScriptTrustService.admit()` answers "may these texts run", asking when it must. Nothing calls it yet.

**Scope:**
- IN, `project-store.ts`: `ProjectStore.insideOwnStorage(): Promise<boolean>`. `OpfsStore`: `true`. `FileSystemAccessStore`:
  `(await (await navigator.storage.getDirectory()).resolve(this._root)) !== null`, any throw → `false`.
- IN, `project.service.ts`: `session` (a public getter over a number `_adopt` increments), `authored(): ReadonlySet<string>` (emptied in `_adopt`),
  `insideOwnStorage()` (false when no store); in `write()`, **before** the file handle is made, for `typeof data === 'string' && isScriptPath(path)`
  add `await scriptPrint(path, data)` to the set (a throw is ignored: the file then asks). `importFiles` adds nothing.
- IN, new `script-trust.service.ts`, `@Injectable({providedIn: 'root'})`, injects `ProjectService`, `DialogService`, `I18nService` only:
  - `mode = signal<'undecided' | 'trusted' | 'restricted'>('undecided')`
  - `admit(sources: readonly ScriptSource[]): Promise<boolean>`, in this order: (1) a new `project.session` resets mode, cached record and review flag;
    (2) own storage or no sources → `trusted`, true; (3) `restricted` and no review asked → false; (4) record from the cache or the database
    (id not persistent → none); (5) `unaccepted` with `authored` = the project's set, or an **empty set while mode is `restricted`**;
    (6) none → save the current prints when they differ (mode `files` only), `trusted`, true; (7) ask; (8) `project.session` moved while asking →
    false; `run` → save `{mode: 'files', prints: all current}`, `folder` → save `{mode: 'folder', prints: []}`, both `trusted`, true; anything else →
    `restricted`, false. The review flag is cleared in `finally`. Any throw → `console.error('[Trust] …')`, `restricted`, false.
  - `requestReview(): void` sets the review flag only (mode stays `restricted`).
  - Storage: database `wets-editor-trust`, version 1, store `projects`, keyPath `id`; values pass `parseRecord`; after a put, `overflow(all, 50)` is deleted.
    A failed put keeps the answer for this page (`console.info`), never throws.
  - The question: `dialog.ask` with buttons in this order `{id:'no', kind:'primary'}`, `{id:'folder', kind:'normal'}` (left out when the id is not
    persistent), `{id:'run', kind:'danger'}`. Message: text, blank line, up to eight paths one per line, then `trust.more` when more.
- IN, i18n keys (en / uk): `trust.title` "Run this project's scripts?" / «Запустити скрипти цього проєкту?»; `trust.changedTitle` (a record exists)
  "Scripts changed since you allowed them" / «Скрипти змінилися відтоді, як ви їх дозволили»; `trust.message` "“{name}” contains code that this browser did not write. Scripts run with the editor's own access: your other
  projects, remembered folders and the site this editor is served from. Run them only if you trust where they came from." / «“{name}” містить код, написаний не в цьому браузері. Скрипти
  мають той самий доступ, що й редактор: інші ваші проєкти, запам’ятані теки та сайт, з якого відкрито редактор. Запускайте їх, лише якщо довіряєте джерелу.»;
  `trust.more` "… and {n} more" / «… і ще {n}»; `trust.no` "Open without scripts" / «Відкрити без скриптів»; `trust.folder` "Always run from this folder" /
  «Завжди запускати з цієї теки»; `trust.run` "Run scripts" / «Запустити скрипти».
- OUT: `script-runtime.service.ts`, any UI, `_remember`, the `wets-editor` database.

**Edge cases:** the project is closed while the question is open; `indexedDB.open` throws or is blocked (private mode) → no record, ask; a corrupt stored
value → ask; the folder-name id of research fact 18 → no *Always* button and nothing stored; a `FileSystemDirectoryHandle` without `resolve`.

**Produces:** `ScriptTrustService.admit / requestReview / mode`; `ProjectService.session / authored() / insideOwnStorage()`.

**Done when:**
- [ ] DW-2.1: `npx tsc -p tsconfig.app.json --noEmit` is clean (a missing Ukrainian key fails it).
- [ ] DW-2.2 (source test): in `script-trust.service.ts` the string `'wets-editor-trust'` occurs, and none of `localStorage`, `webdriver`,
  `wets:debug`, `innerHTML`, `project.write`, `_project.write` occurs; the button with `id: 'no'` is the only `kind: 'primary'`.
- [ ] DW-2.3 (source test): in `project.service.ts` `write(`, the authored print is added before `.file(path, true)`; `importFiles` does not mention `scriptPrint`.
- [ ] DW-2.4 (dirty, source test): `admit` has a `catch` that returns false and sets `restricted`.
- [ ] DW-2.5: existing checks still pass: `ONLY=C4r18 node e2e/run-checks.mjs http://localhost:4200/` (nothing calls `admit` yet).
**Done when (command):** `cd app && node --test e2e/lib/script-trust-wiring.test.mjs && npx tsc -p tsconfig.app.json --noEmit`

### Phase 3: The gate in the script runtime
**Skills:** code-foundations:cc-defensive-programming, code-foundations:aposd-verifying-correctness
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** WebEngineTSEditor: app/src/app/services/script-runtime.service.ts, app/e2e/checks/C4r17.mjs, app/e2e/lib/script-trust-gate.test.mjs
**AC:** MS-3 (to be assigned): opening a folder from someone else evaluates none of its scripts until the author presses *Run scripts*.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** no text reaches `_compile` or `import()` that `admit` did not accept in the same pass.

**Scope:**
- IN: inject `ScriptTrustService`. Split the read loop of `_reloadPass`: first read every file into `sources: ScriptSource[]` (the read-error rows and the
  NotFound rule unchanged), then `if (!await this._trust.admit(sources)) { … return notes; }`, then build `present` and compile **from `sources`** (no second read).
  The blocked branch pushes the note `scripts are not running (restricted mode)`, sets `notes`, writes
  `console.info('[Script] Scripts are not running in this project (restricted mode).')` and returns before `_loaded`, `_classes`, `TypeRegistry` or the scene
  is touched. C4r11's generation check stays: it is compared after `admit` returns too, and a stale pass stops there.
- OUT: `_link`, `_register`, `_rebuildScene`, the engine shim, the callers.

**Edge cases:** a script unreadable at the time of the question is not in `sources`, so when it becomes readable it asks; a reload asked for while the
question is open coalesces into the trailing pass (existing `_rerun`), which then finds the answer; a project with no scripts asks nothing; declining a
changed file mid-session leaves the classes loaded before in place and loads nothing new.

**Produces:** the gated pass. A C4r20 "New Script", a Library add and a Code-tab save run without a question in a trusted project (their text is authored).

**Done when** (`C4r17.mjs`; its first steps are `newPage(folder, { probe: true })`, then `page.addInitScript(() => { FileSystemDirectoryHandle.prototype.resolve = async () => null; })`
and a second `goto(URL_)`, so the fake picker's folder looks like a disk folder; the hostile fixture is `scripts/Mark.ts` with top-level
`globalThis.__c4r17 = (globalThis.__c4r17 ?? 0) + 1; export {};` and a `@Serializable({typeName: "Foreign"})` class with `hp = 1`; the scene has one
object with component `Foreign`, `hp: 42`):
- [ ] DW-3.1: Open folder: the dialog title is `Run this project's scripts?`, its text contains `scripts/Mark.ts`, and `__c4r17` is undefined **while it is shown**.
- [ ] DW-3.2: *Open without scripts*: the workspace opens, `__c4r17` undefined, `__wetsProbe.scriptClass("Foreign")` null; `save(page)`; the scene on disk still has
  `Foreign` with `hp` 42. Esc gives the same on a second, differently named project, and so does Enter on a third.
- [ ] DW-3.3: *Run scripts*: `__c4r17` is 1 and `Foreign` is registered. After `page.reload()` and a click on the recent: no dialog, `__c4r17` is 1.
- [ ] DW-3.4: in that project, closed, `Mark.ts` is changed on disk; reopening asks with `Scripts changed since you allowed them` and lists only
  `scripts/Mark.ts`; `__c4r17` undefined until answered. Deleting a script while closed asks nothing.
- [ ] DW-3.5: trusted project: a Code-tab save (`editScript`) and a Library add run with no dialog; an outside edit plus `window` focus asks; *Open without scripts*
  there evaluates nothing new.
- [ ] DW-3.6: *Always run from this folder*: a later outside change runs with no dialog, also after a page reload.
- [ ] DW-3.7 (laundering): restricted project, edit `Mark.ts` in the Code tab and save: no dialog, `__c4r17` still undefined; after close and reopen it asks again.
- [ ] DW-3.8: a new project made by the wizard in a disguised folder asks nothing; *Make it a project* on a folder holding `scripts/Mark.ts` asks.
- [ ] DW-3.9: without the disguise (an OPFS folder) no dialog appears. No file of any project folder has `trust` in its path.
- [ ] DW-3.10 (source guard, `script-trust-gate.test.mjs`): comments stripped and `typeof import(` / type-position
  `import('…').X` ignored, the only dynamic `import(` in `app/src/app` whose argument is not a string literal is in `_reloadPass` of `script-runtime.service.ts`; inside
  that method's body it and the `this._compile(` call come after `this._trust.admit(`, and `readText(` occurs once, before it.
- [ ] DW-3.11: `node e2e/run-checks.mjs http://localhost:4200/` — every check green; `npm run e2e` against a built editor: the same PASS count as on the base.
**Done when (command):** `cd app && node --test e2e/lib/script-trust-gate.test.mjs && npx tsc -p tsconfig.app.json --noEmit && ONLY=C4r17 node e2e/run-checks.mjs http://localhost:4200/`

### Phase 4: Restricted mode in the UI
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 3
**File scope:** WebEngineTSEditor: app/src/app/shell/statusbar.component.ts, app/src/app/services/commands.service.ts, app/src/app/panels/project/project.component.ts, app/src/app/services/script-trust.service.ts, app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts, app/e2e/checks/C4r17ui.mjs
**AC:** MS-3 (to be assigned): a project opened without its scripts says so and lets the author run them later; a script dropped into a browser project asks first.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** the author sees the restricted state, can leave it, and cannot bring foreign code into a browser project unasked.

**Scope:**
- IN, `statusbar.component.ts`: while `trust.mode() === 'restricted'`, a `<button class="st trust-chip">` right before `.spacer`, text `trust.chip`, title `trust.chipHint`,
  `[disabled]="play.isPlaying()"`; click: `trust.requestReview(); cmd.run(() => code.reloadScripts())`. No `.accent` class (existing checks read the first `.accent`).
- IN, `commands.service.ts` `addLibrary`: the first statement inside `this.run(async () => {` is `if (this._trust.mode() === 'restricted') { await this.fail(t('trust.libraryBlocked')); return; }`.
- IN, `script-trust.service.ts`: `confirmImport(folder: string, files: readonly {name: string}[]): Promise<boolean>` — true at once unless the project is in own storage and
  at least one file satisfies `isScriptPath(folder + '/' + name)`; else `dialog.confirm` with `trust.importTitle`, `trust.importMessage` (names the files), `trust.run` as the
  confirm label, `danger: true`; a throw → false.
- IN, `project.component.ts`, both call sites: `if (await this._trust.confirmImport(folder, files)) await this.project.importFiles(folder, files)`, inside the existing
  `_cmd.run`, with `folder` read **once** before the question. Declining imports none of the files.
- IN, keys (en / uk): `trust.chip` "Scripts are off" / «Скрипти вимкнено»; `trust.chipHint` "Review and run this project's scripts" / «Переглянути й запустити скрипти проєкту»;
  `trust.libraryBlocked` "Scripts are off in this project. Review them in the status bar first." / «У цьому проєкті скрипти вимкнено. Спершу перегляньте їх у рядку стану.»;
  `trust.importTitle` "Import code?" / «Імпортувати код?»; `trust.importMessage` "{files} will run in the editor with its full access. Import only code you trust." /
  «{files} виконуватиметься в редакторі з його повним доступом. Імпортуйте лише код, якому довіряєте.»
- OUT: Play (built-ins still play), the Code tab, the dialog host, styles beyond one inline `styles` entry in the status bar.

**Edge cases:** the chip pressed twice (the second press coalesces); a review answered *Open without scripts* keeps the chip; a mixed drop of `.png` and `.ts`
declined imports nothing; a drop into `assets/` never asks; project closed while the question is open → `importFiles` is not called (compare `project.session`).

**Done when** (`C4r17ui.mjs`, same disguise and fixture as Phase 3):
- [ ] DW-4.1: restricted project: `.trust-chip` is visible with `Scripts are off`; in Play it is disabled; after Stop enabled.
- [ ] DW-4.2: chip → *Run scripts*: `__c4r17` is 1, `Foreign` in the open scene is the real component with `hp` 42, the chip is gone, no page error.
- [ ] DW-4.3: chip → *Open without scripts*: `__c4r17` undefined, chip stays.
- [ ] DW-4.4: restricted, Library add of Rotator: a dialog with `trust.libraryBlocked`; `scripts/library/Rotator.ts` is not on disk; no component was added.
- [ ] DW-4.5 (dirty): a browser-store project, `setInputFiles` of `Evil.ts` into `scripts/components`: the dialog names it; Cancel → not on disk; confirm → on disk.
  `checker.png` into `assets` → no dialog.
- [ ] DW-4.6: every existing check green, as DW-3.11; the first `.statusbar .accent` still reads `Saved` / `Unsaved`.
**Done when (command):** `cd app && npx tsc -p tsconfig.app.json --noEmit && ONLY=C4r17ui node e2e/run-checks.mjs http://localhost:4200/`

### Phase 5: A tighter policy for `/editor/`
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** virtual-lab: nginx/csp-editor.conf, nginx/editor.conf, scripts/test/editor-headers.test.mjs
**AC:** MS-3 (to be assigned): the editor page can neither load an image from another host nor frame or script a catalog window.
**Risk:** risk
**Security-sensitive:** yes

**Goal:** the cheap exits close; nothing the editor uses changes.

**Scope:**
- IN, `csp-editor.conf`: `img-src 'self' data: blob:` (drops `https:`) and `frame-src 'none'` after it; every other directive byte-identical; header comment: both reasons,
  and "the C5 preview frame loosens `frame-src` here, with its reason".
- IN, `editor.conf`: `add_header Cross-Origin-Opener-Policy "same-origin" always;` beside `X-Frame-Options`, with a comment that an opener from the catalog is cut on purpose.
- OUT: `csp.conf`, `nginx.conf`, the nonce, `sub_filter`, the font hosts (blocked: test guard, C4r17b), `docs/**`, both repos' Docker files.

**Edge cases:** over plain HTTP the browser ignores COOP with a console note (the editor cannot open a project there anyway); `include` order — the header must be inside
`location ^~ /editor/`, since `add_header` does not inherit into it.

**Done when:**
- [ ] DW-5.1: parsed from the file, `img-src` is exactly `'self' data: blob:` and `frame-src` exactly `'none'`; no directive contains `https:` as a bare scheme.
- [ ] DW-5.2 (pins what `editor-csp.spec.ts` needs): `script-src` still has `blob:` and `'nonce-$request_id'`, `style-src` still has `https://fonts.googleapis.com`.
- [ ] DW-5.3: `Cross-Origin-Opener-Policy "same-origin" always;` is inside the `location ^~ /editor/` block and nowhere in `nginx.conf` or `csp.conf`.
- [ ] DW-5.4 (dirty): the test's parser throws on a policy with a duplicated directive (fed a string in the test), so a second `img-src` cannot hide.
- [ ] DW-5.5 (by hand when Docker is on, else recorded as not run): `editor-csp.spec.ts` green on its harness stack.
**Done when (command):** `npm run test:scripts`

---
## Test Coverage
**Level:** 100% of the rules (Phase 1, Phase 5 parser); services and UI by checks and source guards.
## Test Plan
- [ ] Unit: DW-1.1–1.6. Source guards: DW-2.2–2.4, DW-3.10. Headers: DW-5.1–5.4. e2e: DW-3.1–3.9, DW-4.1–4.5.
- [ ] Must fail on the base (record "fails on base: yes" in the commit body): all of Phase 1; DW-2.2–2.4; DW-3.1, 3.2, 3.4, 3.7, 3.10; DW-4.1, 4.4, 4.5; DW-5.1, 5.3.
- [ ] Integration: the whole `run-checks.mjs` run and `npm run e2e` after Phases 3 and 4 (no new dialog anywhere).
- [ ] Manual (owner, once): a real disk folder in Chrome and Edge: first open asks, reopen does not, an edit from another program asks on focus.

## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| `root.resolve(handle)` is null for a disk folder and an array for an OPFS one, in Chromium | high (File System spec) | 3 | DW-3.9 red → stop, report; never add a bypass |
| the `resolve` stub in a check changes nothing else (`app/src` never calls it) | high (grepped) | 3 | stub on one handle |
| C4r11's `resetForProject()` runs before the pass in `_settle` | medium (its plan, Phase 2) | 3 | stop: predecessor not landed |

## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| content prints, folder trust as an explicit second choice | folder only; content only | D4 | 1, 2 |
| OPFS needs no question | debug flag or `webdriver` bypass | D3; a fact, and existing checks stay untouched | 2 |
| gate inside the pass | `_settle` | D2 | 3 |
| restricted is sticky and ignores authored text | ask on every save | D7 (laundering) | 2, 3 |
| COOP and `frame-src 'none'` now, separate origin later | CSP only; origin now | D1, D10 | 5 |

---
## Notes
- **Serial files:** `script-runtime.service.ts`: C4r11 P3 → C4r11 P4 → C4r16 group → C4r17 P3. `commands.service.ts`: C4r11 P2, C4r9a, then P4. `en.ts`/`uk.ts`: C4r11 P1,
  C4r16 P5, then P2/P4 (keep both hunks). `project.component.ts`: C4r16 P5, then P4. `project.service.ts`, `project-store.ts`, `statusbar.component.ts`: no other row
  known; C4r12a touches only `library.service.ts`. Phase 5 is alone in its files.
- **What this does not do**, to be said in the report: *Run scripts* gives full access for that tab; agreed code outlives a switch (C4r17a); navigation and WebRTC exits and the
  same-tab admin token stay (C4r17c); text an author opens, reads and saves in the Code tab of a trusted project counts as theirs.
- **Rule for later rows:** a ZIP or folder import into a browser project calls `confirmImport` or an equal question; C4r17a, if built, reloads **before** the pass and carries only a
  project id across the reload, never an answer; B7 stores no publish key in the editor before C4r17c (owner, research "Still open").
- Pre-merge review per phase: fail-closed paths, the Enter/Esc answer, no path from `importFiles` to `authored`, no second read after `admit`.
- The lead adds rows C4r17a–C4r17d to ROADMAP (text in the research); builders write nothing in `planning`.
