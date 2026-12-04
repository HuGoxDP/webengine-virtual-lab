# BH1-Ed4 research: duplicate, preferences, browser projects (AC-34)

## Root causes (base origin/ms/3)
- Ed2-r1-2 `commands.service.ts:331`: `copy.transform.parent = go.transform.parent` is the world-preserving setter, so the root-level deserialized copy (local values read as world) gets its local values rewritten. Fix: `copy.transform.setParent(go.transform.parent, false)`; the serialized local pose equals the original's. Unity: Duplicate puts the copy under the same parent at the same local pose. Confirm `setParent(parent, worldPositionStays)` in the engine d.ts.
- Ed2-r1-3 `settings.service.ts:106 _apply`: sets language..confirmDelete but not `rotateSnap`/`scaleSnap`, though `_load` (:127-128) reads them and `defaults()` has them. Startup and `reset()` skip them. Fix: two `.set` lines.
- Ed2-r1-5 `project.service.ts:253 forgetRecent` and `:521` (`_rememberOpfs` eviction over MAX_RECENTS=10) delete only the IDB row of a `kind:'browser'` recent; the OPFS folder is orphaned. Chosen: eviction by count never drops browser rows (only disk rows); `forgetRecent` of a browser row asks for confirmation and then deletes the OPFS folder (OpfsStore removal API, find with `grep -rn "class OpfsStore" app/src`). Rejected: silently deleting folders on eviction; keeping the row but hiding it.
- Ed2-r1-6 `project.service.ts:419 _scan`: root folder named `store.name` (the OPFS id). Use `this.name()` (display name set in `_adopt`, :408).

## Risks
- U-7: the start-screen "remove" button (`start-screen.component.ts:111`) now confirms for browser rows; check app/e2e for a flow that removes a browser recent without answering a dialog; report, never edit run.mjs.
- Hub: commands.service.ts `duplicate` (Ed3 gates its head).
