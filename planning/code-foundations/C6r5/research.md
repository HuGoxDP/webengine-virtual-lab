# Research: C6r5 — a RenderTexture asset and a serialised Camera.targetTexture

**One line:** a target becomes a file (`name.rt.json`) a scene can refer to by id, and `Camera.targetTexture` is saved and restored through that reference.
**Date:** 2026-11-30. **Status:** confirmed. **Base read:** WebEngineTS `ms/2` `db8aa0f`.

## Facts (re-verified; the row is still true, nothing is fixed)
1. `Camera.targetTexture` is a plain accessor with no decorator (`Camera.ts:545-560`); its JSDoc states "Not a `@SerializedField` and not an asset" (decision D11 of C6).
2. `RenderTexture` has no `@Serializable`; `TypeRegistry.getTypeName` is null, so `ValueSerializer` (`:366-401`) writes an asset-typed field holding one as `null` (no guid, `inlineAsset` returns null). Nothing throws, no pixels are embedded.
3. `RenderTexture` constructor (`RenderTexture.ts:164`) takes `(width, height, depth = 24, format)` and throws `RangeError` on a bad size; there are setters for width, height, depth, format, antiAliasing, filterMode (`:274-385`). `SceneSerializer._buildAsset` (`:2067`) does `new ctor()` with no arguments, so the generic `@Serializable` asset path does **not** fit this class.
4. The file-asset pattern to copy is `AssetFiles.ts`: extension constants (`:31-33`), `extensionFor` (`:39`), `toText` (`:50`), and `Resources.registerDecoder(Type, [ext], decoder)` (`:241-245`, `Resources.ts:347`). `loadReferences` (`:123`) loads whatever `SceneSerializer.assetReferences(json)` lists by path, so a new decoder is found by extension alone.
5. `FieldType.Asset` fields are written as `{ $type: "AssetRef", guid, path? }` when `AssetDatabase.guidOf(value)` is non-null (`ValueSerializer.ts:390-394`) and read back with `AssetDatabase.get(guid)` (`:576-590`); an unloaded reference goes to `pendingAssetRefs`.
6. Camera field order and other serialised fields: `Camera.ts:296-470` (all accessor decorators).
7. Serial files: `Camera.ts` (C6r2 phase 3 edits a docs hunk), `AssetFiles.ts` (free), `CHANGELOG.md`.

## Decisions
- D1. A dedicated file format `name.rt.json`, `{ "format": "webenginets-render-texture", "version": 1, "width", "height", "depth", "colorFormat", "antiAliasing", "filterMode", "wrapMode" }`, read by its own decoder and written by its own pure function. Rejected: `@Serializable` on `RenderTexture` (the no-argument `new ctor()` and the colour format fixed at allocation do not fit; also it would start inlining runtime targets into scenes).
- D2. `colorFormat` is stored as the resolved enum **name** (`ARGB32`, `ARGBHalf`), never `Default`/`DefaultHDR`, so a file means the same on every device. Rejected: the numeric enum (unreadable, fragile).
- D3. The decoder validates: unknown `format`/`version` refuses with the existing `UnsupportedFormatError` path; size not in 1..8192 or non-integer, depth not in {0, 16, 24, 32}, `antiAliasing` not in {1, 2, 4, 8} throw a plain `Error` naming the field. Rejected: clamping silently.
- D4. `Camera.targetTexture` gets `@SerializedField({ type: FieldType.Asset })`. A runtime target with no guid is still written `null` (fact 2), so existing scenes are byte-identical. Rejected: inlining runtime targets (D1).
- D5. Material texture slots holding a file target start saving an `AssetRef` through the same rule; no extra code. Pinned by one test.
- D6. Packing a `.rt.json` into a ZIP or manifest and creating one in the editor are consumer rows, **after the next release** (the engine cannot be an unpublished dependency).

## Still open
- Whether a file-loaded target is destroyed when its `Resources` reference count reaches zero: Phase 1 pins the observed behaviour with a test; if `Resources` never destroys it, document "released by `Object.Destroy`" and move on.
- A scene that refers to a `.rt.json` the project does not list leaves the camera on the screen (`pendingAssetRefs` warn); intended.
