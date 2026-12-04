# Research: B2 — editor stage 7, Hierarchy (with engine part E7)

**One line:** the Hierarchy panel works as Unity's: expand/collapse, drag between rows, full menu, keyboard, `t:` search, grey
inactive rows, eye and pick, and the order survives save and reopen.
**Date:** 2026-11-30 (Claude pass). **Status:** confirmed (card `tasks/B-milestone-1.md` B2; `docs/unity-editor-plan.md` §5 Hierarchy,
§6 stage 7). **Still open:** nothing that blocks; the owner may veto D4, D6, D8.
**Base read:** WebEngineTS `db8aa0f`, WebEngineTSEditor `14e00ec` (both `origin/ms/2`).

## Facts: engine (E7)
1. **E7 is already done.** `Transform.getSiblingIndex/setSiblingIndex/setAsFirstSibling/setAsLastSibling` (`Transform.ts:502-543`; roots
   through `Scene._moveRoot`, `Scene.ts:258`), `GameObject.getAllComponents/getComponentIndex/setComponentIndex`
   (`GameObject.ts:822-857`). Saved and loaded in order: `tests/SiblingOrder.test.ts`. The plan's E7 line ("В `Transform.ts` нет") is out of date.
2. **The editor already carries E7.** The worktree's `app/WebEngineTS-0.1.0.tgz` (package `0.1.0-local.1794476123298`, `BuildInfo` 0.3.0,
   built 2026-11-12) declares all of it in `dist/WebEngineTS.d.ts` and has the code. **No editor row needs an unpublished engine.**
3. Defect (probe on the tarball; same code on ms/2): `setParent` accepts a descendant or the object itself (`Transform.ts:355-396` has no
   check). It detaches first, then throws `Maximum call stack size exceeded`. Afterwards the pair is a cycle and the scene has
   **no roots**: both objects are lost from the save. `isChildOf` exists (`Transform.ts:570`) and counts self.
4. Defect (probe): `setComponentIndex` splices the live `_components` (`GameObject.ts:852-853`) while `_systemUpdate` iterates it. Three
   components, the first moving itself last in `update`: the frame runs `A C A`; B is skipped and A runs twice. `_detachComponent`
   (`GameObject.ts:736-742`) already replaces the array for this very reason.
5. Component order has no Hierarchy UI. Move Up/Down is stage 8 (B3).

## Facts: editor
6. `panels/hierarchy/hierarchy.component.ts` (362 lines): the tree is always expanded and the caret is dead; a drop only makes a child, of
   one object; double-click renames; search by name only; no inactive style; no Paste As Child, Select Children, Create Empty Parent.
7. Icons use `constructor.name`, which does not survive the production build (`viewport.service.ts`, comment of `_placeIcons`, which uses
   `TypeRegistry.getTypeName` instead). The shipped editor's icons are therefore unreliable.
8. Undo is whole-scene snapshots: `HistoryService._applySnapshot` → `SceneService.loadFromJSON` = `clear()` + deserialize. Every undo, redo,
   Stop, script rebuild and outside reload replaces **every** GameObject. `PlayModeService.stop` calls `clear()` first, then
   `loadFromJSON`. Saved objects carry no id of their own (`SerializedGameObject.id` is only for prefab instances).
9. `CommandsService.duplicate` deserializes as a scene root, then `copy.transform.parent = p` (world pose stays): a child at local (1,0,0)
   of a parent at x = 5 is duplicated to world x = **1**, not 6 (probe). `ClipboardService.paste` always lands at the root with the
   child's local pose as its world pose.
10. `duplicate`, `deleteObjects`, `copy` take the raw selection: with parent + child selected the child is duplicated twice, and delete
    destroys a child of an already destroyed parent.
11. `Alt+Shift+N` is `createEmpty()` at the root (`shortcuts.service.ts`), and the shortcut label of Create Empty in `createMenu`.
12. `ScenePicker._objectMap` caches per **scene object**, which never changes, so the map is stale after the first call: new objects are
    unknown to `pick()`, destroyed ones stay reachable. Three's raycaster ignores `visible`, so inactive objects are pickable.
13. `.editor/` is hidden from the Project panel (names with a leading dot are skipped, `project.service.ts` `_scan`);
    `project.write(path, text, false)` writes without a rescan (the autosave does this).
14. `harness.mjs` has `seed`, `readDisk`, `exportFolder`, `failNextWrite`; the probe has `selection`, `transformOf`, `pixelStats`,
    `objectScreenRect`. Node 24 imports erasable-syntax `.ts` directly (probe), so `node --test` can test a pure `.ts` module: only
    `import type`, no enum, no parameter properties, no decorators, no value import of another file.
15. Pinned by the frozen `e2e/run.mjs`: inline `padding-left` 22px + 14px per level on `li`; `li .label` texts; `li.selected`;
    `.scene-root` clears the selection; rows visible right after a create; context **Rename** opens a dialog and is unique in the
    row menu; F2 renames inline; `.ctx-item` "Create Empty" is taken with `.last()` in the `+` menu and in the row menu; `+` always
    makes a root. Repeated `Alt+Shift+N` (lines 1888, 2011, 2468) is asserted by object counts or `roots >= 2`; read, not run.

## Decisions
- **D1** Eleven rows, B2a…B2k; pure logic in `app/src/app/hierarchy/*.ts`, tested with `node --test`. Rejected: one large row.
- **D2** B2a fixes facts 3 and 4 in the engine, independent of the editor; the editor guards cycles itself. Rejected: waiting for a release.
- **D3** View state (collapsed, hidden, locked) is a live `Set<GameObject>` per flag plus a memory by **key** (name path with occurrence
  number), captured before every `clear()` and resolved after every load (`SceneService` hooks). Rejected: instance ids (die on undo),
  ids in the scene file (format change), state inside history entries (Unity does not undo it).
- **D4** Default is **expanded**; only collapsed nodes are stored. Rejected: Unity's collapsed default (breaks fact 15).
- **D5** `.editor/hierarchy.json`: `{ "version": 1, "scenes": { "<scene path>": { "collapsed": [key], "hidden": [key], "locked": [key] } } }`.
  Written only when the user changes the state, never on load. A file of another version is never overwritten. Rejected: localStorage
  (the card says `.editor/`).
- **D6** Eye and pick are inherited by the subtree; a hidden parent's child cannot be shown alone. Rejected: Unity's per-child override.
- **D7** Hiding switches off `visible` of the meshes, lines, points and sprites under the object for the one Scene-view render and restores
  it. Lights keep lighting (Unity). Rejected: hiding the group (three would drop its lights).
- **D8** Duplicate: same local pose, next to the original, the name still ends in " (Clone)". Paste: world pose of the copy, as sibling after
  the active object (root when nothing is selected). Paste As Child: world pose, last child. Rejected: Unity's "(1)" numbering (own row).
- **D9** `t:X` matches a stable component type name that contains X, ignoring case (`t:Light` finds DirectionalLight). Results are flat.
- **D10** New entries whose label contains "Create Empty" stand **before** Create Empty (fact 15), and `+` does not get them.
- **D11** Structure commands record with `coalesce: false`: one drop = one undo step.
