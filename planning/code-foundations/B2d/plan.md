# Plan: B2d — Hierarchy view state: collapsed, hidden, locked; kept through undo, Play, save and reopen

> **Second review (2026-11-30). Binding.**
> 1. `capture` deletes a memory entry only for keys whose node was flagged in the sets earlier (a reused name must not erase a remembered flag). DW for it.
> 2. New `app/e2e/lib/hierarchy-wiring.test.mjs` in Phase 3 scope and command: a source test for DW-3.1 and DW-3.2.
> 3. Known limit: a flag toggled after a failed load is lost.
> 4. Before Phase 3 check that C4r9a landed and blocks Save in Play.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 1
**Check-ins:** quiet
**Size:** M, 4 phases, each under 300 changed lines. **Base:** `origin/ms/2` (`14e00ec`) with C4r9a, C4r11 Phases 2 and 4, and C4r17 Phase 4
landed. Read first: `code-foundations/B2/research.md` facts 8, 13, 14 and D3–D6; constraints in `code-foundations/B2/plan.md`. Where D5
("written only when the user changes the state") or the overview's order differs from this plan, this plan wins.
---
## Context
**Problem:** every undo, Stop and script save replaces all GameObjects, so state held by object or instance id is lost.
**Success:** the three flags follow the objects through every rebuild, rename and move, and live in `.editor/hierarchy.json`. No UI here (B2f, B2i, B2j).
## Constraints
- The scene file, the undo stack and the "unsaved" mark never see the flags. Load, undo, Play and Stop write nothing: only a user change of a flag
  or a scene save may write, and only when the stored entry would change.
- Nothing of the played world reaches the memory or the disk (C4r9a).
- `.editor/autosave.scene.json` is the only other file in that folder and is not touched.
- `view-state.ts` is erasable TypeScript: only `import type`; no enum, decorator, parameter property or value import.
- Test guard: no existing file under `app/e2e/` changes.
## Chosen Approach
**A pure store with ports, a thin Angular service, two `SceneService` hooks** -- every race is tested by node without a UI.
**Fallback:** if node cannot import `.ts`, stop and report; the races cannot be proven in the browser.
## Rejected Approaches
- **An Angular effect on `scene.revision`:** it runs after the old objects are gone, too late to take their keys.
- **A cached parsed file:** it can belong to another project, be empty, or be stale.
- **The logic inside the service:** B2d has no UI, so its setters could not be tested.

---
## Implementation Phases

### Phase 1: keys, memory, file format
**Skills:** code-foundations:cc-defensive-programming, code-foundations:cc-routine-and-class-design
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/hierarchy/view-state.ts, app/e2e/lib/hierarchy-view-state.test.mjs
**AC:** MS-3 (to be assigned): a damaged hierarchy state file reads as empty and a newer one is recognised as foreign
**Risk:** risk

**Goal:** the pure parts.

**Produces:**
```ts
export type ViewFlag = 'collapsed' | 'hidden' | 'locked';
export const VIEW_FLAGS: readonly ViewFlag[];
export type SceneFlags = Record<ViewFlag, string[]>;
export interface HierarchyFile { version: 1; scenes: Record<string, SceneFlags>; }
export type ReadResult = { kind: 'ok'; file: HierarchyFile } | { kind: 'foreign' };   // foreign: another version, never overwrite
export function keysOf<T>(roots: readonly T[], name: (n: T) => string, children: (n: T) => readonly T[]): Map<T, string>;
export function readHierarchyFile(text: string | null): ReadResult;
export function writeHierarchyFile(file: HierarchyFile): string;
export class ViewMemory {
    capture(live: ReadonlyMap<string, ReadonlySet<ViewFlag>>): void;
    flagsOf(key: string): ReadonlySet<ViewFlag>;
    load(flags: SceneFlags): void;
    clear(): void;
}
```

**Scope:**
- IN `keysOf`: key = parent key + `/` + segment (a root: the segment alone). Segment = the name with `%`, `/`, `#` written as `%25`, `%2F`, `%23`, plus
  `#n` for the n-th (n ≥ 1) later sibling of the same name.
- IN `capture`: for **every** live key set its flags, or delete the entry when it has none. Keys not in `live` stay. `load` replaces all entries.
- IN `readHierarchyFile`: null, empty, not JSON, or not a plain object → `ok`, empty. A `version` that is not 1 → `foreign`. Per scene each list
  keeps only strings, de-duplicated, the first 10000; unknown members dropped; `scenes` is built with `Object.create(null)`.
- IN `writeHierarchyFile`: two-space JSON, final newline, scenes and lists sorted, scenes with three empty lists left out.
- OUT: file access, engine, Angular.

**Edge cases:** same names; a name `A/B` beside A > B; `A#1` beside two objects A; empty name; emoji; a lone surrogate; a chain 2000 deep.

**Done when:**
- [ ] DW-1.1: keys are unique in every edge-case tree and equal on a second call; nothing throws.
- [ ] DW-1.2: capture, drop the object, capture → `flagsOf` still answers; an unflagged object under a remembered key, capture → no flags.
- [ ] DW-1.3: write → read is the identity; a second write gives equal bytes.
- [ ] DW-1.4 (dirty): `{`, `[]`, `null`, `{"version":2}`, `{"version":1,"scenes":5}`, lists with numbers, 10001 entries, a scene named `__proto__`:
  as stated above, nothing throws.

**Done when (command):** `cd app && node --test e2e/lib/hierarchy-view-state.test.mjs && npx tsc --noEmit -p tsconfig.app.json`

### Phase 2: the store
**Skills:** code-foundations:aposd-designing-deep-modules, code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTSEditor: app/src/app/hierarchy/view-state.ts, app/e2e/lib/hierarchy-view-store.test.mjs
**AC:** MS-3 (to be assigned): hidden objects stay hidden after undoing a delete, a rename or a move, and nothing toggled in Play is kept
**Risk:** risk

**Goal:** the rules of capture, restore and writing, testable with fake ports.

**Produces** (appended to `view-state.ts`):
```ts
export interface ViewPorts<T> {
    roots(): readonly T[]; name(n: T): string; children(n: T): readonly T[]; parent(n: T): T | null;
    playing(): boolean;
    project(): string | null;          // id of the open project; null: none open, or a switch is running
    read(): Promise<string | null>;    // null: not found; rejects on any other error
    write(text: string): Promise<void>;
    changed(): void; warn(message: string): void;
}
export class ViewStore<T> {
    constructor(ports: ViewPorts<T>);
    has(n: T, flag: ViewFlag): boolean;
    hasInherited(n: T, flag: ViewFlag): boolean;    // n or one of its ancestors
    set(nodes: readonly T[], flag: ViewFlag, on: boolean): void;
    beforeSnapshot(clearing: boolean): void;
    afterLoad(): void;
    flags(): SceneFlags;
    sceneOpened(path: string | null): Promise<void>;
    savedAs(path: string, flags: SceneFlags): Promise<void>;
    flush(): Promise<void>;
}
```

**Scope:**
- IN state: one live `Set<T>` per flag, one `ViewMemory`, `path`, `captureOff`, the open token, the load promise, the write chain.
- IN capture: nothing while `playing()` or `captureOff`, or when all sets and the memory are empty; otherwise `keysOf` the live tree and
  `memory.capture` of every key. `flags()` takes live nodes only, so destroyed ones drop out; lists sorted.
- IN `beforeSnapshot(clearing)`: capture; when `clearing`, then `captureOff = true`. So a second `clear()`, the partial tree left by a load that
  threw, and the played tree at Stop are never captured.
- IN `afterLoad`: refill the three sets from the memory by key, `captureOff = false`, `changed()`.
- IN `set`: change the set; nothing changed → return; `changed()`. While `playing()` or `captureOff`: stop here. Otherwise capture, and with a path
  queue a write of `flags()`.
- IN `sceneOpened(path)`, **synchronously**: sets and memory cleared, `path` set, `captureOff = false`, new token, `changed()`. With a path it then
  reads: an answer with a stale token is dropped; otherwise that scene's flags go into the memory and, unless `playing()`, are **added** to the
  sets by key (a flag set meanwhile stays), then `changed()`. Foreign → empty. A rejected read → `warn`, and no write of this token ever runs.
- IN `savedAs(path, flags)`: sets `path`; queues a write of `flags`; resolves when that write ended.
- IN a write job keeps the project id, path, flags, token and load promise of its creation. Jobs run one after another: await the load promise; when that
  load had not answered at creation, add its flags to the job's; stop if its read was rejected; stop when `project()` is null or another id;
  `read()` (rejected → `warn`, stop; foreign → one `warn` per project id, stop); replace only this path's entry; equal to the stored entry → stop;
  test `project()` again, and `write` with no await between. A failed write → `warn`, flags kept.
- IN `sceneOpened`, `savedAs` and `flush` (awaits the chain) never reject.
- OUT: engine, Angular.

**Edge cases:** an open overtaken by an open; a save before the load answered; a switch between read and write; Stop's `clear()` followed by `loadFromJSON`'s.

**Done when** (fake ports; every load makes new node objects):
- [ ] DW-2.1 undo: hide A, snapshot, delete A, clear, load with A → A hidden. The same for rename A → B and for a move of A under Q.
- [ ] DW-2.2 save: hide A, rename it B, `savedAs(path, flags())`, a new store opens and loads → B hidden; the text has no key `A`.
- [ ] DW-2.3 reused name: hide A, delete it, create another A, save, reopen → the new A is not hidden.
- [ ] DW-2.4 Play: hide A, snapshot, play, rename A, hide C, clear, leave Play, clear, load → A hidden, C not; no read or write in Play.
- [ ] DW-2.5 (dirty) failed load: hide A and B, clear, build only A without `afterLoad`, snapshot, clear, full load → A and B hidden.
- [ ] DW-2.6 (dirty) foreign: text `{"version":2}`; `sceneOpened(null)`, hide, `savedAs` twice → no write, one warn. A rejected read: no write.
- [ ] DW-2.7 other scenes: the file has scene X; `sceneOpened(null)`, hide, `savedAs(Y)` → X unchanged, Y added.
- [ ] DW-2.8 (dirty) project switch: a job of project P1 is held in `read()`; the id becomes P2, in a second run null → `write` not called.
- [ ] DW-2.9 order: two `sceneOpened` answers in the wrong order → the later call wins; a `savedAs` before the load answered keeps the loaded flags.
- [ ] DW-2.10: open and save with no flags and no file, and save with unchanged flags → `write` never called.
- [ ] DW-2.11 (dirty): a rejected `write` → state kept, one warn, the next change writes; no promise rejects.
- [ ] DW-2.12: `sceneOpened(Y)` clears X's flags before its promise settles; a `set` in that moment queues a job for Y, not for X.

**Done when (command):** `cd app && node --test e2e/lib/hierarchy-view-state.test.mjs e2e/lib/hierarchy-view-store.test.mjs && npx tsc --noEmit -p tsconfig.app.json`

### Phase 3: the service, the hooks, the call sites
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 2
**File scope:** WebEngineTSEditor: app/src/app/services/hierarchy-state.service.ts, app/src/app/services/scene.service.ts, app/src/app/services/commands.service.ts
**AC:** MS-3 (to be assigned): opening, saving and undoing with no flags never create `.editor/hierarchy.json`
**Risk:** risk

**Goal:** wire the store.

**Produces:**
```ts
@Injectable({ providedIn: 'root' }) export class HierarchyStateService {   // injects SceneService and ProjectService only
    readonly revision: Signal<number>;
    isCollapsed(go: GameObject): boolean; setCollapsed(go: GameObject, on: boolean, recursive?: boolean): void;
    expandTo(go: GameObject): void;                                         // its ancestors, not itself
    isHidden(go: GameObject): boolean; isHiddenInScene(go: GameObject): boolean; setHidden(go: GameObject, on: boolean): void;
    isLocked(go: GameObject): boolean; isLockedInScene(go: GameObject): boolean; setLocked(go: GameObject, on: boolean): void;
    flags(): SceneFlags; sceneOpened(path: string | null): Promise<void>;
    savedAs(path: string, flags: SceneFlags): Promise<void>; flush(): Promise<void>;
}   // …InScene: the object or one of its ancestors
// SceneService gains: public readonly beforeSnapshot = new Set<(clearing: boolean) => void>(); public readonly afterLoad = new Set<() => void>();
```

**Scope:**
- IN hooks: first in `clear()` every `beforeSnapshot(true)`, first in `serialize()` every `beforeSnapshot(false)`; in `loadFromJSON` every `afterLoad`, after the
  deserialize and before `_refresh()` (a deserialize that throws skips them). Each callback in try/catch with `console.error`. `HistoryService.record`
  and `play()` already call `serialize()` before the change and are not edited.
- IN ports: `playing` = the engine's `Application.isPlaying` (still true during Stop's `clear()`; not `PlayModeService.isPlaying`, which is already false
  there). `project` = `status() === 'open' ? projectId() : null` (the status test is needed: `adopt` swaps the store before it sets the id).
  `read` = `readText('.editor/hierarchy.json')`, `NotFoundError` → null, no status test (a scene opens while the status is `closed`).
  `write` = `project.write('.editor/hierarchy.json', text, false)`. `warn` = `console.warn` with the prefix `[Hierarchy] `.
- IN `setCollapsed(recursive)` and `expandTo` make one `store.set` call each.
- IN call sites in `commands.service.ts`, one or two lines each:
  - `_resetScene`, last statement: `void this._hier.sceneOpened(null);`
  - `_loadDefaultScene` and `openProjectEntry`: directly after `scenePath.set(...)`, with no await between, `const view = this._hier.sceneOpened(<path>);`
    and directly after `noteLoaded`, `await view;`
  - `openSceneFile`: directly after `scenePath.set(null)`, `void this._hier.sceneOpened(null);`
  - `_writeScene`: directly before the serializing line `const view = this._hier.flags();`, and after `noteSaved`, `await this._hier.savedAs(path, view);`
  - `closeProject`: after `_confirmDiscard`, before `_resetScene`, `await this._hier.flush();`
  - `_enter`, and the browser branch of `createProject`: `await this._hier.flush();` directly before `status.set('closed')`.
- OUT: UI; `_checkDisk`, `_offerRecovery`, undo, Play, script reload and C4r11's recovery helper (the hooks carry them).

**Edge cases:** Save chosen in the close dialog (the write ends before `close()`); a script rebuild whose first load throws; a flagged object destroyed.

**Done when:**
- [ ] DW-3.1: every call site and hook above exists; `scene.service.ts` imports neither the store nor the service; the service does not import `PlayModeService`.
- [ ] DW-3.2: no `await` stands between a `scenePath.set` of `_loadDefaultScene`, `openProjectEntry`, `openSceneFile` and its `sceneOpened`.
- [ ] DW-3.3: every check present in `e2e/checks/` stays green.

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json && MSYS_NO_PATHCONV=1 npx ng build --base-href /editor/ && npm run e2e:checks -- http://localhost:4200/`

### Phase 4: check
**Skills:** none -- one browser check file
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 3
**File scope:** WebEngineTSEditor: app/e2e/checks/B2d.mjs
**AC:** MS-3 (to be assigned): a damaged or newer `.editor/hierarchy.json` never blocks opening a project, and a newer one is never overwritten
**Risk:** normal

**Goal:** the real wiring, through seeded files and `readDisk` (there is no UI yet). Each leg seeds its own folder: roots A and B, and, unless it says
otherwise, `hidden: ["A"]` for `assets/scenes/main.scene.json`. `H` below is that list on disk. The check clicks `li.scene-root` before every Alt+Shift+N.

**Done when:**
- [ ] DW-4.1: no file: open, Alt+Shift+N, Ctrl+S, Ctrl+Z, Play, Stop, Ctrl+S, close → the file does not exist.
- [ ] DW-4.2 (dirty): seeded `{`: opens with no page error. Seeded `{"version":2}`: an edit, save and close leave the bytes unchanged; the same in a project
  without `main.scene.json` whose first scene is saved.
- [ ] DW-4.3 (fails on base): with `FileSystemFileHandle.prototype.getFile` wrapped, the open reads `hierarchy.json` exactly once.
- [ ] DW-4.4 (fails on base): rename A to C, Ctrl+S → H is `["C"]`; close, reopen, rename B to B2, Ctrl+S → still `["C"]`.
- [ ] DW-4.5 (fails on base): rename A to C, Ctrl+Z, rename A to D, Ctrl+S → `["D"]`. In a second folder: delete A, Ctrl+Z, rename A to D, Ctrl+S → `["D"]`.
- [ ] DW-4.6 (fails on base): delete A, create a root and rename it A, Ctrl+S → the file has no entry for the scene.
- [ ] DW-4.7 (fails on base): a script that renames A in `awake`: Play, Stop leave the file's bytes unchanged; then rename A to E, Ctrl+S → `["E"]`.
- [ ] DW-4.8 (fails on base): rename A to F, File → Close Project, answer Save → `["F"]`.
- [ ] DW-4.9 (dirty, fails on base): rename A to G, `failNextWrite(page, "hierarchy.json")`, Ctrl+S → no dialog, status "Saved", one `[Hierarchy]` warning.

**Done when (command):** `cd app && ONLY=B2d npm run e2e:checks -- http://localhost:4200/`

---
## Test Coverage
**Level:** 100% of `view-state.ts`; the service through `B2d.mjs` and later B2f, B2i and B2j.
## Test Plan
- [ ] DW-1.x and DW-2.x in node (the module is missing on the base), DW-4.x in the browser inside `editor-e2e.lock`.
- [ ] Dirty: 1.4, 2.5, 2.6, 2.8, 2.11, 4.2, 4.9. Integration: DW-3.3. Manual: none.
## Assumptions
| Assumption | Confidence | Verify Before Phase | Fallback If Wrong |
|---|---|---|---|
| Undo, Stop, script rebuild and reload all pass through `SceneService` | certain (read) | 3 | -- |
| C4r11's recovery loads with `SceneService.loadFromJSON` | high (plan) | 3 | stop and report |
| `Application.isPlaying` is true during Stop's `clear()` with C4r9a | high (plan) | 3 | stop and report |
## Decision Log
| Decision | Alternatives Considered | Rationale | Phase |
|---|---|---|---|
| A foreign version is never written | migrate down | never destroy a newer editor's data | 2 |
| Every write reads the file first | a cached copy | no cross-project, stale or foreign overwrite | 2 |
| A scene save also writes | setters only | a rename, move or delete would leave stale keys | 2 |
| Toggles in Play are dropped at Stop | keep them | keys of the played tree mean nothing in the edit tree | 2 |
---
## Notes
- **Serial files:** `commands.service.ts`: C4r9a → C4r11 Phases 2 and 4 → C4r17 Phase 4 → B2d → B2e. `scene.service.ts`: no other open plan.
- C4r17 asks about a project's scripts: DW-4.7 answers its question by the helper that row's checks use, copied into `B2d.mjs`.
- Known limits: a flag toggled after an unsaved rename that is then discarded is stored under the discarded name; a failed write is retried by the
  next change or save.
- Pre-merge review (risk): the `captureOff` and playing tests; no await between the last `project()` test and `write`.
