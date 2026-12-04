# BH1-E1c research: DontDestroyOnLoad(component) and descendant scene

Findings: E1-core-lifecycle-r1-5, r1-6. AC-7, AC-8. Base 7227c05.

## Root causes
- `EngineObject.DontDestroyOnLoad` (src/engine/core/EngineObject.ts:502) already finds the owning GameObject via `_rootCandidate`, but ends with `_persistentObjects.add(obj._instanceID)`. For a component `obj` is the component, so the id stored is the component's. `SceneManager._collectPersistentRoots` (SceneManager.ts:272) tests `go._isPersistent()` on root GameObjects only, so the GameObject is never kept and `loadScene` destroys it.
- `SceneManager.moveGameObjectToScene` (SceneManager.ts:261) re-homes only the root: `_unregisterGameObject`, set `_scene`, `_registerGameObject`. Descendants keep `_scene` = the old scene and stay in its `_registry` (Scene.ts:184, a flat uuid map filled for every GameObject, roots also in `_rootGameObjects`). The old scene is then destroyed, so `child.scene` is a dead scene and `GameObject.Find` on the new scene misses them.

## Fix
1. Persist the owner: `_rootCandidate` returns `{ name, transform, _instanceID }`-shaped owner; after the child-refusal check store `owner ? owner._instanceID : obj._instanceID`. A non-hierarchy object (asset) keeps its own id as today.
2. `moveGameObjectToScene`: after the root, walk `go.transform` children recursively (childCount/getChild); for each descendant GameObject do `old._unregisterGameObject(d)`, set `_scene`, `scene._registerGameObject(d)`. `_registerGameObject` only adds a root to the roots list when `transform.parent === null`, and `_unregisterGameObject` removes the three object from `_contentRoot` harmlessly (not a direct child), so descendants only move registry entries. Do the root first, keep its three parent link.

## Rejected
- Marking every descendant persistent: `_isPersistent` is read only on roots, and Unity marks the root.
- Teaching `Scene.destroy` to skip moved objects: the registry would still be wrong.

## Unity
`DontDestroyOnLoad(component)` keeps the root GameObject; a moved root takes its whole hierarchy to the new scene.

## Risks
- U-1..U-9 untouched. Existing tests: tests/SceneManagement.test.ts and DestroyRobustness.test.ts use DontDestroyOnLoad(go); the child-refusal warning stays (a component on a child GO still warns and stores nothing).
- `Scene.destroy` iterates a copy of roots; descendants moved out of the old registry are no longer destroyed with it, which is the point.
