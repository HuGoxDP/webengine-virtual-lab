# BH1-Ed1 research: scene-view handles and pan (AC-31)

Base: editor `origin/ms/3`, `app/src/app/scene-view/`. Findings: BH1 Ed1-r1-0, r1-1, r1-2.

## Root causes
- r1-0 `space.ts:46-52`: `engineQuatToThree` / `threeQuatToEngine` use (x,-y,-z,w). The content root is scaled (1,1,-1), a reflection M=diag(1,1,-1). A rotation about axis a maps to a rotation about det(M)·M·a = (-ax,-ay,az) with the same angle, so the right conjugation is (-x,-y,z,w). The old one is right only for pure Y. Effects: the rotate ring turns X and Z backwards (`_applyDelta` converts the proxy delta with `threeQuatToEngine`), and Local-space handles are seated on mirrored axes (seat built with `engineQuatToThree`). The function is its own inverse, so one change fixes both directions.
- r1-1 `transform-handles.ts:454` (rotate) and `:493` (scale): `_applyDelta` returns early when the delta is identity, so the last non-identity write stays on the targets. Release (`:389`) compares proxy pose with start: equal, so no undo entry although the objects hold an intermediate pose. Cases: snap steps back to 0, or the pointer back on the press pixel.
- r1-2 `scene-view-controller.ts:484-497` pan: pivot += right*dx and -dy*scale. The pivot is the camera target; moving the pivot with the cursor moves the content against it. Content follows the cursor when pivot -= right*dx*k and pivot.y += dy*k.

## Chosen fix
- r1-0: both functions return (-x,-y,z,w); fix the doc comment. Grep every caller of the two helpers and confirm none hand-conjugates around the old form.
- r1-1: drop both early returns. Rotate: if `sin < ANGLE_EPS` use identity dq; targets are written from the start pose absolutely, so identity restores the start pose. Scale: with ratio 1, still write start scale/position. A drag ending at the start then writes the start pose; release sees "not moved" so no undo entry and no stale pose. A drag ending elsewhere is unchanged (one entry via `_pushUndo`).
- r1-2: flip signs in the pan case.

Rejected: comparing against the last written pose and undoing (more state); changing the engine-side mirror (touches every handle and the camera).

## Unity reference
The rotate handle turns the object the way the dragged ring moves; Local handle axes equal the object's rotated axes. Pan: scene content follows the cursor.

## Risks to unchanged behaviour
U-7 `app/e2e/run.mjs` stays green: translate and Y-only rotate paths are untouched. The camera pose helper further down `space.ts` is separate and must not change.
There is no unit runner for the editor: checks are node scripts under `app/e2e/checks/` driving a production build.
