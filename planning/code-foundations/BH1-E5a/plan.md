# BH1-E5a plan: material clone type, alphaTest, submesh groups

**Status:** ready. **Date:** 2026-12-03. **Size:** M. **Risk:** normal. **Spec:** MS-3 AC-18, AC-19 (U-5). **Research:** research.md.
Rule: existing tests are never modified; new test files only. No spec "Test edits" item applies to this row.
**Parallelism:** phases 1, 2 and 3 touch disjoint files (phases 1 and 2 both edit StandardMaterial.ts in different places: run 1 before 2, or merge carefully); phase 4 last. **Hub file:** `CHANGELOG.md` (every engine row appends; phase 4 only).

## Phase 1 - clone keeps the class (AC-18)
**File scope:** src/engine/core/graphics/Material.ts, StandardMaterial.ts, UnlitMaterial.ts; tests/MaterialCloneType.test.ts (new)
**AC:** AC-18
**Risk:** normal
Steps:
- Material.ts: add the public overload `constructor(shaderOrSource: Shader | Material);` above the implementation signature (the two existing overloads stay).
- StandardMaterial: `constructor(source?: StandardMaterial) { super(source ?? Shader.Standard); if (source) return; ...existing name + default block... }`. Add `public override clone(): StandardMaterial { return new StandardMaterial(this); }`.
- UnlitMaterial: same pattern (`super(source ?? Shader.Unlit)`, defaults only without `source`, `clone()` override).
- `copyPropertiesFromMaterial` is not touched.
New test `tests/MaterialCloneType.test.ts`, cases: a Standard clone is `instanceof StandardMaterial` and has `setEmission`; it copies albedo, metallic, smoothness, emission, renderMode, alphaCutoff and the three `transparent`/`alphaTest`; editing the clone leaves the original unchanged; an Unlit clone is an `UnlitMaterial` with `color` and `mainTexture` copied; `renderer.material` on a MeshRenderer holding a StandardMaterial returns a StandardMaterial and `renderer.materials` returns only Standard ones; `new Material(Shader.Standard).clone()` is still a `Material`; `new StandardMaterial()` keeps the old defaults (name "Standard Material", albedo white, smoothness 0.5).
**Done when:** `npx vitest run tests/MaterialCloneType.test.ts` passes, `npx vitest run -t "aterial"` is green, `npx tsc --noEmit -p tsconfig.build.json` clean.
- [ ] DW-1.1 Standard and Unlit clone return the same class with every property copied
- [ ] DW-1.2 `renderer.material` keeps `setEmission`
- [ ] DW-1.3 no-argument construction and defaults unchanged

## Phase 2 - alphaTest follows the render mode (AC-19, first bullet)
**File scope:** src/engine/core/graphics/StandardMaterial.ts (alphaCutoff setter only); tests/StandardAlphaTest.test.ts (new)
**AC:** AC-19
**Risk:** normal
Steps: in the `alphaCutoff` setter compute `const v = Math.max(0, Math.min(1, value)); this.setFloat("_Cutoff", v); if (this.renderMode === MaterialRenderMode.Cutout) (this._threeMatHandle as THREE.MeshStandardMaterial).alphaTest = v;`. `_syncRenderMode` is unchanged.
New test cases: a fresh material has alphaTest 0; Opaque, Fade and Transparent each stay 0 after `alphaCutoff = 0.7` written before and after the mode; Cutout alphaTest equals the cutoff for both set orders (mode then cutoff, cutoff then mode); Cutout then Opaque returns alphaTest to 0; a cutoff above 1 gives alphaTest 1 in Cutout; a clone of a Cutout material keeps the cutoff as alphaTest.
**Done when:** `npx vitest run tests/StandardAlphaTest.test.ts` passes with the existing StandardMaterial tests; tsc clean.
- [ ] DW-2.1 Opaque/Fade/Transparent alphaTest is 0 after any cutoff write
- [ ] DW-2.2 Cutout alphaTest equals alphaCutoff in both orders (U-5)

## Phase 3 - sub-mesh groups and half-cloned renderers (AC-19, second and third bullets)
**File scope:** src/engine/core/graphics/Mesh.ts, src/engine/core/rendering/Renderer.ts; tests/MeshSubMeshGroups.test.ts (new)
**AC:** AC-19
**Risk:** normal
Steps:
- Mesh `subMeshCount` setter: call `this._markDirty()` after the resize.
- Mesh `_syncToThree`, after the index block: `if (this._subMeshes.length > 1) { g.clearGroups(); this._subMeshes.forEach((s, i) => g.addGroup(s.indexStart, s.indexCount, i)); }` with `g = this._threeGeometry`. No groups for 0 or 1 sub-mesh.
- Renderer `_getActiveMaterials()`: when `_materialInstances` is non-null return `Array.from({ length: Math.max(inst.length, shared.length) }, (_, i) => inst[i] ?? shared[i]).filter(m => m != null)`; otherwise `_sharedMaterials`.
New test cases: a cube with `subMeshCount = 2` has `_internalGeometry.groups.length === 2`; with `setSubMesh(0, new SubMesh(0, 18))` and `setSubMesh(1, new SubMesh(18, 18))` the groups are `{start 0, count 18, materialIndex 0}` and `{18, 18, 1}`; 0 or 1 sub-mesh gives no groups; shrinking back to 1 clears the groups on the next sync; a renderer with 2 shared materials: `void r.material;` then `r.enabled = false; r.enabled = true; r.updateMesh();` throws nothing and the three mesh material array holds 2 entries, slot 0 the instance and slot 1 the shared one; `r.materials` afterwards returns 2 clones.
**Done when:** `npx vitest run tests/MeshSubMeshGroups.test.ts` passes, `npx vitest run -t "Mesh"` green; tsc clean.
- [ ] DW-3.1 geometry groups equal the sub-meshes, none for 0 or 1
- [ ] DW-3.2 reading `renderer.material` never leaves a null slot visible to the sync
- [ ] DW-3.3 single-material path untouched (existing tests green)

## Phase 4 - Integrator: CHANGELOG and full gate
**File scope:** CHANGELOG.md
**AC:** AC-18, AC-19
Add to the `### Fixed` block of `[Unreleased]`: `renderer.material` keeps the material class; Opaque/Fade/Transparent materials stop discarding texels below alpha 0.5 (alphaTest 0 unless Cutout); a mesh with several sub-meshes draws every material slot; reading `renderer.material` on a multi-material renderer no longer throws on the next update. Say that rendered output of those cases changes, so the benchmark suite re-measures.
**Done when:** `npx vitest run` and `npm run typecheck` pass.
- [ ] DW-4.1 CHANGELOG entry present and says rendered output changes
- [ ] DW-4.2 full suite and typecheck green
