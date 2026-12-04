# Plan: C6r5 — RenderTexture asset file and serialised Camera.targetTexture

> **Review amendments (fresh reviewer + Claude pass, 2026-11-30). Binding: where they differ from the text below, they win.**
> 1. Phase 2 File scope also has `src/engine/core/serialization/PrefabOverride.ts`. `_serializeComponents` writes every field, so every saved camera gains `"targetTexture": null`; D4's 'byte-identical' is false, and for a prefab saved earlier `_equal(undefined, null)` is false, so every camera instance would get a spurious override. Extend the helper SER1 added there (`_withDefaultEnabled`) so a `Camera` without the key reads as `targetTexture: null`. New DW: an old prefab with a camera gives zero overrides; an old scene loads and saves with that one key added and nothing else. The CHANGELOG bullet says so. Phase 2 is risk (serialization) and needs a pre-merge review.
> 2. Phase 1 File scope also has `src/engine/core/serialization/UnsupportedFormatError.ts` (kind `"renderTexture"`, label `"render texture"`). Throw `new UnsupportedFormatError("renderTexture", version, [1])` directly from `RenderTextureFile.ts`; `_refuseUnknownVersion` accepts version 2 and must not be used.
> 3. DW-1.3 is: wrong `format`, wrong `colorFormat`, `version: 2`, width 0 / 1.5 / 9000, depth 20, antiAliasing 3 reject naming that field; invalid JSON and encoding a destroyed target throw. `DefaultHDR` succeeds.
> 4. DW-2.1: the written reference also has `path`; use `toMatchObject({$type, guid})`.
> 5. `filterMode` and `wrapMode` on disk are enum names, validated like `colorFormat`.

**Created:** 2026-11-30
**Status:** ready
**Complexity:** medium
**Review cadence:** 2
**Check-ins:** quiet
**Size:** M (about 230 non-test lines in 3 phases). **Base:** `origin/ms/2` `db8aa0f`.

## Context
**Problem:** a render target is a runtime object only; a scene cannot say which target a camera draws into, and a target cannot be a project file.
**Success:** `Resources.load(RenderTexture, "monitor")` reads `monitor.rt.json`, and a saved scene with a camera pointing at it reloads with the camera pointing at the same object. Facts and decisions D1-D6: `code-foundations/C6r5/research.md`. Read it first.

## Constraints
- Test guard: no existing test is edited; new files only. If an existing Camera or Serialization test pins "targetTexture is not serialised", stop and mark that phase "blocked: test guard".
- Format work: version 1, refuse unknown versions. No `release:local`; no consumer change (D6).
- Serial files: `Camera.ts` after C6r2 phase 3 (docs hunk only); `CHANGELOG.md` shared.

## Chosen Approach
A dedicated pure file module plus decoder (the `AssetFiles` pattern), then one decorator on `Camera`.

## Rejected Approaches
`@Serializable` on `RenderTexture`; numeric enum in the file; silent clamping; inlining runtime targets (research D1-D4).

## Implementation Phases

### Phase 1: The `.rt.json` file and its decoder
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** none
**File scope:** WebEngineTS: src/engine/core/serialization/RenderTextureFile.ts, src/engine/core/serialization/AssetFiles.ts, tests/RenderTextureFile.test.ts
**AC:** MS-3 (to be assigned): a target written to text and read back has the same size, depth, format, samples and filter.
**Risk:** risk

**Goal:** `AssetFiles.renderTextureExtension = ".rt.json"`, `AssetFiles.toText(rt)`, a registered decoder.

**Scope:**
- IN: `RenderTextureFile.ts` exports `encodeRenderTexture(rt): string` and `decodeRenderTexture(bytes: Uint8Array): RenderTexture` per D1-D3 (a pure module: no `Resources` import). `AssetFiles.ts`: the extension constant, `extensionFor` returns it for a `RenderTexture`, `toText` calls the encoder, `Resources.registerDecoder(RenderTexture, [AssetFiles.renderTextureExtension], bytes => decodeRenderTexture(bytes))` beside the others, and the table in the JSDoc gets one row.
- OUT: scenes, `Camera`, any consumer.

**Edge cases:** `DefaultHDR` target writes `ARGBHalf`; wrong `format` string; `version: 2`; width 0, 1.5, 9000; depth 20; `antiAliasing` 3; invalid JSON; a destroyed target passed to `encode` throws a plain `Error`.

**Produces:** the file contract above.

**Done when:**
- [ ] DW-1.1: `new RenderTexture(64, 32, 16, RenderTextureFormat.DefaultHDR)` with `antiAliasing = 4` round-trips to width 64, height 32, depth 16, format `ARGBHalf`, antiAliasing 4.
- [ ] DW-1.2: the text parses and has `format: "webenginets-render-texture"`, `version: 1`, `colorFormat: "ARGBHalf"` (exact strings).
- [ ] DW-1.3 (dirty): each edge case above rejects with an error whose message contains the field name (`width`, `depth`, `antiAliasing`, `colorFormat`, `version`).
- [ ] DW-1.4: `Resources.load(RenderTexture, path)` through a stub source returns an existing, not-yet-GPU-allocated target of the stored size; the test also records what happens to it after `Resources.release` (open question 1).
**Done when (command):** `npx vitest run tests/RenderTextureFile.test.ts tests/AssetFiles.test.ts && npx tsc --noEmit`

### Phase 2: `Camera.targetTexture` is a serialised field
**Skills:** code-foundations:cc-defensive-programming
**Model:** sonnet
**Gate:** Standard
**Depends on:** Phase 1
**File scope:** WebEngineTS: src/engine/core/components/Camera.ts, tests/CameraTargetSerialization.test.ts
**AC:** MS-3 (to be assigned): a scene round trip keeps a camera's file target; a runtime target still saves as null.
**Risk:** risk

**Goal:** decision D4 and D5.

**Scope:**
- IN: `@SerializedField({ type: FieldType.Asset })` on the `targetTexture` getter (setter unchanged); replace the JSDoc paragraph "Not a `@SerializedField` and not an asset ..." with two sentences saying a target loaded from a `.rt.json` file is saved by reference and a script-made target is not saved. Follow `tests/AssetFiles.test.ts` for registering a guid and loading through `AssetFiles.loadReferencesOf`.
- OUT: material fields, `Application`, the editor.

**Edge cases:** a runtime target (no guid) writes `null`; a destroyed target writes `null`; a missing file leaves the camera with no target and one warning; a prefab containing the camera.

**Done when:**
- [ ] DW-2.1: scene with camera A (target loaded from a stubbed `.rt.json`) serialises `targetTexture` as `{ "$type": "AssetRef", "guid": <the file's guid> }` and, after load, `camera.targetTexture === ` the same object `Resources` returns.
- [ ] DW-2.2 (dirty): runtime `new RenderTexture(8, 8)`: field is `null`; a scene written before this change (no `targetTexture` key) loads with `targetTexture === null` and no warning.
- [ ] DW-2.3: an `UnlitMaterial` whose `mainTexture` is the file target serialises an `AssetRef`.
**Done when (command):** `npx vitest run tests/CameraTargetSerialization.test.ts tests/CameraTargetTexture.test.ts tests/Serialization.test.ts && npx tsc --noEmit`

### Phase 3: Changelog (integrator)
**Skills:** none -- text only
**Model:** haiku
**Gate:** Minimal
**Depends on:** Phase 2
**File scope:** WebEngineTS: CHANGELOG.md
**AC:** MS-3 (to be assigned): the format is documented where release notes live.
**Risk:** normal

**Goal:** one *Added* bullet under `[Unreleased]`: the `.rt.json` format (field list, `colorFormat` names, limits), `Camera.targetTexture` saved by reference, and that packing and the editor follow the release (D6).
**Scope:** IN: that bullet. OUT: everything else.
**Edge cases:** none.
**Done when:**
- [ ] DW-3.1: the bullet exists and names `.rt.json`.
**Done when (command):** `npx tsc --noEmit`

## Test Coverage
100% of `RenderTextureFile.ts`; the decorator by DW-2.1 to DW-2.3. New tests fail on the base (no module, no field).

## Test Plan
Unit round trips with stub sources; no GPU.

## Assumptions
`SceneSerializer.assetReferences` lists any `AssetRef` guid, whatever the asset type (fact 4); Phase 2 tests prove it.

## Notes
Serial-file conflicts: `Camera.ts` (C6r2 phase 3 docs hunk: different paragraph), `CHANGELOG.md` (any row). Consumer rows after the release: ScenarioCreator packing, editor inspector slot for `targetTexture`.
