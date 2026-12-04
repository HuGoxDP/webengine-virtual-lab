# BH1-E4 plan: UI layout pivot, wheel direction, Dropdown wheel, sibling order, Scrollbar grab, Radial90 ccw

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. Spec: `.workers/milestones/MS-3/spec.md` AC-16, AC-17. Research: research.md.
Rule: no existing test is edited, except the spec's "Test edits" entry `tests/UI.test.ts`, ScrollRect test "the wheel scrolls when the pointer is over the view" (line ~4617): only its final matcher `expect(crt.anchoredPosition.y).toBeLessThan(0)` becomes `toBeGreaterThanOrEqual(0)` (wheel up now moves toward 0 and the content starts at 0). Name that file and assertion in the review note (merge with `WE_OWNER_OVERRIDE`). New tests go in new files; copy the helpers (`child`, canvas width/height spies, `Canvas._reset`, `EventSystem._reset`, `ScrollRect._reset`, mocked `Input.mouseScrollDelta`, `Time.deltaTime`) from `tests/UI.test.ts` and the repros in `E:/Projects/WebstormProjects/WebEngine/planning/code-foundations/BH1/repros/WebEngineTS/E4-ui-r1-*.test.ts`.

## Phase 1 - layout groups at any pivot
**File scope:** WebEngineTS: src/engine/core/ui/LayoutGroup.ts, tests/LayoutPivotBH1.test.ts (new)
**AC:** AC-16. **Risk:** normal
Steps: in `_rebuildLinear` replace `const innerX = rect.x + this.padding.left; const innerY = rect.y + this.padding.top;` with `padding.left` / `padding.top`. Keep `rect` for width/height. Fix the comment in `_place` ("measured from the parent's rect edge, which anchors (0,0) already resolve to").
New test cases: panel pivot (0.5,0.5), 400x300 at (300,200), Vertical and Horizontal groups, 3 children 100x40 (`LayoutElement` preferred sizes), padding 10: every child's `getScreenRect` lies inside the panel's, first child at panel top-left + padding; same for pivot (1,1) and (0,0); pivot (0,0) child positions equal the base values (hard-code: x = padding.left, y = padding.top + i*(40+spacing)).
**Done when:** `npx vitest run tests/LayoutPivotBH1.test.ts` and the UI layout tests in `tests/UI.test.ts` (`npx vitest run tests/UI.test.ts -t "Layout"`) pass.
- [ ] DW-1.1 children inside the panel at pivot (0.5,0.5) and (1,1)
- [ ] DW-1.2 pivot (0,0) positions identical to base (U-4)

## Phase 2 - ScrollRect wheel direction (and edit the one test)
**File scope:** WebEngineTS: src/engine/core/ui/ScrollRect.ts, tests/UI.test.ts (one matcher), tests/ScrollWheelBH1.test.ts (new)
**AC:** AC-16. **Risk:** normal
Steps: in `_applyWheel`: `const amount = (scroll.y !== 0 ? scroll.y : -scroll.x) * this.scrollSensitivity; if (this.vertical) this._move(0, amount); else if (this.horizontal) this._move(amount, 0);`. Update the one-line comment ("wheel up moves content toward 0, the top"). Flip the matcher named in the Rule.
New test cases (`makeScroll`-style, Clamped): content at y=-100, wheel y=+1 over the view: y > -100; wheel y=-1: y < -100; content at 0, wheel up stays 0; pointer outside: unchanged; horizontal-only view, wheel y=+1 from x=-100 moves x toward 0; an x-only delta (scroll.x=+1) on a vertical view still moves content toward -limit.
**Done when:** `npx vitest run tests/ScrollWheelBH1.test.ts tests/UI.test.ts -t "ScrollRect|wheel"` passes.
- [ ] DW-2.1 wheel up grows `anchoredPosition.y` toward 0
- [ ] DW-2.2 only the named UI.test.ts matcher changed

## Phase 3 - Dropdown wheel
**File scope:** WebEngineTS: src/engine/core/ui/Dropdown.ts, src/engine/core/Application.ts (one call), tests/DropdownWheelBH1.test.ts (new)
**AC:** AC-16. **Risk:** normal
Steps: `private static _openSet = new Set<Dropdown>()`; `open()` adds, `close()` and `onDisable` delete; `public static _updateAll(): void` snapshot-iterates (use `snapshotInto` from UIUtils like ScrollRect) and calls `d._applyWheel()`; `public static _reset(): void { Dropdown._openSet.clear(); }`. `_applyWheel`: `const y = Input.mouseScrollDelta.y; if (y === 0 || !this._open) return; const max = Math.max(0, this._options.length - this._visibleCount()); this._scroll = Mathf.clamp(this._scroll - Math.sign(y) * Math.max(1, Math.round(Math.abs(y))), 0, max);` (wheel up shows earlier options). Import `Input`. In `Application._loop` add `Dropdown._updateAll();` right after `ScrollRect._updateAll()` (Application.ts:1008, plus its import line 31 neighbour). Application.dispose already resets UI statics? add `Dropdown._reset()` next to any `ScrollRect._reset()` call; if none exists, only the test calls it.
New test cases: 10 options, maxVisibleItems 4, value -1, open; mocked wheel y=-1 repeated 6 times via `Dropdown._updateAll()`: `_scroll` 6 (max), and a click on the last visible row picks option 9; wheel up scrolls back to 0; closed dropdown ignores the wheel; options <= maxVisible never scroll; closing removes it from the open set (no stale updates).
**Done when:** `npx vitest run tests/DropdownWheelBH1.test.ts` passes; `npx tsc --noEmit -p tsconfig.build.json` clean.
- [ ] DW-3.1 `Dropdown._updateAll` exists and scrolls an open long list
- [ ] DW-3.2 the last option can be clicked after scrolling
- [ ] DW-3.3 Application loop calls it once per frame

## Phase 4 - draw and hit order after a sibling move
**File scope:** WebEngineTS: src/engine/core/ui/Canvas.ts, tests/CanvasSiblingOrderBH1.test.ts (new)
**AC:** AC-17. **Risk:** normal
Steps: change `import type { Transform }` to a value import; field `private _seenHierarchy: number = -1;`. In `_prepare()` right after `_revalidateParents()`: `if (Transform._hierarchyVersion !== this._seenHierarchy) { this._seenHierarchy = Transform._hierarchyVersion; this._sortDirty = true; this._dirty = true; }`. If the value import creates a cycle error in vitest, import it from the same module path Behaviour/Component use.
New test cases: three sibling UIImages A,B,C under a canvas: `_prepare()`; `A.transform.setAsLastSibling()`; `_prepare()`: `canvas._graphicList` order is B, C, A; `setSiblingIndex(0)` on C: C first; hit test at an overlapping point (`EventSystem` pointer helpers as in UI.test.ts) picks A after `setAsLastSibling`; OnDemand repaint mode redraws (a paint counter or `_prepare()` returns true) after the reorder; no reorder: `_prepare()` returns false the second time.
**Done when:** `npx vitest run tests/CanvasSiblingOrderBH1.test.ts tests/UI.test.ts -t "Canvas|sort|order"` passes.
- [ ] DW-4.1 draw order follows `setAsLastSibling` and `setSiblingIndex` from the next frame
- [ ] DW-4.2 hit-test picks the new top graphic
- [ ] DW-4.3 an idle canvas does not repaint

## Phase 5 - Scrollbar grab and Radial90 counter-clockwise
**File scope:** WebEngineTS: src/engine/core/ui/Scrollbar.ts, src/engine/core/ui/UIImage.ts, tests/ScrollbarRadialBH1.test.ts (new)
**AC:** AC-17. **Risk:** normal
Steps: Scrollbar `_press`: `const handleHalf = (this._size * 0.5) / Math.max(1e-6, 1 - this._size);`. UIImage `_clipToRadialFill`: after computing `start`, `if (quarter && !this.fillClockwise) start += HALF_TURN * 0.5;` (other bounding edge); leave `delta` and the `arc(..., !this.fillClockwise)` call.
New test cases: Scrollbar size 0.5, value 0, press at the outer end of the handle (travel fraction just under `size/(2(1-size))` from the handle centre): value unchanged, `e.consumed`; press on the track beyond the handle: pages. Radial90, fillClockwise=false, fillAmount 0.5, all four corner origins, rect 100x100: record `arc` args (the `Proxy` ctx of repro E4-ui-r1-5), the arc mid-point 10 px from the corner lies inside the rect, and `end - start` equals -pi/4; clockwise results identical to base (existing "each Radial90 corner" test).
**Done when:** `npx vitest run tests/ScrollbarRadialBH1.test.ts tests/UI.test.ts -t "Scrollbar|radial|Radial"` passes.
- [ ] DW-5.1 a press anywhere on the handle grabs without paging
- [ ] DW-5.2 Radial90 ccw wedge inside the rect for all four origins
- [ ] DW-5.3 clockwise radial output unchanged

## Phase 6 - Integrator
CHANGELOG (engine `CHANGELOG.md`, newest section). *Changed*: "`ScrollRect` wheel direction: wheel up moves the view toward the top (content `anchoredPosition.y` toward 0), as in Unity; an open `Dropdown` scrolls with the wheel." *Fixed*: layout groups on panels with a pivot other than (0,0), `setAsLastSibling` / `setSiblingIndex` draw and hit order, Scrollbar handle grab, Radial90 counter-clockwise fill. Full gate: `npm run typecheck && npx vitest run`.
- [ ] DW-6.1 CHANGELOG entries
- [ ] DW-6.2 full gate green

**Parallelism:** phases 1, 2, 4 and 5 touch different files and can run in parallel (phase 2 and 5 do not share files; both edit nothing in tests/UI.test.ts except phase 2's one matcher). Phase 3 edits Application.ts (hub: E1a, E1b, DE1 edit it): do it last and keep the diff to one call plus its import. **Hub files:** Application.ts (E1a/E1b/DE1), CHANGELOG.md (every row), tests/UI.test.ts (phase 2 only).
