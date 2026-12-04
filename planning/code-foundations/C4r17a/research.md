# Research: C4r17a — reload the page when a project is left

**One line:** a page that has run a disk project's code never opens another project; it reloads onto the start screen first.
Projects inside the browser's own store keep C4r11's in-page switch, because existing checks that may not be edited pin it.
**Date:** 2026-11-30. **Status:** confirmed (defensive design, owner's own product; checkpoints delegated).
**Base read:** WebEngineTSEditor `14e00ec` (`ms/2`), plans C4r11 and C4r17 with their amendments. Read only, nothing was run.
Paths without a folder are under `WebEngineTSEditor/app/src/app/services/`.

## Facts
1. Nothing ends a script's timers or globals: no `location.reload` exists in `app/src`; `closeProject` (`commands.service.ts:490-497`)
   and `_enter` (`:505-514`) stay in the page. The row holds.
2. Every project enters through `createProject` (`:390`), `openProject` (`:444`) or `openRecent` (`:478`), and all end in `_settle` (`:527`).
   The project context menu and the File menu call the same commands. `openRecent` is reachable only from the start screen.
3. While `_settle` runs the status is `closed`, so the start screen is on view and its buttons work (`app.component.ts`). A second open can
   start while the first project's modules load. Entry checks alone are not enough; `_settle` needs one too.
4. `openProject` shows the picker **inside the running realm** (`:446`). Code of the old project can replace `window.showDirectoryPicker`
   and receive the next project's handle. Reloading after the pick would be too late.
5. After a reload the browser wants a click before it grants a disk folder again (`project.service.ts:94-96`), and a picker needs a click too.
   A switch cannot continue by itself for a disk project.
6. `beforeunload` asks when the scene or the script buffer is dirty (`document.service.ts:60-64`). `_resetScene` → `noteBlank` cleans the scene;
   C4r11's `code.resetForProject()` cleans the buffer. A project script can also register `beforeunload` and the person can answer "Stay":
   a reload can be refused.
7. `location.reload` is unforgeable: page script cannot replace it on the `location` object.
8. **Existing checks that forbid a reload for projects in OPFS** (the harness's fake picker returns an OPFS handle), all in `app/e2e/run.mjs`:
   - `:1722-1743` ("opening folders"): after *Close Project* it calls `seed`, `pick` and a click with no wait. A reload loses
     `window.__pickFolder` and destroys the execution context.
   - `:2614-2680` ("a project switch settles"): the switch must reach the **held** read (a page patch) and the Console must show exactly
     **two** loads (`reloads === 2`). A reload loses the patch and the first load.
   - `:1682-1684` ("start screen"): recents are read at once after the card appears; after a reload they arrive later from IndexedDB.
   - `:2716` (close, then pick the next project) and `:4383`, `:2049`, `:2072`: same pattern.
9. C4r17 gives `project.insideOwnStorage()`, `project.session` (moved by `_adopt` and, by amendment 1, by `close()`), and the gate in `_reloadPass`.
   A new check disguises an OPFS folder as a disk folder with
   `addInitScript(() => { FileSystemDirectoryHandle.prototype.resolve = async () => null; })`; init scripts survive a reload.

## What changes in C4r11
10. **Nothing in C4r11 becomes unnecessary while fact 8 stands.** Own-storage projects still switch in the page, so all of these stay: the registry
    snapshot and `ScriptRuntimeService.resetForProject()` (D1, D2, Phase 3 and amendment 2), `CodeEditorService.resetForProject()` (D4, Phase 1),
    the wiring (Phase 2). Phase 4 (throwing constructor; amendment 3 uses the same `_clear` + re-register) and Phase 5 are about other things.
11. **What C4r17a overrides:** D1's *rejection* of a page reload, for disk projects only; and D3 ("timers cannot be stopped, documented limit"),
    which now applies only to own-storage projects.
12. **What would become unnecessary later**, if the owner allows `run.mjs` to be edited (C4r17a2 below): in Phase 3 the generation counter
    `_resetGen`, and in Phase 2 the calls of `ScriptRuntimeService.resetForProject()`. The snapshot itself stays
    (Phase 4 uses it) and `CodeEditorService.resetForProject()` stays (it prevents the `beforeunload` question, fact 6).

## Decisions
- **D1** Reload only a page that evaluated code of a project **outside own storage**. Same border as C4r17 D3, so existing checks stay green and no
  test hook enters the product. Rejected: reload for every project (fact 8, blocked: test guard); a debug flag or `navigator.webdriver`.
- **D2** The mark is set before the first `import()` of a pass, when there is something to import. A restricted project (*Open without scripts*)
  marks nothing. Rejected: marking at open (a needless reload after a declined project).
- **D3** Reload **before** the person chooses the next project (fact 4). Rejected: choose, reload, continue (fact 5; the handle passes through old code).
- **D4** Nothing is carried across the reload: no id, no intent, no answer. Any carrier (`sessionStorage`, URL) is writable by the old code.
  The person lands on the start screen. Rejected: reopening the wizard by itself.
- **D5** *Close* reloads without a question. *New* and *Open* from an open workspace ask once first (the editor leaves the project, which the menu
  item does not say). From the start screen nothing is asked.
- **D6** A refused reload (fact 6) fails closed: the project is closed first, the mark stays, so every entry tries the reload again and opens nothing.
- **D7** `_settle` compares sessions as its first statement (fact 3): code of session N ran, session is now M ≠ N → close and reload.
- **D8** The limit, said in the report: agreed code is stopped, not contained. It can leave a window it opened with a click, data in OPFS, or a
  trust record in IndexedDB. A real border is C4r17d (opaque frame). An own-storage project's timers still outlive a switch, also a switch to a
  disk project.

## Still open
- Nothing blocks. Proposed row **C4r17a2** (Ed, S, blocked: test guard, needs an exception like decision #33 for `app/e2e/run.mjs`): the same for
  own-storage projects. Recommended: not now; C4r17d makes it moot.
