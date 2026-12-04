# BH1-E5a research: material clone type, alphaTest, multi-material groups

Base: WebEngineTS 7227c05. Findings: BH1/findings.md E5-graphics-rendering-r1-0, r1-1, r1-2. Spec: AC-18, AC-19, U-5.

## Root causes
- r1-0: `Material.clone()` (Material.ts:514) is `new Material(this)`. StandardMaterial and UnlitMaterial do not override it, so `Renderer.material` / `.materials` (Renderer.ts:260, 324, 335) return a base `Material`: `setEmission`, `renderMode`, `alphaCutoff` are gone. The copy constructor (Material.ts:86-100) already copies shader, queue, keywords, properties and the three handle, so only the class is wrong.
- r1-1: `alphaCutoff` setter (StandardMaterial.ts:410-413) writes three `alphaTest` unconditionally. The constructor calls it (line 62) after `renderMode = Opaque`, so Opaque/Fade/Transparent end at 0.5. `_syncRenderMode` (448-470) is right per mode but only runs on a mode change.
- r1-2a: `Mesh._syncToThree` (Mesh.ts, after the `setIndex` block) never calls `addGroup`, so `geometry.groups` is empty and a three mesh with a material array draws nothing. The `subMeshCount` setter (Mesh.ts:438) does not `_markDirty`. No factory creates sub-meshes (only the setter and `setSubMesh`), and a new `SubMesh()` has `indexCount 0`.
- r1-2b: `Renderer._getActiveMaterials()` (Renderer.ts:447-452) returns `_materialInstances` whenever it is non-null. `get material` fills slot 0 only and `_ensureMaterialInstances` pads with null, so `MeshRenderer._syncMaterialsToThree` (MeshRenderer.ts:~165, reached via `_syncAllMaterials` when shared length > 1) maps `null._internalThreeMaterial` and throws on `updateMesh` or an `enabled` toggle.

## Chosen fix
1. Copy-constructors on the subclasses: `StandardMaterial(source?)` / `UnlitMaterial(source?)` call `super(source ?? Shader.X)` (add a public `Shader | Material` overload to Material) and run the default block only without `source`. Each overrides `clone()` to `new Self(this)`. The serializer still constructs with no argument.
2. `alphaCutoff` setter stores the clamped value and writes three `alphaTest` only when `renderMode === Cutout`.
3. `Mesh._syncToThree`: with more than one sub-mesh, `clearGroups()` then `addGroup(indexStart, indexCount, i)` per sub-mesh. `subMeshCount` setter marks dirty.
4. `_getActiveMaterials()` returns per slot `instance[i] ?? shared[i]`, so a half-cloned renderer is always valid.

## Rejected
- Generic `clone()` through `new (this.constructor)()` plus a property copy: runs the default setters on the three handle twice, and a user subclass with required constructor args breaks.
- Cloning every slot on a `.material` read: Unity clones index 0 only; `.materials` already clones all.
- Creating groups only for a renderer with several materials: Mesh does not know its renderers.

## Unity reference
`renderer.material` is an instance of the same material class. Standard shader Opaque ignores `_Cutoff`. `Mesh.subMeshCount = N` means N draw ranges, one material slot each.

## Risks to unchanged behaviour
- U-5: Cutout alphaTest still equals alphaCutoff. A scene deserialized with the mode set before or after the cutoff must end equal in both orders (the mode setter runs `_syncRenderMode`; the cutoff setter writes when already Cutout). Pinned in the test.
- Single-material renderers take the single path in `_syncAllMaterials`; unchanged. Meshes with 0 or 1 sub-mesh get no groups, as today.
- Rendered output changes: a multi-material mesh now draws, and Opaque materials stop discarding texels under alpha 0.5. CHANGELOG *Fixed* says so (benchmarks re-measure).
- Hub file: `CHANGELOG.md` (every engine row). No other MS-3 row touches Material, Mesh or Renderer.
