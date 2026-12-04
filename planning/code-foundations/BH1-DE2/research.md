# BH1-DE2 research: readPixels negative source origin, screen-camera LOD after a destroyed main target

Base: WebEngineTS 7227c05. DEBT D-20261130T1030Z-63, D-20261201T0915Z-81. Spec: AC-30.

## Root causes
- -63: `Texture2D.readPixels` (graphics/Texture2D.ts:~420-437) clips the source with `srcLeft = max(0, source.x)` but only the destination's own negative offset advances the source (`skipX = left - destX`). A negative `source.x` loses `-source.x` columns from the source and does nothing to the destination, so every row lands shifted left (and the same for `y`). Expected for `source.x = -2`: target column 0 lands at `destX + 2`.
- -81: `Application._render` (Application.ts:1126) selects LODs for the screen camera only when `drewTarget && screenCamera !== Camera.main`. `Camera.main` ignores targets; `Camera._screenCamera()` tests the raw `_targetTexture`, while the loop's target pass uses the `targetTexture` getter, which returns null for a destroyed target. So when Camera.main's target was destroyed, no camera drew a target (`drewTarget` false), the screen camera is another camera, and its draw shows the LOD level chosen for `Camera.main` by `LODGroup._updateAll`.

## Chosen fix
1. readPixels: after the source clip compute `const gainX = srcLeft - source.x, gainY = srcTop - source.y` (>= 0, pixels clipped off the front of the source), shift the destination by them: `const dx = destX + gainX, dy = destY + gainY`, then derive `left/top/skipX/skipY` from `dx/dy` instead of `destX/destY`. Everything after (width/height clip, `_readBack(srcLeft + skipX, srcTop + skipY, ...)`, row writes) is unchanged.
2. Application._render: gate on `screenCamera !== Camera.main` only (drop `drewTarget &&`), updating the comment.

## Rejected
- Making `_screenCamera()` use the `targetTexture` getter: then a main camera with a destroyed target would draw to the screen (renders "nothing until a target is set again" per Camera.ts:546), a behaviour change nobody asked for.
- Clamping a negative source origin to 0 and keeping the destination: that is today's bug.

## Unity reference
`Texture2D.ReadPixels(source, destX, destY)` copies the part of `source` that lies inside the active target to the matching place in the texture: the clipped-off part leaves a gap, it does not shift the image.

## Risks to unchanged behaviour
- Source rect fully inside the target: `gainX/gainY` are 0, identical result (existing `RenderTextureReadSource.test.ts` and `RenderTextureReadback.test.ts` must stay green).
- LOD with no targets and `screenCamera === Camera.main` (the usual scene): the condition is false, as before (U-5 of C6r3). With a second untargeted camera and no targets, `_screenCamera()` still returns the tagged/first untargeted camera; that equals `Camera.main` unless main has a raw target, so the new select can only fire in the destroyed-target case.
- Hub files: `src/engine/core/Application.ts` (E1a loop, DE1 `dispose`; this row touches `_render` only), `CHANGELOG.md`. `Texture2D.ts` is not touched by any other MS-3 row.
