# Research: C4r17 — a trust gate before a project's scripts run in the editor

**One line:** no project code this browser did not write is evaluated until the author agrees; the agreement is bound to
the content and kept outside the project; what it cannot protect against becomes separate rows.
**Date:** 2026-11-30. **Status:** confirmed (defensive design for the owner's own product; checkpoints delegated).
**Base read:** WebEngineTSEditor `14e00ec`, virtual-lab `9ded4f5`, WebEngineTS `db8aa0f` (all `ms/2`). Read only: the
reach claims below come from the code, none was exercised in a browser.
Paths without a folder are under `WebEngineTSEditor/app/src/app/services/`.

## Threat model
A folder from someone else (mail, shared drive, `git pull`, an unpacked ZIP) is opened with *Open folder…* or from
Recents. Its author controls every byte. The victim is a teacher or a moderator whose browser also uses the catalog.
Out of scope: a hostile extension, a hostile editor build, code the author knowingly agreed to run.

## Facts: where project code starts
1. The row holds. `_settle` (`commands.service.ts:527-544`) awaits `reloadScripts()` (`:539`, the row said `:499`) **before**
   the scene and the workspace appear.
2. One choke point: `script-runtime.service.ts:143` `_reloadPass` reads every file (`:149-157`), compiles (`:170`) and does
   the only project `import()` (`:265`). Callers: open/switch/recent (`commands.service.ts:539`), Library add
   (`commands.service.ts:264`), Code-tab save and focus check (`code-editor.service.ts`, through `_reload`).
3. C4r9 (landed) stops `awake`/`onEnable` in edit mode only. Module top-level code, decorators, static and field
   initializers still run on open. It is not a security boundary.
4. The text compiled is the text read in the pass, so a gate inside the pass has no check-to-use gap.
5. A component whose class is absent becomes `MissingComponent` and is written back unchanged (WebEngineTS
   `SceneSerializer.ts:2783-2793, 1851-1858`): a project opened without its scripts loses no scene data.
6. The editor has **no ZIP open or import** (no such code in `app/src`); the row's ZIP path is a ZIP the user unpacked.
   Foreign code enters as a disk folder, or as files dropped into the Project panel (`project.component.ts:230, 261` →
   `project.service.ts:362` `importFiles`).

## Facts: what that code reaches today
7. **Realm:** the editor's own window (Blob modules, `script-runtime.service.ts:265, 545`): the DOM, the live engine on
   `globalThis.__wetsEngine` (`:93-94`), platform prototypes. It can draw or answer any editor dialog.
8. **OPFS:** every browser project, read/write/delete (`project-store.ts:112-117`).
9. **IndexedDB** `wets-editor`/`recents` (`project.service.ts:78-82, 582-598`): up to 10 directory handles of **other disk
   projects**. A handle with a standing grant is usable at once; the others need a click, which page code can wait for.
10. **Catalog, same origin on purpose** (virtual-lab `nginx/editor.conf:8-9`): `sessionStorage.adminToken`
    (`frontend/src/app/services/admin.service.ts:6-14`) when the same tab signed in; any `/api/` route with that token.
    Same-origin frames and popups are scriptable, so the admin sign-in page could be framed and read
    (`X-Frame-Options SAMEORIGIN`; `frame-src` falls back to `'self'`). virtual-lab `CLAUDE.md` lists it as a residual risk.
11. **LTI:** `lti_session` is `HttpOnly; SameSite=None; Partitioned; Path=/` (`backend/lti/http.js:57-59`): not readable, but
    sent with a same-origin `fetch`, and `sameOriginOnly` (`backend/lti/index.js:194-201`) lets it pass.
12. **Network out:** `connect-src 'self'` stops `fetch`, but `img-src … https:` (`nginx/csp-editor.conf:15`) reaches any host.
    Top-level navigation and WebRTC are not stopped by CSP at all. The standalone editor container sends **no CSP**
    (`WebEngineTSEditor/docker/nginx.conf`).
13. The editor's `index.html` has no import map any more, so the nonce and `sub_filter` in `editor.conf` serve nothing. But
    `e2e/tests/editor-csp.spec.ts:27-45` pins the nonce and `fonts.googleapis.com`: removing them is **blocked: test guard**.
14. The player is already right: an opaque-origin sandboxed frame with its own CSP. The editor is the only page on the
    platform origin that runs project code.
15. `B7` card item 5 keeps the publish key "for the tab, remember on this computer": in this realm every project script
    the author agreed to run could read it.
16. `showDirectoryPicker` and OPFS need a secure context, so whenever a project can be opened `crypto.subtle` exists.
17. **Existing checks** (`e2e/run.mjs:437, 1349`, `e2e/checks/C4r18.mjs`, …) open folders with scripts and expect them to run
    with no dialog, and cannot be edited. Their fake picker returns a handle **inside the origin's own OPFS**
    (`e2e/lib/harness.mjs` `instrument`).
18. `_remember` falls back to the **folder name** as project id when IndexedDB fails (`project.service.ts:500-503`): such an id
    must never carry a stored trust answer.
19. `ask` dialogs: the `primary` button is focused and takes Enter, Esc resolves null, a backdrop click does nothing.
20. Node 24 imports a `.ts` file with erasable syntax from an `.mjs` test (probed), so the decision logic is testable with
    `node --test`.

## Options compared
| Option | Stops | Does not stop | Cost |
|---|---|---|---|
| Trust prompt bound to content | a foreign project running by being opened; a changed file running silently | anything after "Run" | M, now |
| Tighter CSP + COOP on `/editor/` | image exfiltration, framing the admin, scripting a popup of it | navigation/WebRTC out, OPFS, handles, same-tab token | XS, now |
| Separate origin for the editor | token, LTI, catalog windows, future publish key | other projects and handles (they move along) | M, owner (DNS/port, TLS, CORS, data move) |
| Sandboxed frame or worker for scripts | all of the above | — | L: the edit world needs live classes (Inspector, gizmos, serializer); a worker has no scene. Belongs with C5 |

## Decisions
- **D1 Staging.** Now: trust gate + CSP/COOP. Later: the rows below. Rejected: waiting for the sandbox (open hole for months);
  CSP alone (fact 12).
- **D2 Gate position:** inside `_reloadPass`, after the reads, before compile and `import()`. Rejected: in `_settle` (save, focus
  and Library go round it; the text could change between check and use).
- **D3 What needs no question:** a store inside this origin's OPFS: `OpfsStore`, or a directory handle that
  `navigator.storage.getDirectory()` can `resolve()`. Only code of this origin writes there, so "this browser created it" is a
  fact. It also leaves every existing check unchanged (fact 17) with **no test hook in the product**. Rejected: a bypass on
  `navigator.webdriver` or a debug flag; "is in Recents" (opened once = trusted forever).
- **D4 Disk folders:** trust is bound to content, a set of `path#sha256(text)` per script. Text the editor itself wrote in this
  session (wizard template, Code-tab save, Library add, New Script) counts as accepted. VS Code trusts a folder; here the risky
  event is a file changed by someone else, so content is the default, and *Always run from this folder* is an explicit second
  choice (an author with WebStorm/git would be asked at every focus). Rejected: folder only; content only; one hash for the
  whole project (cannot name what changed).
- **D5 Where stored:** IndexedDB database `wets-editor-trust` v1, store `projects`, key = project id, at most 50 records, UUID ids only
  (fact 18). Never in the project folder (the sender controls it). A new database: `wets-editor` keeps version 2, so a second
  tab is not blocked by an upgrade. Rejected: `localStorage` (quota for long hash sets); a field in `recents`.
- **D6 What re-prompts:** a new or changed script outside the accepted set (at open, focus or save); site data cleared; a project
  forgotten or dropped from Recents (new id); another browser. A deleted script does not.
- **D7 Restricted mode** (*Open without scripts*, Esc, or any failure of the gate: **fail closed**). The project opens; scene editing,
  save, Play of built-ins and the Code tab work; no module is compiled or imported; Library add is refused with a message.
  Sticky until the status-bar chip is pressed. While restricted, the editor's own saves do **not** count as accepted, or editing
  a foreign file would launder it. Rejected: read-only project (blocks review and repair).
- **D8 Dialog:** the safe button is primary (Enter and Esc = do not run), *Run scripts* is `danger`; it lists up to eight files.
- **D9** Files imported from the OS into a browser-store project are the one way foreign code enters OPFS: a script going under
  `scripts/` asks first. A future ZIP import must ask the same way. Rejected: hashing browser projects (existing checks seed them).
- **D10 CSP/COOP on `/editor/`:** `img-src 'self' data: blob:`, `frame-src 'none'`, `Cross-Origin-Opener-Policy: same-origin`. Nothing in
  `app/src` uses a frame or an `https:` image; the player has `img-src blob:`, so an external image never worked for students.
  A later need (C5 preview frame) loosens it there with its reason. Nonce and font hosts stay (fact 13).
- **D11 The limit, stated in the dialog:** agreeing gives the scripts the editor's own access in that tab. C4r11 D3 keeps the old
  project's timers alive after a switch, so an agreed project can act while another is open. C4r17a answers that.
- **D12 Order:** after C4r11 phases 1–4 and the C4r16 group (same files). C4r11's `resetForProject()` empties the class lists before a
  blocked pass, so restricted mode needs no cleanup of its own and a restricted project cannot bind to the previous project's
  classes. C4r9a does not block; the chip is disabled in Play so it cannot start a rebuild there.

## Proposed later rows (each needs its own plan)
- **C4r17a** (Ed, S): a page that evaluated project code never opens another project; close/switch reloads the page onto the start
  screen. Contradicts C4r11 D1 ("no reload") → owner.
- **C4r17b** (VL+Ed, S, **blocked: test guard**): self-hosted fonts; remove the dead nonce and `sub_filter` (fact 13).
- **C4r17c** (VL+Ed, M, owner): the editor on its own origin, token-only CORS on the publish API, browser projects carried over.
  **Before B7 Publish.** It also gives the standalone container a CSP.
- **C4r17d** (Ed+engine, L, with C5): project code in an opaque-origin frame; the edit world gets class metadata only.

## Still open (owner; none blocks the plan)
1. B7 item 5 versus fact 15. Recommended: no publish key in the editor before C4r17c.
2. C4r17a versus C4r11 D1. Recommended: do C4r17a. 3. C4r17c: subdomain (recommended) or own port.
