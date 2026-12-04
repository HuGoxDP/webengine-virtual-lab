# Plan: B2b — Hierarchy: the pure tree model, and the strings of stage 7
**Created:** 2026-11-30
**Status:** ready
**Complexity:** simple
**Review cadence:** 3
**Check-ins:** quiet
**Size:** S (≈ 170 lines + tests). **Base:** `origin/ms/2` `14e00ec`. Read first: `code-foundations/B2/research.md` facts 7, 14, 15 and D4, D9;
constraints in `code-foundations/B2/plan.md`.
---
## Context
**Problem:** rows, search, navigation and icons live inside the component and cannot be tested.
**Success:** pure functions with the exact contract below.
## Constraints
- No engine import, no Angular import. Nothing uses the module yet (B2f and B2h do).

---
## Implementation Phases

### Phase 1: `tree-model.ts`
**Skills:** code-foundations:cc-routine-and-class-design, code-foundations:cc-pseudocode-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/hierarchy/tree-model.ts, app/e2e/lib/hierarchy-tree-model.test.mjs
**AC:** MS-3 (to be assigned): a search for `t:Light` yields exactly the objects that carry a light
**Risk:** normal

**Goal:** rows from a tree, a collapse predicate and a query; movement through rows.

**Produces:**
```ts
export interface TreeAdapter<T> { name(n: T): string; children(n: T): readonly T[]; types(n: T): readonly string[]; }
export interface TreeRow<T> { node: T; depth: number; hasChildren: boolean; collapsed: boolean; }
export interface TreeQuery { names: string[]; types: string[]; }
export function parseQuery(text: string): TreeQuery;
export function isEmptyQuery(q: TreeQuery): boolean;
export function flatten<T>(roots: readonly T[], a: TreeAdapter<T>, isCollapsed: (n: T) => boolean, query: TreeQuery): TreeRow<T>[];
export function rangeOf<T>(rows: readonly TreeRow<T>[], anchor: T | null, target: T): T[];
export type NavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';
export type NavResult<T> = { kind: 'select' | 'expand' | 'collapse'; node: T } | { kind: 'none' };
export function navigate<T>(rows: readonly TreeRow<T>[], current: T | null, key: NavKey): NavResult<T>;
export function iconFor(types: readonly string[], hasChildren: boolean): string;
```

**Scope:**
- IN `parseQuery`: split on white space, lower-case; a token starting with `t:` goes to `types` without the prefix (empty ones dropped), others
  to `names`.
- IN `flatten`: empty query → depth-first, children of a collapsed node left out; `collapsed` is true only when the node has children. Other
  query → every node whose name contains **all** names and that has, for each type, a type name containing it; flat, `depth: 0`,
  `hasChildren: false`, `collapsed: false`, collapse ignored.
- IN `rangeOf`: the nodes between anchor and target inclusive, in row order; anchor null or not in the rows → `[target]`.
- IN `navigate`: current null or not in the rows → Down/Home select the first row, Up/End the last, Left/Right none. Up/Down at an end → none.
  Home/End select the first/last. Left: expanded with children → collapse; else select the nearest row above with a smaller depth; else none.
  Right: collapsed → expand; expanded with children → select the next row; else none.
- IN `iconFor`, first match wins, the order of this list decides and not the component order: `Camera` → `camera`; a name ending in `Light` →
  `light`; `AudioSource`, `AudioListener` → `audio-fx`; `Canvas`, `UIImage`, `UIText`, `Button`, `RectTransform` → `rect`; `MeshRenderer`,
  `MeshFilter`, `SkinnedMeshRenderer`, `InstancedMeshRenderer` → `mesh`; else `folder` with children, `gameobject` without.
- OUT: DOM, engine.

**Edge cases:** no roots; a chain 20000 deep (explicit stack, no recursion); upper case and Cyrillic names; `t:` alone; double spaces; no rows.

**Done when:**
- [ ] DW-1.1: `flatten` without a query: depths, a collapsed grandparent hides two levels, a "collapsed" leaf has `collapsed: false`.
- [ ] DW-1.2: `cube t:light` returns only nodes satisfying both; `T:LIGHT` equals `t:light`; a match inside a collapsed parent is returned.
- [ ] DW-1.3: `navigate`: every rule above, including both ends and the empty list.
- [ ] DW-1.4: `rangeOf` forwards, backwards, with a missing anchor; `iconFor` for each line of the list and for mixed components.
- [ ] DW-1.5 (dirty): a chain 20000 deep does not throw; the query `t:` behaves as empty.

**Done when (command):** `cd app && node --test e2e/lib/hierarchy-tree-model.test.mjs && npx tsc --noEmit -p tsconfig.app.json`

### Phase 2: Strings (integrator)
**Skills:** none -- string-table additions
**Model:** haiku
**Gate:** Minimal
**Depends on:** none
**File scope:** WebEngineTSEditor: app/src/app/i18n/en.ts, app/src/app/i18n/uk.ts
**AC:** MS-3 (to be assigned): every stage-7 label exists in both languages
**Risk:** normal

**Goal:** the keys the later rows use.

| Key | en | uk |
|---|---|---|
| `edit.pasteAsChild` | Paste As Child | Вставити як дочірній |
| `edit.selectChildren` | Select Children | Вибрати дочірні |
| `go.createEmptyChild` | Create Empty Child | Створити порожній дочірній |
| `go.createEmptyParent` | Create Empty Parent | Створити порожній батьківський |
| `hier.searchHint` | Name or t:Type | Назва або t:Тип |
| `hier.hide` | Hide in Scene view | Сховати у вікні Scene |
| `hier.show` | Show in Scene view | Показати у вікні Scene |
| `hier.lockPick` | Disable picking | Вимкнути вибір у вікні Scene |
| `hier.unlockPick` | Enable picking | Увімкнути вибір у вікні Scene |
| `sc.hierarchyNavigate` | Move in the Hierarchy | Рух по ієрархії |

**Scope:** IN: the ten keys, each beside its group (`edit.paste`, `go.createEmpty`, `hier.renameLabel`, `sc.preferences`). OUT: existing keys.

**Edge cases:** none.

**Done when:**
- [ ] DW-2.1: the ten keys exist in both files with these values; the type check passes (a missing `uk` key is a compile error).

**Done when (command):** `cd app && npx tsc --noEmit -p tsconfig.app.json`

---
## Test Coverage
**Level:** 100% of `tree-model.ts`
## Test Plan
- [ ] DW-1.1–1.5 in `hierarchy-tree-model.test.mjs` (imports `../../src/app/hierarchy/tree-model.ts`, plain objects as nodes). Fails on base:
  the module is missing.
---
## Notes
- The two phases are independent. i18n files are shared with other rows: on a conflict keep both.
