# BH1-E4 research: UI layout, wheel, sibling order, scrollbar, radial fill

Findings: E4-ui-r1-0..5. AC-16, AC-17. Base 7227c05. Files under src/engine/core/ui/.

## Root causes
- Layout pivot, LayoutGroup.ts:320: `innerX = rect.x + padding.left` (and Y). `rect` is the panel's local rect, `x = -pivot.x * w`. `_place` anchors children at (0,0) with pivot (0,0), and `RectTransform._resolve` (RectTransform.ts:663) already adds `pRect.x` (`aLeft = pRect.x + anchorMin.x * pw`). So the pivot offset is counted twice; correct only when pivot is (0,0) (U-4). Fix: `innerX = padding.left; innerY = padding.top`. `_rebuildLinear` is the only reader (`rect.width/height` stay).
- Wheel sign, ScrollRect.ts:294: `_move(0, -amount)`; content runs through [-limit, 0] (Y-down), so wheel up (y > 0) must move content toward 0: `+amount`. The x-sourced fallback (`scroll.x`, DOM right = positive) correctly moves content toward -limit, so only the y source flips: `amount = scroll.y !== 0 ? scroll.y : -scroll.x`, times `scrollSensitivity`; then `_move(0, amount)` / `_move(amount, 0)`. For a horizontal-only view wheel up moves toward the start (Unity).
- Dropdown wheel, Dropdown.ts:29: documented, never implemented, and no `_updateAll` exists (spec "UI frame seams" says tests drive `Dropdown._updateAll`). Add a static `_open: Set<Dropdown>` filled by `open()` and emptied by `close()`/`onDisable`, `static _updateAll()` iterating a snapshot, `_applyWheel()`: when open and `Input.mouseScrollDelta.y !== 0`, `_scroll = clamp(_scroll - sign * max(1, round(|y|)), 0, options - visible)`. `_scroll` is in the dirty hash already (line 247). No pointer test: an open list is modal (the pointer may sit over the field or list; a hidden-test mock supplies only the delta). Call it from Application._loop beside `ScrollRect._updateAll()` (Application.ts:1008). Add `Dropdown._reset()` and call it where ScrollRect's reset is called (Canvas/EventSystem reset path; if none, test setup only).
- Sibling order, Canvas.ts:1142: `_revalidateParents` only compares `g._lastParent`; `setSiblingIndex` changes no parent. `Transform` bumps `_hierarchyEpoch` on every reorder (Transform.ts:532) and exposes `Transform._hierarchyVersion`. Fix: Canvas keeps `_seenHierarchy`; in `_prepare()` before the sort check, if `Transform._hierarchyVersion !== _seenHierarchy` then store it and set `_sortDirty = _dirty = true`. Draw order and hit-test (`EventSystem` reads `canvas._graphicList`, EventSystem.ts:673) share the list, so one fix covers both. `Canvas.ts` imports `Transform` as a type only: change to a value import (check no import cycle; Behaviour already pulls Transform in).
- Scrollbar, Scrollbar.ts:214: `t` is a travel-space fraction (`along / (span - handleSpan)`) but `handleHalf = size * 0.5` is in span units. In travel units the half handle is `size / (2 * (1 - size))` (size < 1 holds whenever travel > 0). Fix that one line.
- Radial90 ccw, UIImage.ts:360: start angle is the cw start edge; for `fillClockwise = false` the wedge sweeps away from the rect. Fix for the quarter method: `start += HALF_TURN * 0.5` (the other bounding edge of the quadrant) when counter-clockwise, then sweep `-sweep*fill` with the existing anticlockwise flag. Checked by hand for all four corners (TopLeft start becomes 90 deg, sweeps back toward +X inside the rect). Radial180/360 ccw already draw a non-empty wedge; unchanged.

## Rejected
- Fixing layout by changing `_place` anchors to the parent's pivot: would touch GridLayoutGroup and every child; the one-line origin fix keeps pivot (0,0) panels byte-identical.
- Hit-testing the pointer for the Dropdown wheel: needs pointer state that tests do not mock.
- Marking sort dirty inside `Transform.setSiblingIndex` for UI only: Transform must not know UI.

## Unity
Wheel up scrolls toward the top; a scrollbar handle press grabs; `SetAsLastSibling` draws on top; layout groups place children inside the panel rect at any pivot; Radial90 counter-clockwise fills from the opposite edge.

## Risks
- U-4: pivot (0,0) panels are unchanged (`rect.x` is 0). Existing `tests/UI.test.ts` ScrollRect "the wheel scrolls when the pointer is over the view" (line ~4617, `expect(crt.anchoredPosition.y).toBeLessThan(0)`) pins the bug: content starts at 0 and wheel up now clamps at 0. The spec's allowed edit: change only that matcher to `toBeGreaterThanOrEqual(0)`; name it in the review note. "the wheel is ignored when the pointer is elsewhere" stays.
- Radial tests (UI.test.ts ~5151): the default fillClockwise is true, so the quarter and 360 tests are unaffected; the `fillClockwise reverses the sweep` test (line ~5250) uses Radial360 or 180: re-run, flip nothing.
- Perf: the version compare is one integer per canvas per frame; a reorder re-sorts once.
