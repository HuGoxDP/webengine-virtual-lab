# BH1-Ed2 research: picking, outline, hierarchy, inspector (AC-32)

Base: editor `origin/ms/3`. Findings: BH1 Ed1-r1-3, r1-4, r1-5, r1-6 (the Ed2 row carries these Ed1-named findings).

## Root causes
- r1-3 `viewport.service.ts:752-755` `_pickAt`: `intersectObjects(scene.children, true)`; three raycasts hidden objects, `_firstOwner` takes the nearest hit. The engine marks inactive GameObjects and disabled renderers by `Object3D.visible=false`. The rectangle path (`_rect` use near line 729) has the same gap.
- r1-4 `selection-outline.ts:100-140, 229-231`: `_split` marks a parent with a mesh descendant as meshed, keyed by the parent; `_draw` copies the parent's `matrixWorld` and the first descendant's geometry. Other descendants get nothing; the drawn one has the wrong pose.
- r1-5 `hierarchy.component.ts:188` `openMenuAt`: `if (target) this.selection.select(target)` collapses a multi-selection before Delete/Duplicate read it.
- r1-6 `inspector.component.ts:231-290`: `rot` re-derives Euler from the quaternion (3-decimal rounding, canonical range). `onRot` rebuilds from that readback, so Y=270 reads -90, X=100 rewrites Y and Z, and at X=90 typed Y and Z are lost.

## Chosen fix
- r1-3: helper `_renderable(obj)` walks to the scene root and is false if any `visible === false`. `_firstOwner` skips such hits (the next hit is "what is behind"). The rectangle test skips owners that are not renderable.
- r1-4: `_split` returns each mesh descendant of a mesh-less object as its own source; proxies are keyed by that mesh, so `_draw` copies each mesh's own `matrixWorld` and geometry. Objects with no mesh anywhere keep the box.
- r1-5: select the target only when it is not already in `selection.selectedSet()`; confirm the menu items act on `selection.toArray()`.
- r1-6: the Inspector keeps `typed = {go, e, q}` after an edit. `rot()` returns `typed.e` while `go.transform.localRotation` still equals `typed.q`; otherwise the canonical readback. `onRot` starts from `rot()` (unrounded typed values).

Rejected: normalising the Euler order (typed values still lost); an engine-side Euler hint (engine is out of scope).

## Unity reference
The Inspector shows the Euler last typed; scene-view picking ignores inactive objects; right-click on a selected row keeps the selection; the outline covers every renderer under the selected object.

## Risks (U-n)
U-7: run.mjs picks in plain scenes where visible is true everywhere; no change expected. Hub files: `hierarchy.component.ts` is also touched by BH1-Ed3 (Delete/Duplicate gating) and BH1-Ed4 (duplicate); this row edits only `openMenuAt` (and item targets if needed).
