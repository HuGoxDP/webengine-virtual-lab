# BH1-E1c plan: DontDestroyOnLoad keeps the root; moved roots take descendants

**Status:** ready. **Date:** 2026-12-03. **Size:** S. **Risk:** normal. Spec: `.workers/milestones/MS-3/spec.md` AC-7, AC-8. Research: research.md.
Rule: no existing test edited; new test files only.

## Phase 1 - persist the root GameObject
**File scope:** WebEngineTS: src/engine/core/EngineObject.ts, tests/DontDestroyComponent.test.ts (new)
**AC:** AC-7. **Risk:** normal
Steps: widen the return type of `_rootCandidate` to include `_instanceID: number`. In `DontDestroyOnLoad`, after the child warning, `EngineObject._persistentObjects.add(owner ? owner._instanceID : obj._instanceID)`. Keep the warn-and-return for a non-root owner. Update the doc comment of `DontDestroyOnLoad` by one line ("a Component keeps its root GameObject").
New test `tests/DontDestroyComponent.test.ts`, cases: (a) a script component on a root GO, `DontDestroyOnLoad(comp)`, `SceneManager.loadScene("B")`, `go.exists()` true and `go.scene === SceneManager.activeScene`; (b) the GameObject form still works; (c) component on a child GO: one `console.warn`, loadScene destroys it; (d) a component whose root is marked later by `DontDestroyOnLoad(go)` is also kept.
**Done when:** `npx vitest run tests/DontDestroyComponent.test.ts tests/SceneManagement.test.ts tests/DestroyRobustness.test.ts` passes.
- [ ] DW-1.1 the stored id is the owning GameObject's
- [ ] DW-1.2 child owner still warns and stores nothing
- [ ] DW-1.3 existing SceneManagement and DestroyRobustness green, untouched

## Phase 2 - descendants follow a moved root
**File scope:** WebEngineTS: src/engine/core/SceneManager.ts, tests/MoveGameObjectDescendants.test.ts (new)
**AC:** AC-8. **Risk:** normal
Steps: in `moveGameObjectToScene`, after the root is re-registered call a private static `_rehomeDescendants(go, scene)`: iterative stack over `go.transform` children; for each child GameObject `child.scene._unregisterGameObject(child)` (read the old scene before changing), `(child as unknown as { _scene: Scene })._scene = scene` (as the root does), `scene._registerGameObject(child)`. Skip children that are destroyed (`!exists()`).
New test: root with child and grandchild; `moveGameObjectToScene(root, extraScene)`: `child.scene` and `grandchild.scene` equal `extraScene`, `extraScene` finds them (`getRootGameObjects` has only the root; `GameObject.Find` works after it is the active scene), old scene registry no longer holds them. Case 2: DDOL root with child survives `loadScene` and `child.scene === activeScene`, `GameObject.Find("Speaker")` finds it, destroying the old scene leaves the child alive. Case 3: moving to the same scene is a no-op (returns true).
**Done when:** `npx vitest run tests/MoveGameObjectDescendants.test.ts tests/SceneManagement.test.ts` passes; `npx tsc --noEmit -p tsconfig.build.json` clean.
- [ ] DW-2.1 every descendant reports the new scene
- [ ] DW-2.2 the new scene's lookups find them, the old registry does not
- [ ] DW-2.3 same-scene move still returns true without work

## Phase 3 - Integrator
CHANGELOG (engine `CHANGELOG.md`, newest section, *Fixed*): "`DontDestroyOnLoad(component)` keeps the component's root GameObject, and a moved or surviving root takes its descendants into the new scene." Full gate: `npm run typecheck && npx vitest run`.
- [ ] DW-3.1 CHANGELOG entry added
- [ ] DW-3.2 full vitest green

**Parallelism:** phases 1 and 2 are independent (different files); run in parallel. **Hub files:** CHANGELOG.md (every MS-3 engine row); EngineObject.ts (E1a/E1b may touch it, check at merge).
