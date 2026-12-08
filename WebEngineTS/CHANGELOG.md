# Changelog

What changed in each version of WebEngineTS, for the people who consume it.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions are sections in
this one file rather than a file each: `scripts/release-local.mjs` stamps a unique
`0.1.0-local.<timestamp>` on **every** pack, so a file per stamped version would be one file per
build. The version that means something to a consumer is the released one, and that is what gets
a section here.

**Writing an entry.** Say what a consumer can now do, or what behaves differently, not which
files moved. Anything that changes a measured number belongs under *Changed* with that stated —
the benchmark suite reads this file to decide whether it has to re-measure.

---

## [Unreleased]

### Added

- **`t.waitFor(predicate, { maxFrames?, label? })` in scenario tests (additive).** Runs one frame at a time until the predicate is true and resolves with the frames waited (0 if already true). After `maxFrames` (default 600) the test fails with `waitFor "<label>" not true after N frames`; the frames count against the run's budget, so a smaller `runTest` cap ends it as `timeout`. A throwing predicate is `error`, a non-function predicate is `fail`.

- **Scenario tests, a compact profile and gated writes on the bridge (additive; `features` gains `test`, `profile`, `write`).** Scenario authors write `ScenarioTest.define(name, async t => { ... })` with `t.frames(n)`, `t.press(key)`, `t.click(path)`, `t.find(path)` and `t.expect(v).toBe / toBeCloseTo / toBeTruthy`. `tests()` lists them (with their `tests/...` file); `runTest(name, { maxFrames? })` runs one with the loop held paused and answers `pass`, `fail` (message, expected, actual, stack), `error` (the test threw) or `timeout` (frame cap, default 3600, or 30 s). `ScenarioTest` modules under a ZIP's `tests/` are read and imported (after every script) only when the host opened the bridge; a scenario without tests, or run without the bridge, loads exactly as before. `profile(frames)` returns a summary under 4 KB: CPU ms per frame (mean, p95), per-phase means, the costliest script callbacks and `Profiler.sample` regions, draw calls, triangles, JS heap. `RuntimeBridge.enable({ write: true })` (host only, refused once the lock is frozen) turns on `set(path, value)` (number, bool, string, enum, vector, colour fields; a wrong value answers with an example), `call(ref, component, method, args)` (public methods of the scenario's own scripts only), `addComponent` and `removeComponent`; each returns a diff whose `before` side is enough to undo it, and all answer `locked` without the write flag.

- **Bridge: input injection, UI click, visible objects, object capture (additive; `features` gains `input`, `click`, `visible`, `capture2`).** `input(events)` queues up to 1000 key, pointer and wheel events (`key` is a `KeyCode` value, `dy` is in notches) that the engine sees at the start of the next frame, also under `pause` + `step`; a bad event refuses the batch. `click(idOrRef)` moves the pointer to the element's centre and runs press and release through the real EventSystem (two frames, loop must be paused); a refused click answers `clicked: false` with `inactive`, `not-interactable`, `covered` or `not-ui`. `visible({ camera?, limit? })` lists renderers the camera sees, nearest first, with screen boxes. `capture({ camera?, object?, width?, height?, type? })` returns `{ dataUrl, width, height }` cropped to a camera or an object (default 512, at most 2048); `capture("png")` still returns a string. `Application.captureFrame` gains `crop` and `maxHeight`.

- **Host stepping and a seedable `Random` (bridge additive, `version` stays 1; `features` gains `time`, `random`).** `pause()` stops the wall-clock loop, `step(n, dt?)` then runs exactly `n` (0..10000) whole frames of `dt` seconds (default `Time.fixedDeltaTime`, at most `Time.maximumDeltaTime`) synchronously, fixed updates, physics and rendering included; a throwing frame ends the batch and is reported with its frame number; `resume()` continues from the wall clock with no large first delta. `timeScale(x?)` reads or sets `Time.timeScale`; `seed(s)` seeds `Random`. New error codes `bad-args`, `capped`, `not-supported`. New engine API `Random` (`seed`, `value` in [0, 1), `range` as Unity: float [a, b], integer [a, b)); the engine's other `Math.random` uses are not routed through it.

- **Runtime bridge: find, address and inspect (additive, `version` stays 1).** `query({ name, match, with, without, active, limit })` finds objects; tree nodes and `get` carry `ref` (`n<instance id>`, stable when siblings are destroyed) and `get` accepts a path or a ref and now also returns `parent`, `activeInHierarchy` and the world `position`/`rotation`/`scale`; `scenario()` returns the running scenario class and its own fields (depth 2, cycles cut, size capped); `features` lists these.

- **AI docs: `docs/ai/known-issues.json` and a fuller scenario guide.** The JSON lists open engine gaps by API symbol (`{ version: 1, issues: [{ symbol, gap, summary, workaround }] }`) and ships with `docs/ai/`; a test fails if a symbol is missing from `api.json`. `scenario-guide.md` and `example-scenario/` gain an FPS label on a Canvas, `setParent`, a lighting note and the `Resources.load(Type, path)` order; it also points to the WebEngineTS-Agent tools (`scenario_build`, `scenario_run`, `inspect`) for building and checking a scenario, and notes how to read UI text at runtime. A first UI scenario written from the docs alone showed the gaps, now filled: a Button recipe (`Button` paints its own rect and caption; `transition` defaults to `None`, so `targetGraphic` does nothing), separate horizontal and vertical text alignment (and a `unity-map.md` row for `TextAnchor.MiddleCenter`), the anchor/pivot rule with a bottom-centre example, a keyboard example (Space also clicks a focused button), `material.color` returning a copy (assign, do not mutate), the `createSphere` default radius (0.5; `createCube`'s doc comment had been detached), and a note that the AI tools cannot inject input yet.

### Fixed

- **`Input.getAxis` works (G10).** `Input._updateAxes` was never called, so `getAxis("Horizontal" | "Vertical")` always returned 0; the loop now smooths the axes every frame from held keys, and `Application.dispose` zeroes them.

- **`RuntimeBridge.scenario()` now shows `_private` fields of the scenario behaviour** (a scenario that keeps all its state in `_fields` returned `{}`); only the fields a bare engine behaviour carries stay hidden. Nested objects still hide `_` keys.

- **Security: `__webengine_bridge__` can no longer be shadowed, deleted or redefined by scenario code** (non-configurable once published), and `Debug.capture._reset()` is no longer on the object a scenario can reach. Scenario scripts now carry a `//# sourceURL` with their ZIP path, so `Debug` stacks and `RuntimeBridge.logs` name the file instead of a `blob:` URL. Bridge v1 surface unchanged.

---

### Added

- **`Debug` and host-only log capture.** `Debug.log/warn/error/assert` are plain `console`; `Debug.capture` (`allowHost`, `start`, `stop`, `read(sinceSeq)`) keeps a ring of what a scenario prints or throws, tagged with frame, time and level. It is off by default and refused until the host opens the host lock before the scenario loads; `Scenario.run()` freezes the lock before importing any scenario script, so scenario code can never turn capture on.

- **`RuntimeBridge`: a read-only window for drivers (`globalThis.__webengine_bridge__`, version 1).** A host calls `RuntimeBridge.enable()` before loading a scenario; the object then offers `tree({depth, limit})`, `get(id)`, `logs(sinceSeq)`, `capture(type)`, `memory()`, `types()` and `build()`, each answering `{ ok: true, value } | { ok: false, code, message }` (`no-app`, `not-found`, `no-frame`, `locked`, `error`) and never throwing. Objects are addressed by hierarchy path (`Root/Child[2]`). Nothing is writable. The sandboxed player freezes the lock first thing and never exposes the bridge. Types `WebEngineBridgeV1`, `R`, `TreeNode` and `LogEntry` are exported. Pinned by `tests/RuntimeBridge.test.ts`.

- **A camera can render into a texture (Unity's `RenderTexture`).** `new RenderTexture(width, height, depth = 24, format = RenderTextureFormat.Default)`,
  `Camera.targetTexture`, `Camera.render()` and `Texture2D.readPixels()`. A target is a camera's destination instead
  of the canvas — a mirror, a security monitor, a camera preview, a picture-in-picture view — and showing what it
  drew is `material.mainTexture = target` on a quad in front of another camera. The GPU image is **lazy** (`create()`
  marks it wanted; a render into it allocates it, as in Unity) and its descriptor — width, height, depth, format,
  `antiAliasing` — is **immutable once created**: setting one then is refused with one `console.error`, and a resize
  is `release()`, set, `create()` (the contents do not survive it). Two formats ship: `ARGB32` (8-bit sRGB) and
  `ARGBHalf` (half-float linear, with a fallback and a warning on a device that cannot render to float);
  `Default`/`DefaultHDR` resolve to them and never survive as themselves. A target is **not an asset** and is not
  serialised with a scene. `RenderTexture.active` is the readback slot: `active = rt; tex.readPixels(new Rect(0, 0, w, h), 0, 0);
  tex.apply(); active = null;` copies its pixels into a canvas-backed `Texture2D`, rows top-down, which is the only
  way a target reaches the Canvas UI (a synchronous GPU -> CPU copy, for previews and thumbnails rather than per
  frame). `Camera.render()` draws a camera now, even a disabled one, in play and in edit mode. `MemoryReport` gains
  `renderer.renderTextures` (live created targets), and a target's bytes land in
  `estimatedRenderTargetVramBytes` rather than inflating the texture figures — art on the GPU keeps the number it
  had. **No measured number changes for content without a target**: the frame order with no target anywhere is the
  previous one, and a scene with no target renders byte-for-byte identically to `06aeaf5` (screenshot SHA256 pairs
  in `code-foundations/C6/notes.md`)."

### Added

- **Edit mode: a host can build a world in the editor without scripts running.** `Application.enterEditMode()`
  switches the engine into edit mode and `Application.enterPlayMode()` back out of it — both idempotent, both
  resetting the clock on a real switch. In edit mode an undecorated script runs **no** lifecycle step: not when
  it is added, not when a scene or prefab holding it is loaded, not when it is activated, not per frame.
  `awake`, `onEnable`, `start`, `update`, `lateUpdate` and `fixedUpdate` all wait for play mode; a script that
  woke in play keeps its normal transitions, so a later destroy still pairs every `onEnable` with its
  `onDisable`.

- **`@ExecuteAlways()` / `@ExecuteInEditMode()` opt a class into running in edit mode** — Unity's two
  attributes, which differ only in whether `update` runs while the editor is idle, so they behave alike here and
  the choice costs an author nothing. `awake`, `onEnable`, `start`, `update` and `lateUpdate` run in edit mode;
  `fixedUpdate` never does, because physics does not step in Unity's edit mode either. The opt-in belongs to
  the class itself and is never inherited, exactly as Unity's attributes are not. `CinemachineBrain` and
  `CinemachineVirtualCamera` are marked, so a virtual camera frames the live camera in the editor too.

- **`Application.updateEditMode(deltaTime)` runs one edit-mode frame.** The clock advances, the opted-in
  scripts update, the layout passes relayout and the LOD groups and line renderers refresh — nothing else, on
  Unity's "on change" model where the editor decides when a frame happens. Rendering, input, physics,
  animation, particles, audio, tweens and the event system are left to the host. The delta is clamped to
  `[0, EngineSettings.Time.MAX_DELTA_TIME]`, a non-finite value being `0`, and calling it in play mode throws.

- **Entering play mode wakes the live world in load order.** The wake pass runs one scene after another, each
  tree depth first, each object's components in list order — the order a fresh load of the same JSON produces
  — so a host that switches in place gets the same callback sequence as one that reloads. `Scenario.run()`
  refuses to start in edit mode ("Call `Application.enterPlayMode()` first"), because a scenario is a
  play-mode world.

### Changed

- **Every pre-linked scenario script is imported and available at `awake` time, and a broken script is reported once with its path.** `Scenario.run()` now imports every script the scenario carries — the entry first, the rest in sorted path order, each module once — before calling the entry's `awake()`, so a component whose script nobody statically imports (the shape every Library add produces) resolves on the platform instead of becoming a `MissingComponent`. A non-entry script that throws at evaluation is caught and reported once as `[Scenario] Script "<path>" failed to load: <message>`, and the scenario still runs; its components stay `MissingComponent`. Scenarios that ship an unused broken script now surface that `console.error` where they used to say nothing. Pinned by `tests/ScenarioScriptRegistration.test.ts` and `tests/ScenarioScriptRegistrationParity.test.ts`.

- **A camera that renders into a target selects its own LOD level.** Every target camera used to be drawn with the
  level `LODGroup._updateAll()` had picked for `Camera.main`, because selection runs once per frame before the render
  pass and was never revisited per camera. A target camera now measures the group against its own position and field
  of view for its own draw — a monitor beside the group shows the near level while the screen camera, far away, still
  shows the far one — and the previous selection is put back immediately afterwards, so the frame still ends on the
  screen camera's level. The level's renderers are switched for that draw only, and `recalculate()` and the
  once-per-frame `_updateAll()` are unchanged, so **no measured number changes for content without a target camera**,
  which selects exactly as before. Content with a `LODGroup` and a `targetTexture` draws other levels into the target,
  and therefore other triangle counts. Pinned by `tests/LODGroupTargetCamera.test.ts`.

- **`Camera.cullingMask` is honoured — renderers only, and lights never.** Every render of a camera, on the
  screen path and into a `targetTexture`, skips exactly the renderers whose `1 << gameObject.layer` bit is not
  in the mask (Unity's rule); layer and mask are read at render time, so changing either between frames shows
  in the next one, with no new API and no setter on `GameObject.layer`. A renderer a camera culls is invisible
  for that camera's render only — it is restored immediately after it — so it also casts no shadow in that
  render, and it keeps drawing for every other camera. Lights, transforms and cameras are never culled: a
  `cullingMask = 0` leaves a fully black frame, not an unlit one. The default mask (`0xFFFFFFFF`) is the same
  draw set as before for every camera, **and no measured number changes for content that does not set a mask**:
  the mask is applied as per-render visibility of the renderers' own objects, not as three.js `Layers`, so no
  three-state write happens at all. Content that sets a mask draws differently and with fewer draw calls.

- **`estimatedRenderTargetVramBytes` now counts the cube render target of an equirectangular skybox (E-V4a).**
  A skybox built with `Cubemap.fromEquirectangular` makes three.js allocate a cube target for the background — six
  H×H RGBA faces, with a full mip chain when the source generates mipmaps — and keep it cached between passes. The
  report's render-target figure used to call that zero (2 GiB for the 8192×4096 panorama of Benchscene3). The term is
  tied to `RenderSettings.skybox`, so a cubemap that is not the skybox, a six-face cubemap, a compressed (KTX2)
  panorama's flat target and a disposed or destroyed cubemap each count what the GPU actually holds; the panorama
  itself is still counted exactly once, in `estimatedTextureVramBytes`, and is not moved. **The measured number
  changes for content with an equirectangular skybox — compare only within one build.**

- **`RenderBackend.renderScene(scene, camera, target?)` takes a render target, and the interface gains `readPixels(target, x, y, w, h, out)`.**
  A custom backend must implement `readPixels` (answer `false` when it cannot); `target` is optional and the screen
  path is unchanged. The typed material slots that a target can be sampled through — `UnlitMaterial.mainTexture`,
  `StandardMaterial.albedoTexture`, `emissionTexture` — now accept `Texture2D | RenderTexture | null`; the data
  slots (normal, metallic, occlusion, height) stay `Texture2D`, so the type system keeps a target out of them.
  **Not in this release, and each a follow-up row:** multi-camera screen stacking, per-camera
  post-processing, a `RenderTexture` asset with a serialised `Camera.targetTexture`, live
  targets in the Canvas UI, and async/HDR readback.

- **`MeshFilter.sharedMesh` is an alias of the instance after `mesh` is read (Unity parity, M0.2hr4).** Reading
  `filter.mesh` still makes the filter's own copy, but that copy now *becomes* the filter's shared mesh instead of
  living beside it — so batching (`StaticBatchingUtility.combine`), saving and `Instantiate`, which all read
  `sharedMesh`, see the edit rather than the untouched original. Assigning `filter.sharedMesh = someMesh` disowns
  the instance (the M0.2hr1 contract is unchanged); the next `mesh` read clones again.

- **`Instantiate` shares meshes by identity, including primitives (M0.2hr4).** A copy's MeshFilter holds the *same*
  `Mesh` object as the original — an edited instance keeps its edit, an untouched primitive stays one shared mesh
  instead of being rebuilt from its recipe per copy. The identity table lives only inside the `Instantiate` call;
  it is never written to scene or prefab files.

- **An edited primitive saves empty with a warning instead of as its unedited recipe (M0.2hr4).** A mesh built by
  a `create*` factory and then edited has no recipe any more (`mesh.primitive` reads `null`); saving it used to
  store the factory's original recipe, silently losing the edit. It now saves empty and warns once per mesh:
  keep the edit in code (rebuild it on `Awake`) or ship the mesh as an asset. Untouched primitives still save by
  recipe, bound assets still save by reference.

- **A shared mesh instance is freed only when its last MeshFilter lets go (M0.2hr4).** The instance made by the
  `mesh` getter is use-counted across the filters that hold it; destroying or swapping one filter no longer frees
  a mesh another filter still draws. When the last use is released the instance is destroyed (deferred, like
  every destroy); a mesh assigned through `sharedMesh` is never auto-freed.

- **Static `Application.isPlaying` now means what Unity's means: `!isEditMode`.** It answers "is this a play-mode
  world", not "is an `Application` loop running" — the latter is the instance flag of the same name, which the
  loop still uses. Both are documented and cross-reference each other. No consumer in the engine, its tests or
  the editor reads the static one.

### Fixed

- **One broken component no longer aborts a scene (ENGINE-GAPS G9).** `SceneSerializer.serializeScene` writes a component whose field throws without that field and marks the component with `error`; `deserializeScene` turns a component whose constructor, init or field assignment throws into a logged error and, for a constructor, a `MissingComponent` that keeps the saved data, so the rest of the scene loads. Pinned by `tests/G9ComponentIsolation.test.ts`.

- **`Camera.render()` draws a mesh edited in the same frame.** Since a mesh data write became deferred — it only
  marks its renderer dirty — an on-demand render synced transforms but never flushed, so it handed the backend the
  geometry of the previous frame: the editor's Scene view and a `Camera.render()` preview in the same frame as an
  edit both drew the old mesh, a regression introduced inside this release. Every draw now flushes pending rebuilds
  first, with exactly one rebuild per edit and none without one, and `Application.dispose()` clears the pending set
  beside the other module resets, so a write made after the last flush no longer holds its scene alive. Pinned by
  `tests/OnDemandRenderMeshFlush.test.ts`.

- **A MeshRenderer draws whatever mesh its MeshFilter holds, whenever it arrives.** Assigning `filter.mesh = m` now stores the reference and draws it (Unity's setter semantics — the clone happens on the first *read*, not on assignment); a mesh assigned after the renderer was added, or while the GameObject was inactive, draws as soon as it is there — the Kepler swept-area sectors, built exactly that way, are visible again. Edits through `filter.mesh` reach the screen without any manual `updateMesh()` call, setting either mesh property to `null` undraws, and replacing a mesh destroys the instance the filter owned instead of leaking it. Shared meshes are never destroyed by a swap, and assigning the filter's own instance back — `filter.mesh = filter.mesh` or `filter.sharedMesh = filter.mesh` — keeps it alive instead of destroying the mesh being stored (M0.2hr1). Pinned by `tests/MeshFilterMesh.test.ts`.

- **Destroying a MeshFilter undraws immediately, a replacement filter is found, and bounds changes reach the renderer (M0.2hr2).** Destroying or removing the filter used to leave the renderer drawing the last geometry until the renderer died; it now undraws at once (`MeshFilter.onDestroy` notifies the renderer after nulling its meshes) and the next sync re-finds a replacement filter on the same GameObject (`updateMesh()` re-finds when the cached filter is destroyed, not only `null`). `mesh.bounds = ...` and `mesh.recalculateBounds()` (both exits, including the empty-mesh one) now notify observers through a notify-only path — no `_needsUpdate`, so no geometry rebuild — and the renderer copies the new bounds into `localBounds`/`bounds`. Known limitation (Unity parity): the `bounds` getter returns a live reference; in-place mutation of it notifies nothing — call `recalculateBounds()` or re-assign `mesh.bounds`. Pinned by `tests/MeshFilterMesh.test.ts`.

- **Edits through the `mesh` getter survive batching, `Instantiate` and prefab snapshots (M0.2hr4).** The getter's
  instance used to be invisible to everything that reads `sharedMesh`: `StaticBatchingUtility.combine` baked the
  unedited original (an edit at x=5 combined as x=0.5), `Instantiate` rebuilt a fresh mesh from the original's
  recipe, and a prefab snapshot stored the unedited recipe. All three now carry the edited instance — batching
  bakes the edited vertices, the copy draws the same edited mesh object, and the snapshot keeps the edit for the
  lifetime of the objects. Pinned by `tests/StaticBatching.test.ts`, `tests/InstantiateGameObject.test.ts`,
  `tests/Serialization.test.ts` and `tests/MeshRecipeStale.test.ts`.

- **Switching modes from inside a callback cannot leave a silent half-woken world.** A script's `awake` may call `enterEditMode()` during the wake pass, and an opted-in script's `update` may call `enterPlayMode()` during an edit frame; both now stop where they are and say so with a warning rather than continuing to drive a world that is no longer in the mode the host asked for. A timed destroy during an edit frame also counts down with `Time.deltaTime`, so a `timeScale` below 1 slows it as it does in play. Pinned by `tests/EditModeCompat.test.ts`.

- **A disabled component stays disabled through save/load, `Instantiate` and prefabs (SER1).** Every
  `Behaviour` — scripts, renderers, colliders, lights, Cinemachine bodies — now saves its `enabled` state with
  the scene and restores it before `awake` runs, so a switched-off component no longer comes back on after a
  reload or a copy, and a prefab whose component is disabled gives disabled instances. Switching one on
  records an ordinary `enabled` override that survives a link-mode save and load. A script loaded disabled
  gets `awake` once and `onEnable` never, as in Unity; switching it on later enables it normally. Old files
  without the key load enabled and produce no new prefab overrides. The inspector field list is unchanged —
  the field is hidden from it. Pinned by `tests/BehaviourEnabledSerialization.test.ts` and
  `tests/PrefabEnabledOverride.test.ts`.

- **Reading a render target now respects the source rectangle, the GL row origin and on-demand renders (C6r9).** `Texture2D.readPixels(source, destX, destY)` had been asking the backend for the *destination* corner, so a sub-rectangle read the wrong pixels: the backend now receives the clipped source origin (a negative destination advances it by the clipped amount) and only the write position uses `destX`/`destY`. `WebGLRenderBackend.readPixels` asks three.js for the bottom-up GL row `target.height - y - height` while still returning rows top-first, so a sub-rectangle lands the same way round as a full-target read. `Camera.render()` flushes dirty transforms and world matrices before drawing, so an object moved since the last frame is seen at its new position. Frames captured without a target are unchanged. Pinned by `tests/RenderTextureReadSource.test.ts`, `tests/WebGLReadPixelsRows.test.ts` and `tests/CameraRenderFlush.test.ts`.

---

## [0.3.0] - 2026-11-12

A small release on top of 0.2.0: one addition the editor's script reload needs, and one fix for
hosts that run several scenarios in one page. File formats are unchanged — reads scene and prefab
versions 1 and 2, writes version 1 unless a file holds a prefab link — and nothing here changes
rendered output, so benchmark results taken on 0.2.0 stay comparable.

### Added

- **`TypeRegistry.replace(typeName, ctor, meta)` swaps the class a name resolves to.** A script
  reload registers a new constructor under the same `typeName`, and `register` refuses that on
  purpose — a silent collision would load the wrong component. `replace` is the explicit swap:
  the name resolves to the new class from then on, so a scene deserialized after it instantiates
  the new class with the old file's field values, while the previous class's metadata is kept so
  instances still alive under it keep serializing. Re-creating those live instances from their
  fields is the host's step. `replace` throws when nothing is registered under the name or when
  `meta.typeName` names something else — both are caller errors, not collisions. `register`'s
  collision guard is unchanged and its message now points at `replace`. Pinned by
  `tests/TypeRegistryReplace.test.ts`.

### Fixed

- **A paused or slowed scenario no longer leaks its `timeScale` into the next one in the same
  page.** `Time` is static state and `Time._reset()` had no caller, so a host that reuses one
  realm (dispose, then open another scenario) started the next one frozen at `timeScale = 0` or
  running slowed. `Application.dispose()` now resets `Time` — scale, clocks, deltas, frame count, and
  `fixedDeltaTime`/`maximumDeltaTime` back to the engine defaults — beside the other module resets (audio, pending destroys, texture releases). A host that runs
  every scenario in a fresh frame, as the virtual-lab player does, was never affected. Closes
  gap G5. Pinned by `tests/TimeResetOnDispose.test.ts`.
- **Physics state no longer outlives a scenario in a reused realm (G5a).** `Physics._reset()` had no production caller, so a host that reuses one page realm started the next scenario on the old world: a changed `Physics.gravity`, `defaultFriction`/`defaultBounciness`, colliders left registered and stale collision pairs all carried over. `Application.dispose()` now calls `Physics._reset()` after the scenario unload and the loop stop, dropping the collider registrations, the collision pairs and the physics world — the next access recreates it with the defaults. A host that runs every scenario in a fresh frame, as the virtual-lab player does, was never affected. Pinned by `tests/PhysicsResetOnDispose.test.ts`.

---

## [0.2.0] - 2026-11-11

First release. Reads scene and prefab format versions 1 and 2 and refuses anything else;
writes version 1 unless a file holds a prefab link.

### Added

- **Materials, physic materials and prefabs can be files of their own.**
  `SceneSerializer.serializeAsset` / `deserializeAsset` write and read an asset as a file
  (`{format: "WebEngineTS.asset", type, fields}`), and `SceneSerializer.assetReferences` lists the
  ids a scene, prefab or asset file needs loaded before its synchronous rebuild. The `Resources`
  decoders cover `.mat.json` (StandardMaterial / UnlitMaterial, read as `Material`) and
  `.physmat.json`; loading a prefab file loads the prefabs nested inside it, and waits for one
  another load is still reading. An asset written into a file no longer exists only inside the
  scene that used it, so two scenes can share a look and an edit reaches both.

- **`AnimationCurve`, `Gradient` and `ParticleBurst` are serializable field types.** A
  `ParticleSystem` used to save half a renderer — its numbers came back and its shape over
  lifetime did not. All three are stored by value rather than by reference, because all three are
  authored in place; keyframes keep their tangents and weights, not only time and value, so a
  restored curve evaluates the same.

- **Components inside a prefab have ids of their own** (decision Q2 / D-16, scoped like node ids).
  A component used to be addressed by (node, type, occurrence): removing the first of two
  same-type components silently moved every override, removal and `ComponentRef` aimed at the
  second onto the wrong one. A component inside a prefab tree, a link-mode instance interior or a
  prefab file now carries `SerializedComponent.id`, minted like a node id in the same passes and
  kept on the live component; `ComponentRef` JSON gains `cid` and `PrefabOverride` /
  `PrefabRemovedComponent` gain `componentId`, always beside the readable `component` +
  `componentIndex` / `index` a file from before them reads by. A reader resolves the id when it
  resolves on that node, and one that names nothing — a component the file removed after the
  reference was written — reads as null, never as the component that took its place. The scope is
  deliberately the node-id scope: a plain scene gains nothing and saves byte for byte as it did,
  and an id never makes a file version 2 by itself. A file read before ids derives the same
  `~c:` ids on every load; written, they are minted once, so its file and every link to it agree.
  The design doc the card cites was deleted by the owner; the reasoning lives in
  `planning/code-foundations/A5/research.md`, and the format, with the writer's own output,
  in `code-foundations/A5/format.md`. Pinned by `tests/ComponentIds.test.ts`,
  `tests/ComponentIdsFormat.test.ts`, `tests/ComponentIdsLegacy.test.ts` and
  `tests/PrefabComponentIds.test.ts`.

- **One-per-object can be read from outside the engine.** `Component.allowsMultiple` (read on the
  class) says whether a type may be held more than once by a GameObject — `false` for
  `RectTransform` and `Transform`, `true` for everything else, inherited by subclasses — and
  `GameObject.hasComponent(type)` says whether this object already holds one. `getComponent` alone
  cannot answer the first half of that: the `Transform` is never in the component list (it is part
  of the object), so `hasComponent(Transform)` is `true` for every live object, and
  `hasComponent(RectTransform)` on an object whose graphic added one is `true`. It answers exactly
  what `addComponent` would do: a component destroyed with `destroy` still occupies its slot until
  the frame ends, as adding a second one would be refused. The rule itself predates this — since
  M0.2b `addComponent` on an object that already holds a one-per-object type adds nothing and warns
  — but it lived behind the `@internal` `Component._allowMultiple`, so a host UI could not tell
  which components of a menu were still addable. The editor's Add Component menu now greys out the
  ones the object holds, and refuses the click. New public surface only; nothing that compiles today
  changes behaviour, and `addComponent`'s warnings, refusal and returned component are unchanged.
  Pinned by `tests/OnePerObjectRead.test.ts`.

- **A scenario manifest's `entryScene` is read.** The field existed in the type and nothing used it. When the manifest
  (ZIP `manifest.json`, or `entryScene` in a streaming `scenario.json`) names a scene, `Scenario.run()` builds it right after the
  entry point's `awake()` returns: the file is read from the archive (path relative to `assets/`, `assets/` prefix accepted),
  the files it refers to (prefabs, materials, physic materials, textures, models) are loaded through `Resources` first, and
  `SceneSerializer.deserializeScene` builds it into the scenario's scene, so a scene that uses prefab or material files comes
  out complete. A missing scene file or a format version this build does not read fails the run (and unloads it) before
  anything is built. Archives without `entryScene` behave exactly as before. **A scenario that sets `entryScene` must not also
  deserialize the same scene by hand**, or the world is built twice. New public helper `AssetFiles.loadReferencesOf(json, path)`
  loads what a parsed scene or prefab refers to. Pinned by `tests/ScenarioEntryScene.test.ts`.

- **The host page can take a still image of the running scenario.** `PlayerHost.capture(options?)` resolves with a
  PNG `Blob` (or JPEG with `{ type: "image/jpeg", quality }`), scaled down to `maxWidth` (default 1920, at most 4096,
  aspect kept, never upscaled). It works while the scenario is **paused**, which is how a frame is chosen: the player
  renders the scene once on demand and copies it in the same task, so the picture is the real last frame, not a blank
  drawing buffer, and normal rendering pays nothing (no `preserveDrawingBuffer`). The 2D UI canvases are composited
  over the 3D view. It rejects when no scenario is running, after `dispose()`, while another capture is in flight, when
  the player answers nothing within 10 s, when the player reports a failure, and when the reply is unusable. The image
  is data from the untrusted frame: the host caps it at 20 MB, checks the PNG/JPEG signature against the requested
  type, re-wraps it with that MIME and never decodes it. The engine side is the new public
  `Application.captureFrame(options?)` (`CaptureFrameOptions` is exported). **Additive: protocol version stays 1.**
  New messages `capture` (host to player) and `capture` / `capture-failed` (player to host); the player's `hello`
  gains `features: ["capture"]`, and a host rejects `capture()` at once, with a clear error, when the player did not
  list it (a player built before this change would drop the message and let it time out). An older host with a newer
  player just never asks. Deploy `player.html`/`player.js` and `player-host` from the same engine version to use it.
  No change to `player.nginx.conf`, the sandbox tokens or the CSP.

- **A scenario can report a result, and the host page receives it from the sandboxed player.**
  `ScenarioBehaviour.reportResult({ score, completed? })` (protected) sends a score in 0..1 to the
  host: out-of-range scores are clamped, a non-finite one is dropped, a report before `start()` or
  after the scenario is destroyed is ignored, and a repeat of the previous report is not re-sent.
  `Scenario.onResult` is the engine-side hook a host installs; the player installs it and forwards
  a new protocol-v1 message `{ v: 1, type: "result", score, completed }`, which `PlayerHost` parses
  like every other player message (never cast) and delivers to the new
  `callbacks.onResult({ score, completed })`. The manifest gains an optional `graded?: boolean`
  (a hint for the host; the loader passes it through and the engine never reads it).
  `IScenarioResult` and `PlayerResult` are exported. Additive: protocol version stays 1.

- **Prefab instances know their prefab, and keep knowing it through a save.**
  `GameObject.isPrefabInstance`, `prefabSource` and `prefabNodeId` say whether an object is the
  root of a prefab instance, which prefab, and which node of it each object is;
  `unpackPrefab(completely)` cuts the link, and refuses a prefab nested inside another instance,
  naming the instance to unpack instead. Every node of a prefab now has an id, so an instance is
  compared with its prefab node by node: `Prefab.getOverrides` no longer misreads a removed
  sibling as edits to the next one, and `Prefab.getChanges` reports added and removed
  children and components alongside the values (`PrefabChanges` and its parts are exported).
  An object that has no ids — one saved or copied before they existed, or the object a prefab
  was made from without `connect` — is still compared with the prefab by position, as before.
  `Prefab.instantiate`, `instantiateWithOverrides` and `revert` return instances; `revert` puts
  the fresh one in the old one's place (see *Changed*). An instance keeps its link through undo,
  Play restore, copy and paste and `EngineObject.Instantiate` — provided its prefab has an asset
  id (it was saved, or loaded through `Resources` or `AssetDatabase`). A prefab made in code and
  never given one has nothing to be named by, so its instances are copied and saved as plain
  trees and the copy is not an instance. A copy of an object from *inside*
  an instance is a plain object, as a duplicate of one is in Unity. A prefab made from an object
  that holds another prefab's instance keeps it as a link, so it follows that prefab.
  **Saved files gain two optional keys**: `id` on the
  nodes of a prefab and of an instance, and `prefab: { guid }` on an instance root. A scene with
  no prefab instance in it is written byte for byte as before — apart from the defects fixed
  below, which change what a scene that hit them writes — and a reader that predates the keys
  ignores them. A prefab file written before ids existed is given ids derived from node
  positions, the same ones on every load.
- **Scenes can save prefab instances as links, and prefab files always do** (see *Changed*):
  `SceneSerializer.serializeScene(scene, { prefabs: "link" })` (and `serializeGameObject`) writes
  an instance as its prefab plus what differs — values, added and removed children and
  components — so an edit to the prefab reaches every scene that uses it on its next load, while
  each instance keeps its own changes. The instance's name, position and rotation always stay its
  own; its scale and active state follow the prefab unless overridden. A reference counts its
  path from the instance it is written in, or says how many instances out it counts from
  (`scope`). Reading such a file needs the prefabs loaded first:
  `SceneSerializer.assetReferences` lists them, and loading a prefab file through `Resources`
  loads the prefabs nested inside it, without hanging on two that contain each other — and
  waits for one that another load is still reading. An
  instance whose prefab is not loaded becomes a **placeholder** that keeps its link and is saved
  back exactly as it was read, with a warning; load the prefab and open the scene again to
  rebuild it. A reference from the rest of the scene into a placeholder, or to one of its
  components, has nothing to find: it is null, a warning names its holder and field, and it is
  lost if the scene is saved before the prefab is loaded. Changes that address something the
  prefab no longer has are kept (`unused`) and apply again if it comes back. A child the instance
  added is placed after the prefab child it follows (`PrefabAddedChild.after`, `null` for first),
  so a child the prefab gains in front neither moves it in among the prefab's own nor changes
  what a save writes. When that child is gone it goes after the nearest earlier one the instance
  still has (first, if none) — or last, if the prefab no longer has it. A file with an `index`
  and no `after` is placed by its index, as before. An instance that reordered or reparented its prefab's own objects is
  saved in full, with a warning — inside an instance that is itself saved as a link, as an object
  its changes add in full. A linked instance does not copy its prefab's inline materials into the
  scene. The default stays `"expand"`, which writes every instance in full.
  **A file holding a link, or a reference that names a prefab node by id, is written as
  `version: 2`; the engine refuses any version above 2.** Every engine that will read such files
  — including any that runs exported scenarios — has to be on a build that reads version 2 before
  anything writes them.
- **A change inside a prefab nested in another is recorded one field at a time.** An override
  is addressed through the nesting — `PrefabOverride.node` may be `"outer/inner"`, the nested
  instance's id and then the node's id in the nested prefab — and is folded into the nested
  instance's own link when it is applied. So when the outer prefab later edits a *different* field
  of the same nested instance, the edit reaches every instance of it, and an edit to a child or
  component the outer prefab itself added to the nested instance, or its removal, is kept as well.
  Before, an instance that touched anything inside a nested prefab stored that prefab's whole
  link and stopped following all of it; files written that way are still read.
  `Prefab.getChanges` finds the nested prefabs' trees itself; where a nested prefab is not
  loaded it compares the two links' changes instead, so a scene opened while a nested prefab is
  missing saves its changes back one field at a time, as they were read. A change that no longer applies inside a nested instance stays one field too, and
  applies again if the nested prefab gets its object back. An outer prefab made while its nested
  prefab was not loaded holds the nested instance in full; once that prefab is loaded, an
  untouched instance of the outer one has no changes, and a change inside the nested instance is
  one field, applied to the outer prefab's copy.
- **What an editor's prefab workflow calls.** `GameObject.prefabInstanceRoot` and
  `outermostPrefabInstanceRoot` find the instance an object belongs to, crossing nested prefabs
  for the outermost (the one a Hierarchy marks and the only one that can be unpacked);
  `isPrefabAssetMissing` says an instance's prefab is not loaded. `Prefab.getChanges(instance)`
  lists what an instance changed — values, added and removed children and components — as a
  link save records it, addressed by node ids that `prefabNodeId` maps back to live objects.
  `Prefab.applyInstance` writes an instance into its prefab (or into a variant's changes),
  keeping the prefab root's own name, position and rotation, and refuses an instance that holds
  the prefab itself. `Prefab.revertOverride` undoes one change in place, so untouched objects
  keep their identity and references to them stay valid; a removed child or component it
  builds again is what the instance's references point at again, wherever its prefabs say so
  and the reference still holds the removed object — and so is what any reference elsewhere in
  the scene that still held it points at, found by node id (a component only when it is the one
  of its type there; otherwise the reference is left empty, with a warning). A reference set to
  `null` is never re-pointed, since it may be the scene's own change — so **a reference to a
  removed object that was saved and reloaded in between stays null**. A nested instance whose
  children were reordered is reported as removed and added again under one id; reverting either
  half reverts both, and builds the nested instance once, as a link — reverting one half used to
  leave two live copies under one id, or none. `Prefab.revert` keeps every reference from elsewhere in the scene into
  the instance — from its twin in the same outer prefab, the instance around it, or a plain scene
  object — pointing at the object that takes its place, as Unity's revert keeps identity; one
  whose object the revert takes away is left empty, with a warning naming the holder and field.
  An object the scene added is never taken for the prefab's object that now stands at its place,
  and a component on an object that had fewer of its type than the prefab gives it is left empty
  too, since which of them it was cannot be told until components have ids of their own.
  `Prefab.removeUnusedOverrides` drops what no longer applies. `Prefab.fromGameObject(go, name, { connect: true })` makes `go` an
  instance of the prefab made from it, as Unity's Save As Prefab Asset And Connect does. Asked
  of a prefab nested inside another instance, each of these works against that prefab as the
  prefabs around it change it, as Unity does: `getChanges` lists what the scene changed on it,
  `applyInstance` writes only that into its prefab (not what the outer prefab sets on it), and
  `revert` and `revertOverride` go back to what the outer prefab sets. Whatever the instance —
  nested or not, of a prefab or of a variant — `applyInstance` writes no reference out of it: a
  changed value that points out leaves the prefab's own, and one on a child or component the
  scene added is applied as null.
- **A prefab variant keeps its base when it is saved.** `Prefab.toJSON()` writes a variant whose
  base has an id as `{ name, version: 2, base, changes }`, and `Prefab.fromJSON` reads it back as
  a variant that follows later edits to its base; loading it through `Resources` loads the base
  first. Instantiating a variant whose base is not loaded throws an error naming the base, and a
  scene instance of one becomes a placeholder. `Prefab.createVariant` also accepts
  `PrefabChanges`, so a variant can add and remove children and components, and
  `Prefab.variantChanges` returns them. A variant whose base has no id is flattened, as before.
- **`Texture.flipVertically`** — states whether an image is flipped as it is uploaded. Two
  conventions meet in the engine: the image path uploads `flipY = true` (V=0 at the bottom, as
  Unity and the engine's own primitives expect), while glTF uploads `false` and a KTX2 texture is
  always `false` because block-compressed data cannot be flipped at all. So a separately-loaded
  map on a glTF-imported mesh samples upside down, and the same asset shipped as `.ktx2` does
  not — the file format changes the picture. Content can now say which orientation it wants
  instead of reaching past the API into the Three.js texture. Unifying the engine on one
  convention is planned separately: `design/unity-coordinates-plan.md`.
- **`Cubemap.fromEquirectangular` accepts a `Texture2D`**, not only a URL. This is the only way
  to build a skybox from a format the browser cannot decode — KTX2 above all: load the panorama
  through `Resources`, which honours `preferExtension` and transcodes, and hand the result over.
  A borrowed texture is not copied and not modified; the cubemap shares its GPU upload and holds
  a second handle differing only in mapping.
- **`Transform.dirtyTransformsEnabled`** — a read-only accessor for the dirty-transform batching
  switch, so a host that toggles it per run can record what the engine holds instead of what it
  asked for.
- **`MemoryProfiler.diagnosticsAllowed`** — a host-level policy that scenario code cannot get
  past. While it is `false`, `showOverlay`, `toggleOverlay` and `enableToggle` do nothing and an
  overlay already on screen is taken down. `snapshot()` still works: it puts nothing on screen.
- **`MemoryReport.renderer.textureFormats`** — live textures tallied by the GPU format they
  actually ended up in, e.g. `{ BC7: 3, ETC2: 8, RGBA8: 1 }`. Answers "did KTX2 transcode, and to
  what?" directly; a KTX2 asset reading `RGBA8` did not transcode.
- **`MemoryReport.renderer.liveTextures`** — how many engine texture objects the VRAM estimate
  covers, next to `textures`, which counts GPU uploads. The two always described different sets;
  only one had a number, so "retaining more textures" and "estimating the same ones differently"
  could not be told apart.

- **The engine says which file versions it reads.** `SceneSerializer.readableVersions` (frozen
  `[1, 2]`), `SceneSerializer.versionOf(json)` — the version a file states: `1` when absent, a
  whole number of 1 or more when present, `null` for anything else (`"2"`, `0`, `null`, `1.5`,
  `-1`, or a value that is not an object) — and `SceneSerializer.canRead(json)`. Every refusal
  throws the new `UnsupportedFormatError`, exported by name and on the default namespace, with
  `version` (what the file stated), `readable` (what the reader reads) and `what` (`"scene"`,
  `"prefab"`, `"gameObject"`, `"material"` or `"physicMaterial"`, the exported `FormatKind`), so
  a host can word the message itself instead of parsing a string. A host that wants to know
  before it hands a file over (an editor deciding whether to offer to open it) asks `canRead`.
  Material and physic material files are read as version 1 only; their writers state
  `version: 1` as before and are unchanged.

- **A sandboxed player for scenario code, shipped with the engine.** `dist/player/` holds
  `player.html`, `player.js` and `player.nginx.conf`: a page that runs a scenario in an `<iframe sandbox>`
  document on an opaque origin, so the scenario's own scripts cannot reach the host page's storage,
  tokens, DOM or `top`. A host serves the three files under one path (`player.nginx.conf` carries every
  header the page must have: the CSP, `sandbox`, `frame-ancestors 'self'` and `Access-Control-Allow-Origin: *`,
  which the frame needs to read the engine bundle and transcoder from `Origin: null`), and keeps its
  own page free of an import map and of `blob:` in `script-src`. The page refuses to start when it is
  opened top-level or on a non-opaque origin, loads the engine by URL, and runs KTX2 inside the frame (with
  `'unsafe-eval'`, which only the frame's CSP grants). It resumes the `AudioContext` on the first key or
  pointer event inside the frame, because the engine never does. The measured CSP, the `sandbox`/`allow`
  tokens and the capabilities per browser are in `design/player-sandbox.md`.
- **`WebEngineTS/player-host`: the host side of that player, with no engine in it.** `import { PlayerHost,
  PLAYER_PROTOCOL_VERSION, type PlayerMessage, type PlayerMetrics } from "WebEngineTS/player-host"`.
  `new PlayerHost(container, { playerUrl, engineUrl, transcoderPath?, expectedOrigin?, callbacks? })` puts the
  frame in `container`, checks that the player reports origin `"null"` and protocol `v1` before it sends a
  byte, then talks over a private `MessageChannel`. `load({ kind: "blob" | "manifest", … }, { diag })`,
  `restart()` (always a fresh frame), `pause()`, `resume()`, `toggleDiagnostics()`, `measure(seconds)` and
  `dispose()`; progress, FPS, pause state, errors and context loss come back as callbacks. Everything the
  frame sends is parsed and capped (text 500 characters, numbers finite and in range). The handshake times
  out after 10 s and a load after 60 s, reset on each progress report. `npm run size` now also holds
  `player-host.js` and `player.js` to a size budget and fails if either contains engine code.
- **`Scenario.engineModuleUrl`: a scenario's bare `"WebEngineTS"` import can resolve to the running engine
  without an import map.** A static `string | null`, `null` by default; set it before a load and the
  scenario pre-linker rewrites every form of the bare specifier (`import x from`, `import * as`,
  `export … from`, `export * from`, side-effect `import "…"`, dynamic `import("…")`, single or double
  quotes) to that URL. Subpaths and lookalikes (`"WebEngineTS/x"`, `"WebEngineTSx"`) are left alone. The
  setter throws for anything but an absolute `http(s):` or `blob:` URL, and for quotes, backslashes,
  whitespace and `<`, `>` or backtick, because the URL is spliced into untrusted source. The rewrite
  is a token match, not a parser: a `from "WebEngineTS"` inside a string or a comment is rewritten too.
  With it unset the output is byte for byte what it was, so a host that keeps its import map is unaffected.
  The player sets it.
- **Space pauses and resumes inside the player.** With the scenario's frame focused, Space toggles
  pause and the player reports it, so a host's HUD follows without handling the key itself. It is ignored with
  a modifier held, in a text field, and for key repeats; the scenario's own `Input` still sees the key.
- **`npm run player-smoke`.** Runs a real scenario archive through the shipped files themselves
  (`player-host.js`, `dist/player/*`, served with the headers of `player.nginx.conf`) in Chromium, Firefox
  and WebKit: the player boots on an opaque origin, imports the real engine, runs a scenario whose
  script imports bare `"WebEngineTS"`, restarts into a new frame, and pauses once per Space press. `-- --spike`
  and `-- --dirty` run the capability table and the remove-one-directive checks `design/player-sandbox.md` was
  measured with. It borrows Playwright from virtual-lab's `e2e/` in either layout. WebKit's pointer lock and
  audio cannot be observed headless on Windows and need a manual Safari run.

### Changed

- **`Resources.getUrl` releases the decoded object nobody asked for (the engine half of G2).**
  Asking for a path by URL asks for its bytes — the host is handing them to something that decodes
  on its own, `Cubemap.fromEquirectangular` being the case that mattered. The streaming prefetch
  had already decoded the same file through its decoder and left it cached at reference count
  zero, so on the streamed path a 8192×4096 skybox stayed alive at 128 MB beside the cubemap
  built from its own bytes, while the ZIP path — which prefetches nothing — never held it
  (virtual-lab streaming e2e: 96.8 MB against 224.8 MB for the same 20 GPU textures).
  `getUrl` now releases every zero-reference cache entry for the path before handing out the URL;
  a texture the scenario actually loaded is untouched. Pinned by
  `tests/GetUrlReleasesUnused.test.ts`.

- **Meshes, materials and textures inside a model have ids.** A model placed in a scene saved a
  `MeshFilter` with no mesh and a material copy with no textures. Everything a glTF import makes
  is bound to an id inside the model's file — `file#local: mesh:<mesh>.<primitive>`,
  `material:<n>`, `texture:<n>`, from the glTF's own indices when the loader recorded them and
  numbered by discovery otherwise, never colliding — so a scene that uses the model refers to
  them and they are resolved on load. Written output for a scene using an imported model is
  unchanged for every model the loader named.

- **Six components a saved scene was dropping survive a round trip.** `AudioSource`,
  `AudioListener`, `ParticleSystem`, `InstancedMeshRenderer`, `Animation` and `Animator` carried
  no serialization metadata at all, so a save lost not their settings but the components
  themselves — a GameObject came back silent, without its particles, without its animation.

- **A scene's order is written, and read back.** `Transform` gets `getSiblingIndex`,
  `setSiblingIndex`, `setAsFirstSibling` and `setAsLastSibling` (roots included), `GameObject` gets
  `getAllComponents`, `getComponentIndex` and `setComponentIndex`. The saved file lists an
  object's children and components in that order and loads them back in it, so an editor can
  reorder and save without the change being lost.

- **The scene's environment is saved.** Fog, ambient colour and the sky were global state a save
  could not carry. `SerializedScene` gains `renderSettings`; the sky is stored as the id of its
  panorama and rebuilt through the new synchronous `Cubemap.fromTexture`, or picked up later by
  `resolvePendingAssets` when the texture is not loaded yet. Only the active scene applies its
  settings, and a file without the block leaves the current ones alone.

- **Cinemachine and post-processing are scene data.** Neither module had a `@Serializable`, so an
  editor could not add them to an object or keep their settings, and a scene using either lost it
  on the first save. The virtual camera, brain, orbital/fly/follow bodies and the aims are
  registered and their settings are fields; `follow` and `lookAt` are component references, and
  the effect volumes are too. `CinemachineOrbitalBody.orbitCenter` now starts as its own vector
  instead of the frozen shared `Vector3.zero`.

- **Unknown components and unknown nested values are kept.** A component whose type is not
  registered used to be skipped on load, and so deleted on the next save. It is now a
  `MissingComponent` holding the original type and fields, written back untouched, and it becomes
  the real component once the type exists; `MissingValue` does the same for a nested value, and
  references to either still resolve.

- **Exported types the prefab format is written with carry component ids.** `SerializedComponent`
  gains an optional `id`, `PrefabOverride` an optional `componentId` and `PrefabRemovedComponent`
  an optional `componentId`; all three are optional and additive — a consumer reading or writing
  them by hand keeps working, and the readable `component` + `componentIndex` / `index` fields are
  still written beside them in every file. Nothing that compiled before fails to.

- **A zero-delay `Destroy` takes effect before the frame renders, as in Unity.** Unity's rule:
  "Actual object destruction is always delayed until after the current Update loop, but always happens
  before rendering." The engine's zero-delay destroy rode a `queueMicrotask`, which inside the frame
  loop drains only after the *whole* frame body — after LateUpdate, after the render and after the UI
  canvas paint. The probe that found it recorded
  `["destroyer:update","victim:lateUpdate","loop:render","victim:onDestroy"]`: an object destroyed in
  `update` was still laid out, audio-synced, LOD-selected, hit-tested by the event system and **drawn**
  on the frame it died — a bullet that left the world still appeared on screen. A delayed
  `destroy(delay)` already died at the right phase (the sweep Application runs after LateUpdate), so
  the two disagreed about when "end of frame" is. A zero delay now reaches the same sweep with
  `remaining = 0`, so `onDisable`/`onDestroy` run after LateUpdate, before the drivers that read final
  state and before the render. With no loop running — a load's `awake`, a host's dispose, a test — the
  microtask fallback still delivers the end-of-frame destroy, and the sweep having already run makes
  it a no-op. A negative or non-finite delay is now treated as zero (it was already immediate).
  Pinned by `tests/DestroyBeforeRender.test.ts`.

- **`addComponent` holds one per object for `RectTransform` and `Transform` (Unity's
  `[DisallowMultipleComponent]`).** On an object that already has one, `addComponent(RectTransform)`
  (or `addComponent(Transform)`) adds and wakes nothing, logs a `console.warn` naming the object and
  the type, and **returns the component the object already has**. It used to make a second
  `RectTransform` that no UI component used — every graphic, layout group and mask binds to the
  first — and that the next load folded away; a second `Transform` went into the component list.
  So `addComponent(UIImage); addComponent(RectTransform).sizeDelta.set(…)` now sizes the rect the
  image draws with. Unity logs an error and returns `null` here; the engine keeps `addComponent`'s
  non-null return type instead, so no caller needs a null check. Adding a *subclass* of
  `RectTransform` to an object that holds a plain one throws. A rect removed with `destroyImmediate`
  can be added again; one removed with `destroy` counts until the frame ends, as in Unity. Objects
  that add the rect first, or let a UI component add it, behave exactly as before. The rule is
  `Component._allowMultiple` (internal), now read by `addComponent` as well as by a load. Pinned by
  `tests/OnePerObject.test.ts`.

- **Debug hard stop now covers destruction.** With `ScriptableBehaviour.isolateCallbackErrors = false`, the first error thrown by a component's `onDisable`/`onDestroy` while a GameObject is destroyed is rethrown once the destruction is complete (all components, all children, scene registration, Transform) instead of only being logged; later errors are logged. It reaches the caller of `destroyImmediate`, `SceneManager.loadScene`/`unloadScene` (the load or unload finishes first), the frame loop for a timed `destroy(delay)` and for a zero-delay `destroy()` (every due object is destroyed first), and surfaces as an unhandled error from the microtask fallback for a zero-delay `destroy()` with no loop running. The default mode (`true`) is unchanged: log and continue.

- **A load builds the whole tree before any script wakes (Unity's order). This changes the observable
  lifecycle order of every load.** A scene load, `Prefab.instantiate`, `EngineObject.Instantiate`, a
  prefab instance saved as a link and a prefab revert now create every object, attach every component,
  write every saved field, make every parent link and resolve every saved GameObject/component
  reference first, and only then run `awake` and `onEnable` — parents before children, each object's
  components in list order. What a script sees:
  - `awake` reads its saved field values, not the class defaults (fields used to be written after
    `awake` and `onEnable`), and its saved references are already set (they were `null` until the end
    of the load);
  - a value written from one `awake` into a sibling's saved field stays, whichever comes first in the
    list (written into a *later* sibling it used to be replaced by the saved value);
  - a child's `awake` sees its parent (`transform.parent` was `null`: a child woke as a scene root and
    was parented afterwards), and a parent's `awake` sees its children;
  - a script under an object saved inactive, or under an inactive ancestor, gets no `awake` or
    `onEnable` until the object is activated. It used to get both during the load, with no `onDisable`
    once it was parented under the inactive object;
  - a script setter (`@SerializedField` on an accessor) runs before that script's `awake`.

  Built-in components keep one ordering detail: a built-in's internal `onAwake`, which creates its
  Three.js objects, still runs before its own fields are written, because its setters write into those
  objects (an audit of every registered built-in found `DirectionalLight.shadowDistance` and
  `shadowFrustumSize` lost otherwise). No script runs in between, so a script cannot tell. Built-ins'
  `onEnable` moves to the second pass with the scripts'. The singleton pattern from the M0.2c entry under
  *Fixed* keeps its outcome — children of an object destroyed in its own `awake` get no `awake`,
  `onEnable` or `onDestroy` — but they are now built and destroyed with their parent rather than never
  built, and a saved reference to an object destroyed during the load now holds that destroyed object
  (`exists()` is false) instead of `null`, as a Unity reference does. `Start` still waits for the first
  update. Code that relied on writing a later sibling's field in `awake` being overwritten, or on
  `awake` seeing defaults, behaves differently. Pinned by `tests/LoadBeforeWake.test.ts`; expectations
  that pinned the old order changed in `tests/RestoreOrder.test.ts` and `tests/DestroyedDuringLoad.test.ts`.

- **`ScriptableBehaviour` no longer allocates a closure per callback.** `Update`, `LateUpdate` and `FixedUpdate`
  were each wrapped in an arrow function for error isolation: one function object per script per phase per frame,
  against the zero-allocation rule. The three entry points now run their body directly inside their own `try`/`catch`.
  Behaviour is identical: same log line, same `callbackFailureLimit` disabling, same order, and
  `isolateCallbackErrors = false` still lets the exception reach the loop. Measured with the optimizing compilers off
  (a warmed-up run hides the closure): ~224 B per callback before, ~128 B after, the rest being the interpreter's own
  cost; a hot run shows no growth either way. Pinned by `tests/ScriptableBehaviourAllocation.test.ts`.

- **`MemoryProfiler.diagnosticsAllowed` is a one-way latch.** Once it has been set to `false` it stays
  `false` for the page's lifetime: assigning `true` afterwards is ignored and logs a
  `console.warn("[MemoryProfiler] …")`, and an overlay already on screen stays closed. Before this a scenario
  could reopen the gate its host had closed. It is policy, not a security boundary — scenario code in the same
  realm can still reach engine internals; only the sandboxed player is a boundary. A host that closes the
  gate and later reopens it (a benchmark run that hides the overlay for one phase, a test) no longer can:
  set it once, before the first scenario. Tests use the `@internal` `MemoryProfiler._resetDiagnosticsPolicy()`.
  Setting `false` twice, or `true` before any `false`, behaves as it did.
- **`release:local` finds virtual-lab at `virtual-lab/` or at `testv/virtual-lab/`, and refuses a tarball
  without the player.** When both exist the one at the workspace root is used and the other is reported,
  never written to. Packing now fails, before anything is copied to a consumer, if `dist/player/*` or
  `dist/player-host.js` is missing from the tarball.
- **The tarball is larger by the player files.** `dist/player/*` and `dist/player-host.js` ship in the
  existing `dist` list. Nothing here runs in the engine's frame loop or changes rendered output, so no
  measured number is expected to move; that was not measured. The `diagnosticsAllowed` latch can change what
  a benchmark that reopens the overlay shows, not what it measures.

- **`Prefab.revert` leaves the instance where it was.** The fresh instance keeps the old one's
  place among its siblings and its name, local position and rotation — what an instance never
  takes from its prefab, and what Unity's Revert All leaves alone too. It used to come back at
  the prefab's own position, attached to the old parent keeping its world pose. The old instance
  is now destroyed at once rather than once the running task finishes, so a save made straight
  after a revert — an editor's undo snapshot, say — no longer writes both.
- **Prefab files take the new form without anything opting in.** Link mode is opt-in for scenes
  only: `Prefab.toJSON()` always writes the prefab instances nested in a prefab as links and the
  references between its own objects by node id. A prefab holding either — most do — is
  therefore `version: 2`, a version-1 file read with `Prefab.fromJSON` and saved again included.
  An engine from before this build checks no version: reading such a file it throws on the
  references, and builds the nested instances empty. A prefab file with neither stays in the
  version-1 form, with only `id` keys added, which an older engine ignores.
- **`Prefab.toJSON()` returns the exported `SerializedPrefab`**, whose `snapshot` is optional: a
  variant saved with its base has `base` and `changes` instead. Code that reads `snapshot` from
  the result directly has to allow for that.
- **`SerializedScene.version` is `1 | 2`.** Version 2 marks a file only a reader that knows prefab
  links can read (see *Added*); `deserializeScene` and `Prefab.fromJSON` now throw for a version
  above 2 instead of loading it hollow. A scene saved in the default mode is version 1 unless it
  writes back, as it read them, a placeholder's link or data whose paths name nodes by id — an
  unknown component's from a prefab file, or changes kept as unused. A reader that refuses
  version 2 therefore cannot always reopen a default-mode save either.
- **A scene, prefab, GameObject, material or physic material file whose `version` is not an
  integer this build reads is refused with `UnsupportedFormatError`** (before: `"3"`, `0`, `null`
  and the like were accepted, a lone GameObject was not checked, and a prefab file's references
  were loaded before its version was looked at). `deserializeScene`, `deserializeGameObject`,
  `Prefab.fromJSON`, `SceneSerializer.deserializeAsset` and the `Resources` decoders for
  prefabs, materials and physic materials all apply the one rule, and the decoders apply it
  before they load anything the file refers to. A snapshot from `serializeGameObject` states no
  version and reads as 1, as before. The error's message is reworded (it names the kind of file
  and the versions read); a caller that matched on `/version 3/` still finds it.
- **A scenario manifest whose `manifestVersion` major is not 1 is refused.** `Scenario` accepted
  any present value, so a manifest written for a newer engine loaded and was misread. `"1"`,
  `"1.0"`, `"1.2"`, `"1.0.0"` and the number `1` are read; `"2.0"` is refused as asking for a
  newer engine, and `"v1"` or `"1.0abc"` as not a version number — the rule the platform
  applies at upload. The manifest converted from a streaming manifest passes through the same
  check. An `engineVersion` in the manifest is never a reason to refuse; one whose `major.minor`
  is newer than the running build's logs a single warning naming both (pre-release stamps such
  as `0.1.0-local.<timestamp>` are ignored, and an engine running from its sources compares
  nothing).
- **`Prefab.getOverrides` compares an instance in the form a prefab is stored in**: nested
  prefab instances as links, references naming prefab nodes by id — the form `Prefab.getChanges`
  reads it in too. An untouched instance therefore has no overrides, nested instances included.
  `getOverrides` used to compare a snapshot from `SceneSerializer.serializeGameObject(instance)`,
  whose nested instances and references inside the instance read as changes; `PrefabDiff`,
  which is internal and no longer exported from the package, expects the stored form as well. An object with no node ids at all is
  still compared by position.
- **A reference path may hold prefab node ids.** `PendingGORef.path`, the `path` of
  `DeserializeContext.pendingGORefs` and `pendingComponentRefs`, and `SerializeContext.locate`
  are now `Array<number | string>`. Inside a prefab instance a reference names its target by node
  id rather than by child position, so it still finds it after the prefab gains or loses a child
  in front of it, and removing a sibling inside an instance no longer turns every later
  reference into an override. Code that reads these paths must accept a string segment: a node
  id, looked for among the descendants without entering a nested instance. Ids are written
  where prefab instances are saved as links and in prefab files. The default save encodes
  all-number paths as before, but what it writes back as it was read keeps its ids: a
  placeholder's link, the data of an unknown component or value, changes kept as unused. A prefab
  file from before node ids has its references read as ids on load, the data of its unknown
  components included.
- **The serializer's contexts say where a reference is counted from.** `SerializeContext` gains
  an optional `locate`; pending-reference entries gain `ref` (`RefScope`, now exported);
  `componentIndex` may return -1.
- **`PrefabAddedChild.index` is optional, and not written.** An added child is placed by
  `after`, the prefab sibling it follows; the position written beside it moved whenever the
  prefab gained a child in front, so a link save of a scene nobody touched showed a diff. A file
  that gives only `index` is still placed by it, and one that gives both is placed by `after`.
  Code that reads `index` from what `Prefab.getChanges` returns must allow for its
  absence.
- **`PrefabOverride.path` is optional, and not written where `node` is.** An override addresses
  its object by node id; the position written beside it changed whenever the prefab gained or
  lost a child in front, so a link save of a scene nobody touched rewrote every such override and
  showed a diff in version control. It is now written only where `node` is absent — a prefab
  whose nodes have no ids, or a node inside a nested instance held in full, whose ids belong to
  another prefab; one read beside a `node` from an older file is accepted and ignored, and an
  override that gives neither is not applied. Code that reads `path` from what
  `getOverrides` or `getChanges` return must allow for its absence and use
  `node` (`GameObject.prefabNodeId` maps it to the live object).
- **`Texture2D.fromKTX2ArrayBuffer` warns once per run** when `maxSize` is set, because the cap
  does not reach it. Behaviour is unchanged — one console line where there was silence.
- **A scene loaded from a file puts its children where they were saved** (see *Fixed*: "A child
  keeps its local position, rotation and scale when a scene is loaded"). Every hierarchy whose
  parents were not at the origin with no rotation and unit scale used to load displaced, so this
  moves objects and **can change what such a scene costs to draw** — a measurement of a scene
  loaded from a file is not comparable across the fix.
- **The standalone bundle is minified: 917,253 → 391,742 bytes gzip** (4,077,276 → 1,505,564 raw,
  gzip at level 9, measured on this build); class and function names are kept. A student's
  browser downloads about 525 KB less. Only `WebEngineTS.standalone.js` changes — the ESM and
  CJS builds stay readable, because a consumer bundling them minifies the result itself.
  Because class and function names are kept, `constructor.name`, scenario code that registers
  by class name and the warnings that print one read as before; local names and comments are
  gone, apart from the three.js and jszip licence notices. The bundle no longer ends with a
  `//# sourceMappingURL` comment, which pointed at a file hosts do not copy: the map is still
  written beside it, and a release attaches `WebEngineTS.standalone.js.map` for reading a stack
  trace. A host that took the unminified bundle's stack traces at face value needs that map.
  **Load time changes** (download and parse); frame time is not expected to, and was not
  measured, so a benchmark that records the load phase is not comparable across this build.

### Fixed

- **Reverting a prefab instance under a parent no longer wakes the fresh instance as a scene root.** `Prefab.revert`
  rebuilt the instance by `instantiate()`-ing it into the scene — where it woke (`awake`, `onEnable`) as a root — and
  only then moving it under the old instance's parent, so an instance under an **inactive** holder woke and was
  immediately disabled again (`awake`, `onEnable`, `onDisable`) and its `awake` had seen the scene root, not the holder.
  Unity never wakes a script that ends up under an inactive parent, and a nested instance reverting there and a load
  have built their subtree in place since M0.2a. Now `revert` builds the fresh instance directly under the parent
  before the wake pass (new `SceneSerializer._instantiatePrefabUnderParent`): under an inactive holder it never wakes and
  waits for activation (same as any dormant object), and under an active holder its `awake` sees the parent. A true
  scene-root instance (no parent) reverts exactly as before. Pinned by `tests/PrefabRevertUnderHolder.test.ts`.

- **Moving an object to another parent now fires the lifecycle a `setActive` would.** `Transform.setParent` (and the
  `parent` setter, `detachChildren`) changed `activeInHierarchy` and fired nothing: an object moved under an inactive
  parent kept running `onEnable`-registered state with no `onDisable`, and one moved out from under an inactive parent
  became active with neither `awake` (if it had never woken) nor `onEnable`. Now, as in Unity, the whole moved subtree gets
  `onDisable`, or `awake` for scripts that never woke followed by `onEnable`, parents first — the same path as
  `setActive` on an ancestor, so UI graphics leave and rejoin their Canvas and a Canvas stops and resumes drawing.
  The callbacks run after the move is complete (they see the new parent and world pose). In an update pass, an object
  activated by a move starts on the next pass if the walk has already left its new parent — as one activated by
  `setActive(true)` there does; the M0.3d catch-up is only for objects that were active when moved. Reordering siblings
  changes no activity and fires nothing. Pinned by `tests/ReparentActivation.test.ts`.

- **An object destroyed during its own load no longer leaves its children behind.** The singleton
  pattern — an `awake` that calls `destroyImmediate()` on its own GameObject — left a scene load,
  `Prefab.instantiate`, `EngineObject.Instantiate` and a prefab instance saved as a link building,
  waking and enabling the object's children anyway, then parenting them under the dead object, where
  they stayed alive and unreachable. Unity has the whole hierarchy before the first `Awake`, so
  destroying the object there removes its children before any of them wakes; a load now builds none
  of them (since the *Changed* entry on load order: builds them, and destroys them unwoken with the object). A child destroyed during its own load is no longer attached to its parent (a dead Transform
  was left in the parent's child list), and saved references still count its place, so the siblings
  after it resolve as saved and a reference to it reads null. An ancestor destroyed by a descendant's
  `awake` takes what was built with it and nothing more is built. `destroy()` is deferred to the end
  of the frame, as in Unity, and is unchanged: the children load and go with the object afterwards.
  Pinned by `tests/DestroyedDuringLoad.test.ts`.

- **A UI object reloaded with two RectTransforms and lost its saved layout.** `go.addComponent(UIImage)`
  — the usual way to make a UI object — lists `[UIImage, RectTransform]`, because the graphic's
  `awake` adds the rect it needs. A load added the UIImage first, so that `awake` added a fresh
  default RectTransform and the saved one came in beside it: the graphic bound to the default, **the
  layout the author set was gone**, the object held two rects, and an instance of a prefab made from
  such an object reported a RectTransform in `Prefab.getChanges.addedComponents` that nobody had
  added. Every Canvas UI scene the editor saves had this shape. A load now builds every component of
  an object before the first of them wakes, so the graphic finds the saved rect, and an object keeps
  the component list it was saved with. Each component then wakes and takes its fields in list order,
  as before; the one difference a script can see is that, during a load, its `awake` and `onEnable`
  find a component listed after it (`getComponent` answered `null`), which has not woken yet, and a
  value written into one of that component's saved fields there is replaced by the saved value when
  the component takes its fields; written into a component listed before it, the value stays.
  Fields are still written after a component wakes, not before as in Unity: a built-in setter that
  runs before its `onAwake` loses the value (`DirectionalLight.shadowDistance` read back 200 for a
  saved 75). (Superseded by the *Changed* entry "A load builds the whole tree before any script
  wakes": fields are now written before any script wakes.) A scene already saved with two RectTransforms on one object — each reload added one —
  now loads with one: the extra copies are folded into the first, the later saved values winning,
  since those are the ones that carry the original layout, with a warning naming the object. Saving
  again writes one. A prefab file made from such an object is read the same way by
  `Prefab.fromJSON`: kept as two, every instance — built with one — reported the second as removed
  in `Prefab.getChanges`, and reverting that removal put the second rect back.
  The other places that add a missing sibling (`LayoutGroup`, `RectMask2D`,
  `Animator`) do it on first use rather than in `awake`, so a load does not reach them.
- **A destroyed child is gone from its parent.** Destroying a GameObject removed its Three.js
  object but left its `Transform` in the parent's child list, so `childCount`, `getChild` and
  sibling indices still counted it, and the serializer still wrote it. The editor deletes objects
  this way, so **a deleted child came back, with no components, on the next save or undo.** It
  now leaves the list when it is destroyed: at once for `destroyImmediate`, at the end of the
  frame for `destroy`, as in Unity.
- **A destroyed component is gone from its object (D5).** A component left its GameObject's
  component list only when removed with `removeComponent`; `destroy()` and `destroyImmediate()`
  left it listed, so `getComponent(s)` still returned it and **a saved scene kept it, along with
  every reference to it, and brought both back to life on load.** The editor deletes with
  `destroyImmediate`, and a prefab instance never reported such a component as removed. It now
  leaves the list after its `onDisable` and `onDestroy` have run: at once for `destroyImmediate`,
  at the end of the frame (or after its delay) for `destroy`, and when its GameObject is
  destroyed — including one a sibling adds from its `onDisable` or `onDestroy` while the object
  is being destroyed. Removal replaces the list instead of splicing it, so `removeComponent`
  called from `update` no longer makes the next component skip its update that frame. A
  component whose `onDestroy` throws still leaves the list, as it already did through
  `removeComponent`, and now ends destroyed too (see the next entry). The `Transform` is not
  part of the list and is untouched.
- **A component whose `onDestroy` throws is destroyed anyway, and destroying an object from its
  own `onDestroy` is a no-op.** The object was marked destroyed only after `onDestroy` returned,
  so one that threw stayed `exists()` and was found by `FindObjectsOfType` — yet no longer listed
  on its GameObject, so destroying that object never reached it again. Nothing could destroy it.
  Unity logs the exception and destroys the object regardless; so now does the engine: the
  object leaves the registry and the persistent set whatever its `onDestroy` did, and
  `destroyImmediate` then rethrows the error to the caller as before. A throwing `onDisable`
  keeps the same promise — `onDestroy` still runs. Destroying a GameObject whose component
  throws logs the error and goes on destroying the other components, the children and the
  Transform, instead of aborting half way and leaving the object registered with its scene; a
  timed `destroy(delay)` that throws no longer strands the objects due after it, nor ends the
  frame loop. Asking an object to destroy itself from inside its own `onDestroy` — or two
  components each asking the other — used to recurse without bound, because `exists()` is still
  `true` during `onDestroy` (so that it can read its object). It runs once now. `exists()` during
  `onDestroy` is unchanged.
- **A child destroyed during its parent's update loop no longer breaks the loop.** `update`,
  `fixedUpdate` and `lateUpdate` walked a GameObject's children by index over a count taken
  before the first one ran, so a child that destroyed a later sibling, an earlier one or itself
  made the walk throw `RangeError: Transform.getChild: index 2 out of range [0, 2)` — and the
  rest of the frame's scripts did not run. They now walk the list as it stood when the walk began
  and skip any child destroyed since, or moved to another parent (which runs it there, once). The
  same holds for the walks that tell children about a change: `setActive` and `broadcastMessage`
  no longer skip the sibling after a destroyed one. `Transform`'s child list is copy-on-write
  while a walk holds it, so a frame in which nothing changes allocates nothing, and a child
  created during a walk joins the next frame.
- **A root destroyed during the scene's update loop no longer makes the next root miss its
  update.** The scene walked its roots by index over the live list, so a root that destroyed
  itself or an earlier root shifted the list under the walk and the root after it did not run that
  frame; one that moved itself to the end with `setSiblingIndex` skipped the next root and ran
  twice. `update`, `fixedUpdate` and `lateUpdate` now walk the root list as it stood when the walk
  began, copy-on-write like a `Transform`'s children, and skip a root destroyed since, made a
  child, or moved to another scene. A frame in which no root changes allocates nothing. **Changed
  as a consequence:** a root created during the walk — `new GameObject()` or `Instantiate` from an
  `update` — first runs on the next frame instead of the current one, as a child created during
  its parent's walk already did.
- **An object that has already run this frame no longer runs again after moving under a parent
  walked later.** The update passes walk the hierarchy, so a script that reparented its own object
  — or another one that had already run — under a later sibling's subtree or a later root was
  reached twice and got a second `update` in the same frame; the same for `fixedUpdate` and
  `lateUpdate`, and for that object's children. Each walk is now numbered and every GameObject
  remembers the walk its components last ran in, so a callback runs at most once per pass, as in
  Unity. Each execution order is a pass of its own, as before. A number per GameObject, no
  allocation; the per-frame cost is within measurement noise.
- **An object moved before its turn under a parent already walked no longer misses the frame.**
  The converse of the entry above: a script that moved a later object — a root, a child, or its
  own children via `detachChildren` — under a root or parent the walk had already left, or made a
  later child a root, left it unreached, so it skipped that `update` (or `fixedUpdate`,
  `lateUpdate`) with its whole subtree. While a scene pass walks, `Transform.setParent` now
  records each moved object that has not run yet; after the roots, every one still unrun, alive,
  in the scene and active in the hierarchy runs once, with its subtree, under the same walk number
  — so nothing runs twice, and each execution order catches up its own pass. An object created
  during the pass is never caught up: it still starts next frame. No allocation on a frame
  without reparenting; the per-frame cost is within measurement noise.
- **An error from a deferred `destroy()` is logged, and a throwing `onDisable` is no longer lost
  when `onDestroy` throws too.** `destroy()` with no delay reaches the end-of-frame sweep (with no
  loop running it falls back to a microtask), where a throwing `onDestroy` used to surface as an
  uncaught error without saying which object
  failed. It is now logged with the object's name, as a timed `destroy(delay)` already was. A
  component whose `onDisable` and `onDestroy` both threw while being destroyed reported only the
  second error and dropped the first without a trace; the `onDisable` error is now logged and the
  `onDestroy` one reaches the caller.
- **A material with no file stays in the scene on every save, under one id.** A scene carries a
  material built in code in its `assets` table. Loading the scene gave the material that id, and
  the next save then took the id for a file: it wrote a bare reference and dropped the table
  entry, so the scene reopened in a new session with the material missing for good. Editor
  autosave hit this on the second save. An asset with no file behind it is now written into the
  table every time, under the id it already has, and its reference never carries a `path`. A
  material saved twice without being reloaded keeps its id too, so an unchanged scene saves
  byte-identically. The same cause made an untouched instance of a prefab with such a material
  report `MeshRenderer.sharedMaterial` as an override; it no longer does. A prefab's own material
  of this kind is the one exception to "the id it already has": a scene carries its copy under an
  id of the scene's, since one id written into both files let whichever a session read first
  decide the material — a scene opened before an edited prefab handed every new instance of it
  the scene's stale copy. Copies, undo and Play restore in one session still share the prefab's
  material. The scene's copy says what it is a copy of — `of: { prefab, id }` on its table entry
  (`SerializedAsset.of`) — so a scene opened in a new session *after* that prefab, whose material
  still serializes as the copy does, shares the prefab's material too, and follows it: without
  it every instance got a copy of its own, reported a `MeshRenderer.sharedMaterial` change, and a
  link save recorded that and stopped following the prefab. With the prefab not loaded, or its
  material changed since, the copy is used, as before. `of` is optional and leaves the file at
  version 1: a reader that predates it ignores it and uses the copy. Any loaded prefab whose table
  carries that id will do, so a material saved into two prefabs binds through either.
  `SceneSerializer.assetReferences` lists the prefab `of` names, and the new
  `optionalAssetReferences` says it is one the file reads without, so a loader that follows the
  list binds the copy, and one the project lacks is passed over without a warning (`AssetFiles`
  does both). A scene opened *before* the prefab — what an editor that opens a scene directly
  does — keeps the copy, but once the prefab is loaded a copy that still serializes as the
  prefab's material counts as it: no `sharedMaterial` change, nothing carried by a link save, and
  `of` still written by a full one; the copy follows edits to the prefab's material only after the
  scene is opened again. A scene that bound to the prefab's material goes on writing `of` after the
  prefab is unloaded.
- **A child keeps its local position, rotation and scale when a scene is loaded.** The loader
  set a child's saved pose and then attached it to its parent keeping its *world* pose, which
  subtracted the parent's: a child at `(0, 0.5, 0)` under a parent at `(1, 2, 3)` came back at
  `(-1, -1.5, -3)`. Every load, undo and `EngineObject.Instantiate` of a hierarchy whose parents
  were not at the origin with no rotation and unit scale was affected. **Scenes that were saved
  after such a load hold the displaced values** and keep them; only the loader is fixed. **This
  changes where such a scene's objects are when it is loaded, and so can change what it costs to
  draw** — a measurement of a scene loaded from a file is not comparable across the fix.
- **A reference to a removed component no longer comes back pointing at another one.** A
  component reference is saved as its object plus which component of that type it is, and a
  component that had been removed counted as the first. So a field that held a removed component
  — a button's target graphic, say — was saved as a reference to the first component of the same
  type on that object, and reopened pointing there (or at nothing, if there was none). It is now
  saved as `null`, as a reference to a destroyed GameObject always was. A scene that held such a
  reference saves `null` where it used to write that `ComponentRef`.
- **Four `Mesh.create*` primitives were wound inside out.** `createPlane`, `createCylinder`
  (its side wall), `createCapsule` and `createTorus` emitted triangle indices opposite to the
  normals they stored, so `side: FrontSide` culled them: a plane vanished entirely, a torus was a
  hollow shell, a cylinder an open tube with its lids intact. Every build has done this since the
  builders were written. **This changes what these primitives look like and therefore what they
  cost to draw** — any measurement taken on a scene using them is not comparable across the fix.
- **`createCapsule` also stitched its middle rings to the wrong neighbours.** The hemispheres
  ordered rings top-down while the cylindrical middle ordered them bottom-up, and one index grid
  joined them as if they agreed, so the middle band spanned the whole capsule.
- **An imported mesh keeps its second UV set, and it reaches the channel that samples it.**
  Two defects met in the middle: `Mesh.fromThreeGeometry` read only the `uv` attribute, dropping
  the second set every glTF import brought; and the writer emitted the engine's `uv2` as three's
  `uv2`, which is channel *two*. A material whose texture sits on `texCoord: 1` — an ordinary
  choice for normal and lightmap maps — therefore sampled an attribute that was not there. The
  failure does not look like a missing texture, it looks like broken shading. Engine `uv2` is
  Unity's second set, which is three's `uv1`.
- **Data textures are no longer decoded as sRGB.** `Texture2D.fromArrayBuffer` tags everything
  sRGB — it decodes an image and cannot know what the image means — while the KTX2 path tags
  nothing. So a normal map shaded one way as a JPEG and another as KTX2, and metallic-roughness
  maps were wrong on both. The `StandardMaterial` slot now says which it is: albedo and emission
  are colour, normal, metallic, occlusion and height are linear data, matching what three.js's
  `GLTFLoader` assigns to the same slots.
- **A borrowed cubemap is no longer counted twice in VRAM.** `MemoryProfiler` sums live textures
  and live cubemaps into one figure; a cubemap sharing a `Texture2D`'s upload now reports zero,
  since the source already reports those bytes.
- **`tests/SceneManagement.test.ts` no longer depends on test order.** Its reset helper called
  `loadScene`, which an object marked `DontDestroyOnLoad` survives by design, so a test that
  marked one left the next test's "fresh" scene already populated.

### Documentation

- **`EngineObject.Destroy` no longer claims a zero delay stops with the loop.** The M0.3b entry
  above moved a zero-delay destroy into the end-of-frame sweep, and the doc said it now "no longer
  happens at all while the loop is stopped". With no loop running the microtask fallback still
  destroys it — pinned by `tests/DestroyBeforeRender.test.ts` — and a paused game is not a stopped
  loop either: a zero delay has no countdown, so `0 - 0` is due and it dies on the next frame even
  with `Time.timeScale = 0`. The doc now says both, and the entry is due only where a frame runs it.

- **`Texture2D.maxSize` states which loaders honour it.** It caps what the engine decodes itself
  — `fromArrayBuffer`, `Load`, and `Cubemap.fromEquirectangular` given a URL. It does **not**
  reach KTX2 (block-compressed data cannot be resized through a canvas) or textures inside a GLB
  (three.js decodes them before the engine wraps them). Both were silent no-ops.
- **A host CSP needs `script-src blob:`.** Scenario scripts execute as ES modules from `blob:`
  URLs on every delivery path, and without that directive no scenario runs at all. Stated on all
  three `loadScenarioFrom*` entry points.
- **`loadScenarioFromManifest` documents URL resolution** — manifest asset URLs resolve the way a
  browser resolves a link, so relative and root-relative forms both work, and `baseUrl` replaces
  what they resolve against.
- `design/scenario-parameters-decision.md` records why there is no host-to-scenario parameter
  channel, and under what circumstances the question is worth reopening.
- `design/upstream-answers.md` replies to the three consumer gap lists in one place.

### Internal

- **The `GameObject` → `Prefab` → `SceneSerializer` import cycle is gone.** Rollup warned on
  every build; the cycle was safe only by convention, and one static field initializer would have
  turned the warning into an `undefined` at load. The serializer now builds GameObjects through a
  hook `GameObject` installs.
- Cross-layer hooks audited. Three of four are sound by construction; the fourth is pinned by
  `tests/ModuleHookInstallation.test.ts`.
- **Every push is typechecked, tested, built and packed in CI**, and each completed run keeps the
  packed tarball as a workflow artifact named after the commit it built. An unreleased change
  can be installed and tried from there without building the engine locally; the artifacts
  expire, so nothing deployed should depend on one.
- **Releases are published as GitHub Releases.** Pushing a `vX.Y.Z` tag runs the same checks
  on that commit and attaches the tarball, the standalone bundle with its `.d.ts`, and the
  Basis transcoder pair that matches the bundled three. A consumer can now pin
  `https://github.com/HuGoxDP/WebEngineTS/releases/download/vX.Y.Z/WebEngineTS-X.Y.Z.tgz`
  instead of committing a copied tarball; npm fetches it without a token, so a Docker build
  needs no credentials. The release notes are this file's section for that version. A tag that
  disagrees with `package.json`, has no section here, or leaves entries under `[Unreleased]`
  publishes nothing, so a release's notes always cover what its build contains.

### Known issues

- **The streamed path has been reported to hold ~2.9× the texture VRAM of the ZIP path** for the
  same scenario. Not reproduced from the engine side — `Resources` plus either source type give
  identical cache entries and identical estimates, pinned by `tests/SourceVramParity.test.ts`.
  Use the new `liveTextures` alongside `textures` to tell retention from mis-estimation; see
  `design/upstream-answers.md`.
- **KTX2 needs `'unsafe-eval'` in a host CSP.** The engine ships no transcoder — the file is
  three.js's Emscripten build, served by the host at `Texture2D.ktx2TranscoderPath`. A host that
  keeps a strict policy will see `textureFormats` report `RGBA8` for KTX2 assets.

---

## [0.1.0]

First packaged version. Consumed as a packed tarball by ScenarioCreator, WebEngineTSEditor and
`testv/virtual-lab`, and as a standalone bundle by WebEngineTS-Benchmarks.

Earlier history predates this file; see the git log.
