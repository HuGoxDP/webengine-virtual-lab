# Plan: C6r8 `Mesh.createQuad` faces -Z like Unity's Quad (default fix, with the guard exception)

> **Review amendments (2026-11-30). Binding.**
> 1. Phases 1 and 2 are gated as one unit at the branch tip: Phase 1 alone leaves `RenderTextureFrame` red.
> 2. The new test stubs `document` before the dynamic Mesh import, as `PrimitiveWinding.test.ts:20` does.
> 3. If committing or pushing is refused, stop and report; never `WE_OWNER_OVERRIDE`, never `--no-verify`. The owner lands the branch as a unit.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** S (about 25 source lines, 1 changed assertion in a guarded test, about 90 new test lines, CHANGELOG and docs). **Base:** WebEngineTS `ms/2` (`db8aa0f`).
**Supersedes** `plan.md` (2026-11-25), which assumed the guarded test could be edited, and the verdict of `research-2026-11-30.md` (additive route only): owner decision #33 answered yes, so the default fix is allowed as one reviewed exception commit.
---
## Context
**Problem:** `Mesh.createQuad` has normals +Z and triangles `[0,1,2,0,2,3]` (`Mesh.ts:1338-1372`). The engine's canonical camera looks along +Z from negative z (Unity's left-handed convention), so that face is the back one: culled, and a flat plane is not a usable screen. Unity's `Quad` faces -Z.
**Success:** four XY vertices, normals (0,0,-1), triangles `[0,2,1,0,3,2]`, vertices, UVs, args and recipe unchanged; visible from negative z.

**Facts re-verified today (base `db8aa0f`):**
1. Not fixed: normals `new Vector3(0, 0, 1)` x4 at `Mesh.ts:1355-1358`, triangles at `:1368`.
2. Guarded tests that touch the quad: `PrimitiveWinding.test.ts:78` (audit rule: geometric normal dot mean stored normal > 0, so flipping normals and indices together stays green), `MeshRecipeStale.test.ts:83` (recipe `{kind:"Quad",args:[2,1]}` only), `SecondUvSet.test.ts:103` (4 vertices, uv2), `Serialization.test.ts:2011` (round trip). None pins the normal. Only `RenderTextureFrame.test.ts:153-165` does (`toEqual([0, 0, 1])` at `:163`). So exactly one guarded assertion must change.
3. Who uses `createQuad` or kind `"Quad"`: engine source only `fromPrimitive` (`Mesh.ts:790`); the editor: `app/src/app/services/commands.service.ts:63` (menu item `go.quad`) and `app/e2e/run.mjs:1906` (creates all six kinds and checks names and position, not facing); docs `.github/docs/Mesh.md:158,408` and `MeshRenderer.md:180` (a sprite example). ScenarioCreator and virtual-lab: no use. `StandardMaterial` has no double-sided switch (no `side`/`doubleSided` in the file).
4. Visible change today: any scene with a Quad primitive (editor menu, or `fromPrimitive` on load, because the recipe rebuilds from args) flips from visible-behind to visible-in-front. No repo content ships a Quad, so nothing in virtual-lab or ScenarioCreator changes. Editor-authored scenes with a Quad would, and the editor Scene view would show it from the other side. That is correct Unity parity, but it is rendered output: CHANGELOG *Changed* and a manual look in the editor after the next release.
5. Worth doing? Yes, modestly: it is a 10-line data fix, parity with Unity, the one way to build a flat RenderTexture screen (the C6 reason), and the cost is one reviewed test line. Rejected: keep only the docs route (leaves a trap on a Unity-named primitive); add `createFacingQuad` (new public API, default stays wrong).

## Constraints
- Test guard: `tests/RenderTextureFrame.test.ts` is edited only in Phase 2, one separate commit that touches only that file (#33: worker on a task BRANCH, fresh Claude review, owner lands, no `WE_OWNER_OVERRIDE` by workers). Everything else is new files.
- Do not edit `PrimitiveWinding`, `MeshRecipeStale`, `SecondUvSet`, `Serialization`. No new public API; recipe and args unchanged.
- Rendered output changes: CHANGELOG `[Unreleased]` *Changed* in the last phase. No `release:local`; the editor gets it with the next release (a consumer row "after the release": look at Quad in the editor).
- Branch tip must be green; the Phase 1 commit alone leaves `RenderTextureFrame` red, so Phase 2 follows it directly and the branch is landed as a unit.

## Chosen Approach
Flip normals and index order together in `createQuad`; add a new test file that pins the new geometry with its own winding rule; change the one guarded assertion in its own commit; note the orientation in the docs and CHANGELOG.

## Rejected Approaches
- Docs-only plus `createFacingQuad` (research-2026-11-30 D2/D3): new API, default stays a trap.
- Flip only normals or only indices: fails `PrimitiveWinding` (it detects half a fix).
- Make the RenderTextureFrame assertion accept both signs: weakens it.

---
## Implementation Phases

### Phase 1: the fix and its pin
**Skills:** none -- one routine
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/graphics/Mesh.ts, tests/QuadUnityParity.test.ts
**AC:** MS-3 (to be assigned): `createQuad` emits normals (0,0,-1) and triangles `[0,2,1,0,3,2]`; vertices, UVs, args unchanged.
**Risk:** normal

**Goal:** the quad faces a camera at negative z.

**Scope:**
- IN: in `createQuad` change the four normals to `new Vector3(0, 0, -1)` and `mesh._triangles = [0, 2, 1, 0, 3, 2];`; rewrite its JSDoc to say: XY plane, faces -Z like Unity's Quad, visible from negative z. New file `tests/QuadUnityParity.test.ts`.
- OUT: every other primitive, backend and culling code, any guarded test.

**Edge cases:** sizes (2,1), (0.001,0.001), (1000,1000) and default args; `clone()` and `Mesh.fromPrimitive({kind:"Quad",args:[2,1]})` keep the same data; zero or negative size keeps today's behaviour (no throw).

**Done when:**
- [ ] DW-1.1: 4 vertices, z = 0, x in [-w/2, w/2], y in [-h/2, h/2], for (1,1), (2,1) and default args.
- [ ] DW-1.2: every normal equals (0,0,-1) (also after `clone()` and after `fromPrimitive`).
- [ ] DW-1.3: UV (0,0) belongs to the vertex at (-w/2,-h/2) and UV (1,1) to (w/2,h/2).
- [ ] DW-1.4: for every triangle the geometric normal (cross product, written in the test, not imported) dot the mean stored normal is > 0 and its z component is < 0; `triangles` equals `[0,2,1,0,3,2]`.
- [ ] DW-1.5 (dirty): a hand-built mesh with normals (0,0,-1) and the old indices `[0,1,2,0,2,3]` fails the same rule, proving the test sees half a fix; sizes 0.001 and 1000 keep the rule.
- [ ] DW-1.6: `primitive` is `{kind:"Quad", args:[w,h]}` unchanged.

**Done when (command):** `npx vitest run tests/QuadUnityParity.test.ts tests/PrimitiveWinding.test.ts tests/MeshRecipeStale.test.ts tests/SecondUvSet.test.ts tests/Serialization.test.ts && npx tsc --noEmit` (RenderTextureFrame is expected red until Phase 2).

### Phase 2: the one guarded assertion (exception commit)
**Skills:** none -- one assertion
**Model:** sonnet
**Gate:** Minimal
**Depends on:** Phase 1
**File scope:** WebEngineTS: tests/RenderTextureFrame.test.ts
**AC:** MS-3 (to be assigned): the quad pin states the new normal and the file is green.
**Risk:** normal

**Goal:** the test pins the fixed fact instead of the old one.

**Scope:**
- IN, exactly these edits in the test at `:153-165` (name kept as is so the test list stays identical): `toEqual([0, 0, 1])` becomes `toEqual([0, 0, -1])` (`:163`); the comment block above `const { Mesh } = await import` is replaced by two lines: `// Pinned: createQuad faces -Z like Unity's Quad, so a camera at negative z sees it (C6r8; it was culled before).` and `// The browser check's monitor is still a scaled cube; a quad now works too.` Nothing else in the file.
- OUT: all other lines, the other tests of the file, the file's other edits (T1 does not touch it).

**Done when:**
- [ ] DW-2.1: `git diff -U0 -- tests/RenderTextureFrame.test.ts | grep -E '^[-+]' | grep -vE '^(\+\+\+|---)'` shows the assertion pair plus the comment lines only, no other changes, and no `expect` removed.
- [ ] DW-2.2: `npx vitest run tests/RenderTextureFrame.test.ts` is green.

**Done when (command):** `npx vitest run tests/RenderTextureFrame.test.ts && git diff --stat HEAD~1 | tail -2`

### Phase 3: docs and CHANGELOG (integrator)
**Skills:** none -- docs only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 2
**File scope:** WebEngineTS: CHANGELOG.md, .github/docs/Mesh.md
**AC:** MS-3 (to be assigned): consumers can read that the quad flipped and that measurements must be re-taken.
**Risk:** normal

**Goal:** record a rendered-output change.

**Scope:**
- IN: `CHANGELOG.md` `[Unreleased]` under *Changed*, one bullet: **`Mesh.createQuad` now faces -Z, like Unity's Quad.** It was wound for +Z, so it was culled for a camera at negative z; the normals are (0,0,-1) and the triangles `[0,2,1,0,3,2]`; vertices, UVs and the `{kind:"Quad"}` recipe are unchanged. Rendered output changes: a Quad (the editor's 3D Object > Quad, or a saved scene that holds one) is now seen from negative z and not from positive z; a benchmark that draws one must be re-measured. In `.github/docs/Mesh.md` (Ukrainian, as the file) add one sentence under the `CreateQuad` line `:158` and the table row `:408`: площина XY, нормаль -Z, видима з боку від'ємного z.
- OUT: `ENGINE-GAPS.md` (no gap row), code, a new heading if `*Changed*` already exists (append the bullet).

**Edge cases:** keep every existing `[Unreleased]` entry intact; CHANGELOG is serial with C6r2, C6r3 and E-V4a (keep all bullets on a conflict).

**Done when:**
- [ ] DW-3.1: CHANGELOG has the *Changed* bullet naming `createQuad`, -Z, and the re-measure caveat.
- [ ] DW-3.2: Mesh.md states plane XY, normal -Z, visible from negative z at `:158` and `:408`.

**Done when (command):** `grep -n "createQuad" CHANGELOG.md && grep -n "\-Z" .github/docs/Mesh.md`

---
## Test Coverage
**Level:** per phase; Phase 1 tests fail on the base (normals +Z) and pass after.

## Test Plan
- [ ] `tests/QuadUnityParity.test.ts`: DW-1.1 to DW-1.6, including `clone()` and `fromPrimitive`.
- [ ] Dirty: half-fix mesh fails; extreme sizes keep the rule.
- [ ] Regression: PrimitiveWinding, MeshRecipeStale, SecondUvSet, Serialization, RenderTextureFrame, `npx tsc --noEmit`.

**Reviewer: how the diff weakens nothing** (base `db8aa0f`; names and counts of `RenderTextureFrame.test.ts` must be identical):
1. `P='^\s*(test|it|describe)(\.each)?\(\s*("[^"]*"|`[^`]*`)'; git show db8aa0f:tests/RenderTextureFrame.test.ts | grep -oE "$P" | cmp - <(grep -oE "$P" tests/RenderTextureFrame.test.ts) && echo SAME-NAMES`
2. `git show db8aa0f:tests/RenderTextureFrame.test.ts | grep -oE 'expect(\.[a-zA-Z]+)?\(' | wc -l` equals `grep -oE 'expect(\.[a-zA-Z]+)?\(' tests/RenderTextureFrame.test.ts | wc -l` (both are the same number; record it).
3. Runner totals for that file, base against branch: `npx vitest run tests/RenderTextureFrame.test.ts --reporter=json` then `numTotalTests`, equal, `numFailedTests` 0.
4. `git diff --stat db8aa0f -- tests` lists `tests/QuadUnityParity.test.ts` (new) and `tests/RenderTextureFrame.test.ts` only; the Phase 2 commit alone (`git show --stat`) touches only the latter.
5. `git diff -U0 db8aa0f -- tests/PrimitiveWinding.test.ts tests/MeshRecipeStale.test.ts tests/SecondUvSet.test.ts tests/Serialization.test.ts` is empty.

## Assumptions
- The canonical camera looks along +Z from negative z (C6 notes `code-foundations/C6/notes.md:27`, the PrimitiveWinding comment on the plane). If a visual check after release shows the quad still culled, the cause is the backend, not this data.

## Decision Log
- D1 fix the default (rejected: docs route only). D2 keep the guarded test's name and change one value (rejected: rename, which would alter the test list). D3 three phases, the guarded edit isolated (rejected: one commit, which the #33 exception forbids).

## Notes
- Hidden risk is rendered output: only the editor shows a Quad; check it by eye after the next engine release (consumer row "after the release", not part of this plan).
- Serial files: `CHANGELOG.md` with C6r2, C6r3, E-V4a, T1 (T1 adds none). `Mesh.ts` is in no in-flight row. `RenderTextureFrame.test.ts` is not in T1's 8 files.
- Landing: Phase 2 branch pushed, fresh Claude review (commands above), owner lands.
