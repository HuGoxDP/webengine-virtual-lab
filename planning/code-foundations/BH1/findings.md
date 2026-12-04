# BH1 — system bug hunt, 2026-12-03

Workflow `wf_e152d75d-2fe` against the MS-2 tips (engine `9941e4b`, editor `014d50c`, virtual-lab `a0eff40`, ScenarioCreator `2dec3ef`). Each finding: a finder, then an independent refuter and a repro test. **Confirmed** = both said real. **Uncertain** = verification did not run (5h limit) — re-verify before acting.

Totals: {'total': 90, 'confirmed': 73, 'uncertain': 17, 'refuted': 0}. Repro tests copied to `repros/<repo>/` (run them from that repo's `tests/`).

Not covered yet (round 2+ finders hit the limit): every part except E3-input got one finder round only.

## Confirmed (73)

### ScenarioCreator

- **SC1-tooling-r1-0** · low · `build-manifest.mjs:356` — Priority glob `**/name` matches any file whose name merely ends with `name`
  globToRegExp turns `**/` into `.*` and drops the `/`, so `**/earth.jpg` and `a/**/b` match names that merely end with the final segment (`notearth.jpg`, `a/xb`) instead of whole directory segments. Repro: `repros/ScenarioCreator/SC1-tooling-r1-0.test.mjs`.

### WebEngineTS

- **E2-transform-math-r1-0** · critical · `src/engine/core/Transform.ts:934` — Transform.translate flips the Z axis: it reads Three world position (mirrored) and writes it back as engine space
  Transform.translate builds its result from Three's getWorldPosition, which includes the (1,1,-1) content-root mirror, so the Z component is negated before the offset is added and written back as engine space. A move from z=5 by +1 gives -4, and a child under a parent at z=10 moves to 9 instead of 11. Repro: `repros/WebEngineTS/E2-transform-math-r1-0.test.ts`.

- **E1-core-lifecycle-r1-0** · high · `src/engine/core/Application.ts:934` — Time.timeScale = 0 (or <1) does not pause or slow FixedUpdate and physics; the fixed accumulator runs on unscaled real time
  Application._loop adds the unscaled, clamped frameDelta to the fixed-update accumulator (Application.ts:934), so with Time.timeScale = 0 scene and scenario fixedUpdate still run at 50 Hz (50 calls over 10 frames of 100 ms in the repro) and Physics._step is called in the same loop. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-0.test.ts`.

- **E2-transform-math-r1-1** · high · `src/engine/core/Transform.ts:1034` — Transform.setPositionAndRotation with a parent uses mirrored Three worldToLocal/getWorldQuaternion and stale matrices
  Transform.setPositionAndRotation with a parent converts world position to local using Three's mirrored worldToLocal, so a child set to world z=12 under a parent at z=10 ends up at world z=-12 (local -22). Repro: `repros/WebEngineTS/E2-transform-math-r1-1.test.ts`.

- **E4-ui-r1-0** · high · `src/engine/core/ui/LayoutGroup.ts:320` — Layout groups double-count the parent's pivot offset, so children land outside any panel whose pivot is not (0,0)
  LinearLayoutGroup._rebuildLinear (LayoutGroup.ts:320) seeds innerX/innerY with the parent's resolved local rect x/y (-pivot*size) and then writes them into anchoredPosition under anchors (0,0), so the child is shifted by an extra -pivot*size and lands outside any panel whose pivot is not (0,0). Repro: `repros/WebEngineTS/E4-ui-r1-0.test.ts`.

- **E4-ui-r1-1** · high · `src/engine/core/ui/ScrollRect.ts:294` — ScrollRect mouse wheel scrolls the wrong way, and a test pins it
  ScrollRect._applyWheel (ScrollRect.ts:294) calls _move(0, -amount) for wheel-up (y>0), but content scrolls through [-limit, 0] in this Y-down system, so wheel-up scrolls the view down and wheel-down scrolls it up. The test at tests/UI.test.ts:4608 pins the wrong sign. Repro: `repros/WebEngineTS/E4-ui-r1-1.test.ts`.

- **E4-ui-r1-2** · high · `src/engine/core/ui/Canvas.ts:1142` — Re-ordering UI siblings (setAsLastSibling / setSiblingIndex) does not change draw order or hit-test order
  Canvas._revalidateParents only detects a changed parent, so Transform.setSiblingIndex/setAsLastSibling under the same parent never sets _sortDirty. Canvas._graphicList therefore keeps its stale draw order after a sibling re-order. Repro: `repros/WebEngineTS/E4-ui-r1-2.test.ts`.

- **E5-graphics-rendering-r1-0** · high · `src/engine/core/graphics/Material.ts:514` — renderer.material / sharedMaterial.clone() returns a plain Material, so StandardMaterial/UnlitMaterial members are missing (documented DynamicGlow example crashes)
  Material.clone() always returns a base Material, because StandardMaterial and UnlitMaterial do not override it. As a result Renderer.material and Renderer.materials, which clone the shared material, lose the subclass type and members such as setEmission. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-0.test.ts`.

- **E5-graphics-rendering-r1-1** · high · `src/engine/core/graphics/StandardMaterial.ts:410` — Default (Opaque) StandardMaterial has three alphaTest = 0.5, and alphaCutoff ignores render mode
  The StandardMaterial alphaCutoff setter, which the constructor also calls, writes three alphaTest unconditionally, so Opaque, Fade and Transparent materials end up with alphaTest 0.5 instead of 0 and discard texels below that alpha. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-1.test.ts`.

- **E5-graphics-rendering-r1-2** · high · `src/engine/core/graphics/Mesh.ts:676` — Multi-material renderers draw nothing: Mesh never creates three geometry groups from its submeshes; and reading renderer.material on them collapses/crashes
  Mesh never creates THREE geometry groups from its submeshes (groups.length is 0 for subMeshCount=2), so array materials draw nothing. Separately, reading renderer.material on a multi-shared-material renderer leaves a partially null _materialInstances array, so the next updateMesh or enabled toggle throws a TypeError on null._internalThreeMaterial. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-2.test.ts`.

- **E6-serialization-assets-r1-0** · high · `src/engine/core/scenario/Scenario.ts:580` — Scenario start()/update()/fixedUpdate() run while an async awake() is still pending (and before awake/context exist)
  Scenario.run() sets isRunning and assigns _entryPoint before awaiting the entry point's async awake(), so the frame loop's _onUpdate() calls start() and update() on the entry point while awake() is still pending. Repro: `repros/WebEngineTS/E6-serialization-assets-r1-0.test.ts`.

- **E7-components-r1-0** · high · `src/engine/physics/Rigidbody.ts:78` — Rigidbody.drag above 1 produces NaN (body vanishes); drag 1 is not Unity's drag; defaults differ
  Rigidbody.drag and angularDrag are written unconverted into cannon's linearDamping and angularDamping, which cannon treats as a 0..1 fraction. Setting drag above 1 (for example 5) makes velocity and position NaN after the first physics step, and a new Rigidbody starts with drag 0.01 where Unity's default is 0. Repro: `repros/WebEngineTS/E7-components-r1-0.test.ts`.

- **E7-components-r1-1** · high · `src/engine/physics/Physics.ts:193` — A body that falls asleep fires a spurious onCollisionExit / onTriggerExit while still touching
  When a resting dynamic body falls asleep, cannon stops producing contacts for it, so Physics._processCollisions sees its pair missing and fires onCollisionExit / onTriggerExit even though the body is still touching. Repro: `repros/WebEngineTS/E7-components-r1-1.test.ts`.

- **E7-components-r1-2** · high · `src/engine/core/cinemachine/CinemachinePOVAim.ts:81` — CinemachinePOVAim yaw and CinemachineFlyBody A/D are inverted: mouse right turns left, A strafes right
  CinemachinePOVAim negates mouse X (dyaw = -delta.x * sensitivity), so mouse right yields negative yaw and forward.x < 0, and CinemachineFlyBody adds +right for KeyA, so A moves the camera toward +X; both are inverted relative to the engine's +X-is-right convention. Repro: `repros/WebEngineTS/E7-components-r1-2.test.ts`.

- **E7-components-r1-3** · high · `src/engine/core/particles/ParticleSystem.ts:434` — ParticleSystem.velocityOverLifetime is added to velocity every frame, so it behaves as a frame-rate-dependent acceleration
  ParticleSystem._simulate adds velocityOverLifetime to each particle's stored velocity once per frame, without multiplying by dt, so the value acts as a frame-rate-dependent acceleration instead of a constant velocity in units per second. Repro: `repros/WebEngineTS/E7-components-r1-3.test.ts`.

- **E1-core-lifecycle-r1-1** · medium · `src/engine/core/Application.ts:940` — Time.fixedDeltaTime and Time.maximumDeltaTime setters are write-only: the loop never reads them, yet deltaTime inside fixedUpdate reports the user value
  Application._loop steps the fixed phase with the constant EngineSettings.Time.FIXED_TIMESTEP (0.02) and clamps frame delta with the constant MAX_DELTA_TIME, so Time.fixedDeltaTime and Time.maximumDeltaTime never change the loop. With fixedDeltaTime = 0.01, fixedUpdate runs 50 times per second instead of 100, and Time.deltaTime inside it reports 0.01 while the simulation advances by 0.02. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-1.test.ts`.

- **E1-core-lifecycle-r1-2** · medium · `src/engine/core/Coroutine.ts:221` — CoroutineRunner ticks a live array backwards while coroutines can mutate it: stopAllCoroutines / stopCoroutine from inside a coroutine throws or advances a coroutine twice in one frame
  CoroutineRunner.tickUpdate iterates its live _coroutines array in reverse, so a coroutine that calls stopAllCoroutines() makes the loop throw TypeError on an undefined entry, and one that calls stopCoroutine() on an earlier coroutine gets advanced twice in the same frame. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-2.test.ts`.

- **E1-core-lifecycle-r1-3** · medium · `src/engine/core/Coroutine.ts:238` — A cached/reused WaitForSeconds instance never resets, so every yield after the first resumes after one frame
  WaitForSeconds and WaitForSecondsRealtime keep `_elapsed` as instance state that is never reset on re-yield, so a reused instance resumes after one frame on every yield after the first. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-3.test.ts`.

- **E1-core-lifecycle-r1-4** · medium · `src/engine/core/ScriptableBehaviour.ts:476` — A coroutine started during start()/update() is resumed in the same frame, so `yield null` waits zero frames
  _runUpdate calls tickUpdate() right after start()/update(), so a coroutine started in those callbacks has its first `yield null` resumed in the same frame instead of the next one. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-4.test.ts`.

- **E1-core-lifecycle-r1-5** · medium · `src/engine/core/EngineObject.ts:502` — EngineObject.DontDestroyOnLoad(component) (e.g. DontDestroyOnLoad(this)) marks the component, not the root GameObject, so the object is still destroyed on load
  EngineObject.DontDestroyOnLoad(component) records the component's own instance ID instead of its root GameObject's, so SceneManager._collectPersistentRoots (which tests GameObjects only) never keeps it and loadScene destroys the GameObject silently. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-5.test.ts`.

- **E1-core-lifecycle-r1-6** · medium · `src/engine/core/SceneManager.ts:261` — moveGameObjectToScene (and so every DontDestroyOnLoad survivor) re-homes only the root; its descendants stay registered in the destroyed old scene
  moveGameObjectToScene re-homes only the root GameObject, so descendants of a DontDestroyOnLoad root keep `scene` pointing at the old destroyed scene and are missing from the new scene's registry. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-6.test.ts`.

- **E1-core-lifecycle-r1-7** · medium · `src/engine/core/ScriptableBehaviour.ts:476` — Start() of later objects runs after earlier objects' Update() in the same frame, instead of all pending Start calls running before any Update
  ScriptableBehaviour._runUpdate calls start() and update() together for each behaviour in walk order, so with scene order [Follower, Player] Follower.update() runs before Player.start() in the first frame, not after all pending Start calls. Repro: `repros/WebEngineTS/E1-core-lifecycle-r1-7.test.ts`.

- **E2-transform-math-r1-2** · medium · `src/engine/core/math/Quaternion.ts:187` — Quaternion.lookRotation returns NaN when forward is parallel to up and the unnormalized forward.y is below 0.9
  Quaternion.lookRotation's parallel-up fallback at line 187 tests the unnormalized forward.y, so a short forward straight along up (for example (0,0.5,0)) picks Vector3.up again, rMag stays 0 and the result is NaN. Repro: `repros/WebEngineTS/E2-transform-math-r1-2.test.ts`.

- **E2-transform-math-r1-3** · medium · `src/engine/core/Transform.ts:214` — Dirty-transform mode: world reads and writes see stale ancestors because only the transform itself is flushed
  With dirtyTransformsEnabled, Transform._ensureWorldMatrix flushes only the transform itself, so world reads on a child use a dirty ancestor's stale Object3D TRS and return the old world position until the end-of-frame flush. Repro: `repros/WebEngineTS/E2-transform-math-r1-3.test.ts`.

- **E3-input-r1-0** · medium · `src/engine/core/input/Gamepad.ts:246` — Gamepad stick returns NaN when deadzone is 0 and the stick is centred
  Gamepad._applyDeadzone returns NaN for a stick at exactly (0,0) when deadzone is 0, because `mag < deadzone` is false and the code then divides 0 by mag = 0. Repro: `repros/WebEngineTS/E3-input-r1-0.test.ts`.

- **E3-input-r1-1** · medium · `src/engine/core/Input.ts:251` — Input._dispose leaves held-key, mouse-button and cursor-lock state behind; the next Application starts with it
  Input._dispose removes the pointerlockchange listener without resetting _cursorLocked (or the held-key and mouse-button state), so after dispose and re-init Input.cursorLocked stays true and lockCursor() is a no-op. Repro: `repros/WebEngineTS/E3-input-r1-1.test.ts`.

- **E3-input-r1-2** · medium · `src/engine/core/Input.ts:240` — Mouse button stays held when the button is released anywhere but over the canvas element
  Input registers mouseup only on the canvas, so a mouse button released over any other element or outside the canvas leaves getMouseButton true and never raises getMouseButtonUp, until the next click or a window blur. Repro: `repros/WebEngineTS/E3-input-r1-2.test.ts`.

- **E3-input-r2-0** · medium · `src/engine/core/Input.ts:180` — Input.mousePosition uses a bounding rect cached at init and refreshed only on window resize
  Input.mousePosition subtracts a canvas rect cached at _init and refreshed only on window 'resize', so any canvas move without a resize event (scroll, layout shift) offsets the mouse position. Repro: `repros/WebEngineTS/E3-input-r2-0.test.ts`.

- **E4-ui-r1-3** · medium · `src/engine/core/ui/Dropdown.ts:29` — Dropdown claims wheel scrolling but implements none, so options past maxVisibleItems are unreachable by pointer
  Dropdown documents wheel scrolling for lists longer than maxVisibleItems but never reads Input.mouseScrollDelta, so with nothing selected _scroll stays 0 and options past maxVisibleItems cannot be picked by pointer. Repro: `repros/WebEngineTS/E4-ui-r1-3.test.ts`.

- **E5-graphics-rendering-r1-3** · medium · `src/engine/core/RenderSettings.ts:242` — Setting RenderSettings.skybox = null (or resetting) leaves the old skybox as background and as environment lighting
  Assigning RenderSettings.skybox = null does not clear threeScene.background (when useSkybox is true) or threeScene.environment in _syncToThree, so the old skybox keeps rendering and lighting. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-3.test.ts`.

- **E5-graphics-rendering-r1-4** · medium · `src/engine/core/rendering/WebGLRenderBackend.ts:211` — Camera background colour is treated as linear and sRGB-encoded on output, so it renders much lighter than the same colour on any material
  WebGLRenderBackend.setClearColor calls _clearColor.setRGB(r,g,b) with no colour space, so the value is read as linear and sRGB-encoded on output. A Camera background of 0.5 shows as about 0.735, while the same Color on a material shows as about 0.5. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-4.test.ts`.

- **E5-graphics-rendering-r1-5** · medium · `src/engine/core/graphics/Cubemap.ts:219` — Cubemap skyboxes created from URLs/faces/colour never get a colour space, so they are double-gamma'd and tone-mapped differently from the Texture2D path
  Cubemap.fromColor, fromImages and fromEquirectangular(url) create THREE textures that never get colorSpace = SRGBColorSpace, so they stay NoColorSpace, unlike the Texture2D-derived cubemap path. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-5.test.ts`.

- **E5-graphics-rendering-r1-6** · medium · `src/engine/core/postprocessing/PostProcessing.ts:96` — PostEffect.enabled changed after the pipeline is built has no effect
  Toggling PostEffect.enabled after the pipeline is built does not set PostProcessing._dirty, so the composer is not rebuilt: a disabled effect's pass stays in the composer and keeps rendering, and an effect enabled later is never added, until another add/remove or a renderer/scene/camera change forces a rebuild. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-6.test.ts`.

- **E5-graphics-rendering-r1-7** · medium · `src/engine/core/RenderSettings.ts:227` — RenderSettings.ambientColor is stored, serialized and documented, but never applied to the scene
  RenderSettings.ambientColor is only stored and serialized: _syncToThree never reads it or _ambientDirty, so it has no rendering effect. Repro: `repros/WebEngineTS/E5-graphics-rendering-r1-7.test.ts`.

- **E6-serialization-assets-r1-1** · medium · `src/engine/core/scenario/Scenario.ts:41` — Pre-linker regex skips relative imports that sit between an earlier `import`/`export` and a later `from "./x"` import (side-effect imports are not rewritten)
  _RELATIVE_IMPORT_RE's lazy `[\s\S]*?\s+from\s+` branch lets a side-effect `import "./x.js"` match swallow everything up to a later `from "./y.js"`, so only './y.js' is captured. The side-effect specifier is neither recorded as a dependency nor rewritten to a blob URL. Repro: `repros/WebEngineTS/E6-serialization-assets-r1-1.test.ts`.

- **E6-serialization-assets-r1-2** · medium · `src/engine/core/serialization/ValueSerializer.ts:332` — Gradient.mode (Fixed) is not serialized, so a Fixed gradient comes back as Blend after save/load or Instantiate
  ValueSerializer omits Gradient.mode when serializing and deserializing, so a GradientMode.Fixed gradient is restored as Blend after a serializeGameObject/deserializeGameObject round trip. Repro: `repros/WebEngineTS/E6-serialization-assets-r1-2.test.ts`.

- **E7-components-r1-4** · medium · `src/engine/core/particles/ParticleSystem.ts:376` — ParticleSystem.stop() with the default clearParticles=false freezes existing particles in mid-air
  ParticleSystem.stop() with clearParticles=false sets _playing=false, and _simulate returns early on !_playing, so existing particles are never aged, moved or removed and stay drawn frozen until clear() or play(). Repro: `repros/WebEngineTS/E7-components-r1-4.test.ts`.

- **E7-components-r1-5** · medium · `src/engine/physics/Rigidbody.ts:199` — Rigidbody.addForceAtPosition passes a world position where cannon wants a point relative to the centre of mass
  Rigidbody.addForceAtPosition passes the world-space position straight to cannon's applyForce, which expects an offset from the centre of mass. Any body away from the origin therefore gets a spurious torque even when the force is applied at its own centre. Repro: `repros/WebEngineTS/E7-components-r1-5.test.ts`.

- **E7-components-r1-6** · medium · `src/engine/physics/Physics.ts:272` — Collision.contacts[].normal has the same direction for both receivers and depends on cannon's body order; one side always gets the wrong sign
  Physics._appendContact stores cannon's raw contact.ni, which points from bi to bj. It is shared by both Collision objects without being flipped per receiver, so the box and the floor both get normal.y = -1 and the box's ground check (normal.y > 0.7) fails. Repro: `repros/WebEngineTS/E7-components-r1-6.test.ts`.

- **E7-components-r1-7** · medium · `src/engine/physics/Collider.ts:281` — Changing GameObject.layer at runtime never updates the physics collision filter
  Assigning GameObject.layer at runtime does not re-run Collider._applyLayerFilter, so an attached body keeps its old collisionFilterGroup and mask until something else triggers a refresh. Repro: `repros/WebEngineTS/E7-components-r1-7.test.ts`.

- **E8-player-scripts-r1-0** · medium · `package.json:13` — `require("WebEngineTS")` returns an empty module: the CommonJS build is a .js file inside a "type":"module" package
  dist/WebEngineTS.cjs.js is CommonJS content with a .js extension inside a "type":"module" package, so require() of it (package main and exports.require) yields an empty module with no GameObject or Vector3. Repro: `repros/WebEngineTS/E8-player-scripts-r1-0.test.ts`.

- **E2-transform-math-r1-4** · low · `src/engine/core/Transform.ts:359` — Transform.setParent allows cycles (self or descendant) and then fails with a stack overflow, leaving the hierarchy corrupted
  Transform.setParent has no check that newParent is the transform itself or one of its descendants, so a cycle is created. The swapped-argument call then throws a stack-overflow RangeError, and a self-parent call hangs the process. Repro: `repros/WebEngineTS/E2-transform-math-r1-4.test.ts`.

- **E2-transform-math-r1-5** · low · `src/engine/core/math/Mathf.ts:260` — Mathf.deltaAngle returns -180 for a 180 degree difference, contradicting its documented (-180, 180] range and Unity's +180
  Mathf.deltaAngle's formula ((target-current)%360+540)%360-180 yields -180 for a +/-180 difference (range [-180,180)), contradicting the documented (-180,180] and Unity's +180, so moveTowardsAngle(0,180,10) gives -10 instead of +10. Repro: `repros/WebEngineTS/E2-transform-math-r1-5.test.ts`.

- **E2-transform-math-r1-6** · low · `src/engine/core/math/Mathf.ts:225` — Mathf.smoothDamp returns one shared static array, so two calls in a row alias each other
  Mathf.smoothDamp returns the same static [number, number] array on every call, so a result held across a second call is silently overwritten with the second call's value and velocity. Repro: `repros/WebEngineTS/E2-transform-math-r1-6.test.ts`.

- **E2-transform-math-r1-7** · low · `src/engine/core/math/Quaternion.ts:616` — Quaternion.eulerAngles / Transform.eulerAngles / localEulerAngles return (-180,180] angles where Unity returns [0,360)
  Quaternion.eulerAngles (and so Transform.eulerAngles and localEulerAngles) returns negative angles in (-180,180] instead of Unity's [0,360): euler(-30,20,10) gives x=-30 (Unity 330) and euler(0,270,0) gives y=-90 (Unity 270). Repro: `repros/WebEngineTS/E2-transform-math-r1-7.test.ts`.

- **E3-input-r1-3** · low · `src/engine/core/input/Gamepad.ts:108` — Gamepad stick Y is not flipped to Unity's up-positive convention and disagrees with the keyboard Vertical axis
  GamepadState.leftStick and rightStick pass the W3C axes[1] and axes[3] through without negation, so pushing a stick up gives y = -1. That is opposite to Unity's up-positive convention and to Input.getAxisRaw('Vertical'), where W/ArrowUp gives +1. Repro: `repros/WebEngineTS/E3-input-r1-3.test.ts`.

- **E3-input-r1-4** · low · `src/engine/core/Input.ts:152` — Input._init does not dispose the previous registration, so a second Application on the same canvas double-counts mouse delta and scroll
  Input._init does not dispose the previous registration, so calling it twice on the same canvas leaves two live listener sets that both add into the static mouse delta and scroll delta. The first set's handlers are lost when _handlers is overwritten. Repro: `repros/WebEngineTS/E3-input-r1-4.test.ts`.

- **E3-input-r1-5** · low · `src/engine/core/input/Touch.ts:127` — Touch Began phase is overwritten by Moved when a touchmove arrives before the next frame
  Touch.updateFromEvent unconditionally sets info.phase to the event's phase and overwrites deltaPosition per event, so a touchmove arriving before the next _postUpdate replaces Began with Moved and drops earlier movement from that frame. Repro: `repros/WebEngineTS/E3-input-r1-5.test.ts`.

- **E3-input-r2-1** · low · `src/engine/core/Input.ts:122` — Wheel line-mode scale makes one Firefox notch report ~0.48 while Chrome reports 1.0
  Input._notches maps a 3-line wheel notch (deltaMode 1) to 3*16/100 = 0.48, while a 100 px notch (deltaMode 0) gives 1.0, so line-mode scrolling is about half as sensitive as pixel mode. Repro: `repros/WebEngineTS/E3-input-r2-1.test.ts`.

- **E3-input-r2-2** · low · `src/engine/core/Input.ts:164` — getKeyUp and getMouseButtonUp fire for a release that never had a matching press
  The keyup and mouseup handlers in Input._init (Input.ts:163-177) set the up flag without checking that the key or button was held, so getKeyUp and getMouseButtonUp return true for a release the engine never saw pressed. Repro: `repros/WebEngineTS/E3-input-r2-2.test.ts`.

- **E4-ui-r1-4** · low · `src/engine/core/ui/Scrollbar.ts:215` — Scrollbar press on the outer part of the handle pages instead of grabbing, because the hit test mixes fraction units
  Scrollbar._press compares a travel-space fraction t (_fractionAt divides by span*(1-size)) against handleHalf = size*0.5, which is in whole-span units, so presses on the outer part of the handle are treated as track clicks and page the value instead of grabbing. Repro: `repros/WebEngineTS/E4-ui-r1-4.test.ts`.

- **E4-ui-r1-5** · low · `src/engine/core/ui/UIImage.ts:360` — UIImage Radial90 with fillClockwise = false draws nothing for any fillAmount below 1
  In UIImage._clipToRadialFill, Radial90 with fillClockwise=false starts at the fixed corner angle and sweeps counter-clockwise, away from the rect interior, so the clip wedge lies outside the rect and nothing draws for any fillAmount below 1, for all four corner origins. Repro: `repros/WebEngineTS/E4-ui-r1-5.test.ts`.

- **E6-serialization-assets-r1-3** · low · `src/engine/core/serialization/ValueSerializer.ts:587` — Unresolved asset reference inside an array field is recorded without its slot, so resolvePendingAssets overwrites the whole array with one asset
  pendingAssetRefs entries for an unresolved asset or Sprite element in an array field carry no arrayIndex, so resolvePendingAssets assigns the resolved asset over the whole array field (or, for plain-object assets, is a no-op leaving the slot null) instead of filling slot i. Repro: `repros/WebEngineTS/E6-serialization-assets-r1-3.test.ts`.

- **E8-player-scripts-r1-1** · low · `src/engine/index.ts:173` — Public enums and classes that appear in the public API cannot be imported from "WebEngineTS": HideFlags, MeshTopology, IndexFormat, SubMesh
  src/engine/index.ts does not export the HideFlags enum, the MeshTopology and IndexFormat enums or the SubMesh class, although Mesh and EngineObject use them in public signatures, so consumers cannot import them from the package. Repro: `repros/WebEngineTS/E8-player-scripts-r1-1.test.ts`.

- **E8-player-scripts-r1-2** · low · `src/engine/index.ts:575` — Default export `WebEngineTS` namespace object lacks Space, LoadSceneMode, MemoryProfiler, ScriptableObject, LOD and others that the named exports provide
  The hand-built default `WebEngineTS` object in src/engine/index.ts omits many named exports (confirmed for Space; the reporter's key comparison also lists LoadSceneMode, ScriptableObject, LOD, MemoryProfiler and others), despite the doc comment promising all engine classes and enums. Repro: `repros/WebEngineTS/E8-player-scripts-r1-2.test.ts`.

- **E8-player-scripts-r1-3** · low · `src/player/player/PlayerRuntime.ts:271` — PlayerMetrics.timeToFirstFrameMs always overstates by at least 500 ms (it is stamped by the first 500 ms poll after 'running', not by a frame)
  PlayerMetrics.timeToFirstFrameMs is stamped with the time of the first 500 ms poll that sees Time.frameCount above the 'running' baseline, not with the frame itself, so it overstates the real first-frame time by up to one poll interval (0 to 500 ms). Repro: `repros/WebEngineTS/E8-player-scripts-r1-3.test.ts`.

- **E8-player-scripts-r1-4** · low · `scripts/shoot.mjs:35` — scripts/shoot.mjs hard-codes the old `testv/virtual-lab/e2e` Playwright path and fails in the current workspace layout
  scripts/shoot.mjs:35 resolves Playwright from the hard-coded `../../testv/virtual-lab/e2e` and has no fallback to `../virtual-lab/e2e` (or locate-playwright.mjs), so without SHOOT_PLAYWRIGHT_DIR it throws MODULE_NOT_FOUND in the testv-less workspace layout. Repro: `repros/WebEngineTS/E8-player-scripts-r1-4.test.ts`.

### WebEngineTSEditor

- **Ed1-sceneview-shell-r1-0** · high · `app/src/app/scene-view/space.ts:46` — Rotate handle drives X and Z rings backwards, and Local-space handles sit on mirrored axes (space.ts quaternion conjugation is wrong)
  engineQuatToThree/threeQuatToEngine in space.ts:46-52 use (x,-y,-z,w), but reflecting through z=0 requires (-x,-y,z,w), so handle orientation and rotate deltas are mirrored for X and Z rotations and correct only for pure Y. Repro: `repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-0.mjs`.

- **Ed1-sceneview-shell-r1-1** · high · `app/src/app/scene-view/transform-handles.ts:454` — Rotate/Scale drag that returns to the start pose writes nothing, so the object keeps its last pose with no undo entry and the scene is not marked unsaved
  Press E and turn Ctrl-snapped rings in 15 degree steps. Drag +15 degrees, so the object is written as rotated 15 degrees. Drag back to the 0 step and release. The proxy is back at its start pose, but the object stays at 15 degrees because the zero delta skips the write. The same happens with no snapping if the pointer returns to the exact press pixel. Scale does the same: with scale snap on, drag a box to 1.5, drag back to ratio 1, release. On release, _movedBetween(start) is false, so no undo entry is pushed. HistoryService.revision never changes, so DocumentService.dirty() stays false, and autosave and the unsaved prompt skip a scene that was actually changed. Ctrl+Z does not restore it.

- **Ed2-services-library-r1-1** · high · `app/src/app/services/play-mode.service.ts:315` — Closing or switching project while Play is on leaves play state alive; Stop then restores the OLD project's scene into the new project
  Project close, open and new (and newScene) never stop PlayModeService, so with Play on, Stop later clears the new project's scene and reloads the old project's pre-Play snapshot into it.

- **Ed1-sceneview-shell-r1-2** · medium · `app/src/app/scene-view/scene-view-controller.ts:484` — Scene-view pan (MMB / View tool) moves the content opposite to the mouse in both axes
  The pan case in scene-view-controller.ts adds right*dx and -dy*scale to the pivot, so the camera moves with the cursor and the content moves against it in both axes; the pivot should move by -right*dx and +up*dy. Repro: `repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-2.mjs`.

- **Ed1-sceneview-shell-r1-3** · medium · `app/src/app/viewport.service.ts:752` — Scene-view click and rectangle selection pick inactive GameObjects and disabled renderers, and they block the objects behind them
  Scene-view click picking raycasts scene.children recursively without filtering Object3D.visible, so inactive or renderer-hidden objects are returned as the nearest hit, selected, and block the objects behind them. Repro: `repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-3.mjs`.

- **Ed1-sceneview-shell-r1-4** · medium · `app/src/app/scene-view/selection-outline.ts:229` — Selection outline of a GameObject without its own mesh (a group/parent) draws the first descendant's geometry at the parent's transform
  For a selected object with no mesh of its own but mesh descendants, _draw (selection-outline.ts:229-231) draws the first descendant mesh's geometry with the parent's matrixWorld, without the child's local transform. The outline lands at the parent's pivot and the other children get no outline.

- **Ed2-services-library-r1-2** · medium · `app/src/app/services/commands.service.ts:331` — Duplicate of a child under a moved/rotated/scaled parent lands at the wrong place (world pose of the root-level copy is preserved)
  duplicate() in commands.service.ts:331 reparents the deserialized root-level copy with the world-preserving `transform.parent` setter instead of `setParent(p, false)`, so a clone of a child under a transformed parent gets its local values rewritten (parent at x=10, child local x=1 gives clone world 1, local -9) instead of landing on the original. Repro: `repros/WebEngineTSEditor/Ed2-services-library-r1-2.mjs`.

- **Ed2-services-library-r1-3** · medium · `app/src/app/services/settings.service.ts:204` — Rotate/Scale snap preferences are saved but never restored on startup, and Reset does not reset them
  SettingsService._apply (settings.service.ts:106) never calls rotateSnap.set or scaleSnap.set, so persisted rotate/scale snap values are not restored at startup and reset() does not restore their defaults.

- **Ed2-services-library-r1-4** · medium · `app/src/app/services/play-mode.service.ts:345` — Editor Play loop skips engine phases: Animator, ParticleSystem, Input, timed Destroy and the fixed-step Time.deltaTime
  The editor's Play loop (PlayModeService._loop) omits the engine loop's Animator._updateAll, ParticleSystem._updateAll, EngineObject._updatePendingDestroys, Time._beginFixedUpdate/_endFixedUpdate and Input._init/_resetFrame, so in editor Play Animator-driven animation, particles, input-driven Library scripts, timed Destroy and the fixed-step Time.deltaTime inside fixedUpdate do not behave as they do in the exported scenario.

- **Ed2-services-library-r1-5** · medium · `app/src/app/services/project.service.ts:511` — Browser-store (OPFS) projects become unreachable when 'removed from the list' or when the 11th project pushes them out of the recent list
  forgetRecent and the MAX_RECENTS eviction in _rememberOpfs delete only the IndexedDB recent row for kind 'browser' projects, leaving the OPFS folder orphaned with no listing or UI path to reopen or delete it, and with no confirmation or warning. Repro: `repros/WebEngineTSEditor/Ed2-services-library-r1-5.mjs`.

- **Ed1-sceneview-shell-r1-5** · low · `app/src/app/panels/hierarchy/hierarchy.component.ts:188` — Right-clicking a row of a multi-selection in the Hierarchy collapses the selection, so Delete/Duplicate/Cut/Copy act on one object
  Right-clicking an already-selected row in a multi-selection calls selection.select(target), which collapses the selection to that row, and Delete/Duplicate then act on [target] only (Cut/Copy act on the collapsed selection) instead of on every selected object. Repro: `repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-5.mjs`.

- **Ed1-sceneview-shell-r1-6** · low · `app/src/app/panels/inspector/inspector.component.ts:283` — Inspector rotation fields show a re-derived canonical Euler rather than what was typed, and every single-axis edit rewrites all three axes from rounded values
  The Inspector stores no Euler state: onRot rebuilds the quaternion from the 3-decimal-rounded Euler readback of the current rotation. Typed values are therefore canonicalised (Y=270 shows -90), a single-axis edit can rewrite the other axes (X=100 gives 80/90/180), and at the gimbal pole (X=90) typed Y and Z are lost. Repro: `repros/WebEngineTSEditor/Ed1-sceneview-shell-r1-6.mjs`.

- **Ed2-services-library-r1-6** · low · `app/src/app/services/project.service.ts:419` — Project panel tree root shows the OPFS folder UUID instead of the project name for browser projects
  _scan labels the folder-tree root with store.name, which for OpfsStore is the OPFS folder id, instead of the display name held in ProjectService.name(), so browser projects show a GUID as the root row. Repro: `repros/WebEngineTSEditor/Ed2-services-library-r1-6.mjs`.

### virtual-lab

- **P2-vl-frontend-r1-0** · medium · `frontend/src/app/pages/admin/scenario-meta-form/scenario-meta-form.component.ts:371` — Title saved trimmed but its edit is compared untrimmed, so the form stays dirty forever and blocks wizard submit
  The Метадані form saves title.trim() but retires/compares the edit with raw === against the refetched trimmed baseline, so a title with leading/trailing whitespace leaves the edit (and dirty()) set after a successful save.

- **P2-vl-frontend-r1-1** · medium · `frontend/src/app/pages/admin/scenario-publish/scenario-publish.component.ts:201` — Publish-tab approve omits the reviewed versionId, so the B6 'publish only the version you reviewed' guard is bypassed
  ScenarioPublishComponent.run() calls api.transition without currentVersion.id, so approve posts an empty body `{}` and the server's reviewed-version (B6) check is skipped on this path. Repro: `repros/virtual-lab/P2-vl-frontend-r1-1.spec.ts`.

- **P2-vl-frontend-r1-2** · low · `frontend/src/app/services/telemetry.service.ts:36` — Telemetry: a session start still in flight when endSession runs is never closed
  TelemetryService.endSession() returns early while the startSession POST is still in flight, and the POST then assigns sessionId, so that session is never ended. Overlapping startSession calls also overwrite the earlier id without an /end call. Repro: `repros/virtual-lab/r1-2.spec.ts`.

## Uncertain (17) — all confirmed by a second check (2026-12-03, code reading)

Correction to SC2-scenarios-r1-8: Br₂ (~193 kJ/mol) is stronger than F₂ (~159 kJ/mol), but I₂ (~151 kJ/mol) is weaker. So "weakest" is still wrong. SC2-r1-2 (ethane) repro: `sp3From1` flips `anyPerp` for the opposite axis and cancels the 60° phase. P1-r1-1 only affects views that read `category_label` directly.

### ScenarioCreator

- **SC2-scenarios-r1-0** · high · `Scenarios/AtomStructure/scripts/Scenario.ts:327` — AtomStructure: choosing an element far from the current one silently gives it the wrong neutron count (slider range change fires onChange and overwrites _neutrons)
  Start on H (neutron slider value 0, range 0..4), click carbon in the table. _select sets _neutrons=6, then slider.minValue = 2 re-clamps the stored value 0 to 2 and fires onValueChanged(2). The listener sets _neutrons=2 and calls _rebuild(). _neutronRow.set(6) is silent, so _neutrons stays 2. The final _rebuild() draws C with 2 neutrons. The panel shows 'Нейтронів (N): 2', 'Карбон-8 (ізотоп)' and mass number 8, while the slider handle reads 6. Expected: natural carbon-12, name 'Карбон', N=6. The reverse jump (Fe, value 30, range 26..34, then click H) fails the same way through the maxValue setter: _neutrons becomes 4 and the panel shows 'Гідроген-5 (ізотоп)'. It happens whenever the new range [n-4, n+4] excludes the old slider value, which is typical for table clicks. Arrow-key stepping mostly avoids it because neighbouring elements differ by only a few neutrons.

- **SC2-scenarios-r1-1** · medium · `Scenarios/Mechanics/scripts/Scenario.ts:188` — Mechanics: Space cannot resume a paused slide (toggle tests 'moving', which stays true while paused)
  Press Space: the block starts. Press Space again: it pauses. Press Space a third time: nothing happens, the block stays frozen. Only the 'Пуск' button resumes. The hint text 'Пробіл — пуск і пауза' promises a toggle.

- **SC2-scenarios-r1-2** · medium · `Scenarios/Molecules/scripts/data/molecules.ts:74` — Molecules: ethane is built in the eclipsed conformation although the comment and fact text say staggered
  Student opens C₂H₆. The fact line says 'показана найвигідніша, загальмована конформація' (the staggered, lowest-energy form). The model actually has H–C–C–H dihedral 0, so each hydrogen on C1 sits directly in front of one on C2. Expected: a 60° offset.

- **SC2-scenarios-r1-3** · medium · `Scenarios/GasTheory/scripts/helpers/GasSim.ts:259` — GasTheory: piston velocity is multiplied by TIME_COMPRESSION instead of divided, so compression adds no heat
  The code and comments (GasSim.ts:250-252, 323-324, Scenario thermostat doc) say that molecules bouncing off a moving piston gain speed, which is where adiabatic heating comes from. Dragging the volume slider from 100 % to 30 % gives a wall speed u of about 8e-20 m/s, against thermal speeds of about 500 m/s. The reflection v' = -v + 2u is then identical to a fixed wall and T never rises above the thermostat target. Expected: the wall speed in the simulated time base (about 5.8e2 m/s with these constants) and a visible temperature rise.

- **SC2-scenarios-r1-4** · low · `Scenarios/Circuits/scripts/Scenario.ts:124` — Circuits: Space toggles the switch but the 'Вимикач замкнено' toggle is not updated, so the next click does nothing
  Press Space: the circuit opens, but the UI toggle still shows 'on'. Click the toggle to close the circuit: it flips to off and calls onChange(false), which sets _closed=false (already false). The circuit stays open while the toggle now reads 'off'. The user needs a second click.

- **SC2-scenarios-r1-5** · low · `Scenarios/Crystals/scripts/helpers/LatticeBuilder.ts:28` — Crystals: NaCl at 5 cells generates 1331 ions but ATOM_CAPACITY is 1300, so 31 ions are silently dropped
  Select NaCl and set the lattice size slider to 5. The tiling produces 6³·... = 1331 positions (11×11×11 ions on the closed block), but only the first 1300 are drawn. The last ones in iteration order, on the far +X face and its edges, are missing, so the block has a visibly incomplete face and the readout says 'Атомів на екрані: 1300'. Expected 1331. Other structures at 5 cells fit (diamond 1166).

- **SC2-scenarios-r1-6** · low · `Scenarios/Optics/scripts/Scenario.ts:88` — Optics: arrow-key nudge moves a fixed step per frame, so speed depends on refresh rate
  Holding ← or → shifts the object distance by 0.12 per rendered frame. The header comment says it exists to cross d=f 'slowly enough to watch'. At 60 Hz the 23-unit range takes about 3.2 s, at 144 Hz about 1.3 s, at 30 Hz about 6.4 s. Expected a rate in units per second scaled by Time.deltaTime.

- **SC2-scenarios-r1-7** · low · `Scenarios/DNA/scripts/Scenario.ts:184` — DNA: 'Авто' button keeps the pause icon after switching mode with Tab or the tabs
  Press Авто so it reads 'Авто ⏸' and playback is running, then press Tab or click the 'Трансляція' tab. _setMode sets _auto=false and resets the step, but the button still says 'Авто ⏸', suggesting playback is running when it is stopped.

- **SC2-scenarios-r1-8** · low · `Scenarios/Molecules/scripts/data/molecules.ts:298` — Molecules: F₂ fact claims fluorine has the weakest bond of the halogens, but I₂ and Br₂ are weaker
  The F₂ card says 'Найкоротший зв'язок серед галогенів і водночас найслабший'. F–F is about 159 kJ/mol, while I–I is about 151 kJ/mol. Only F₂ against Cl₂ is anomalous. The Br₂ fact on the same screen says bonds weaken as the atom grows, which contradicts 'weakest' for F₂. The statement is factually wrong for a student's source of truth.

### WebEngineTSEditor

- **Ed2-services-library-r1-0** · high · `app/src/app/services/commands.service.ts:802` — Save / Save As / Undo / Delete are not gated on Play: Ctrl+S during Play writes the simulated world over the scene file and marks it clean
  Save, Save As, Undo, Redo, Delete and Duplicate are not gated on Play, so Ctrl+S during Play serializes the live simulated scene into the scene file and marks the document clean, while Stop restores the pre-Play scene in the editor.

### virtual-lab

- **P1-vl-backend-r1-0** · medium · `backend/routes/bulk.js:42` — Bulk delete and set-category skip the F-R1 live-key re-check, so a revoked moderator key keeps deleting
  A moderator key is compromised. POST /api/scenarios/bulk is sent with 100 ids and action 'delete'. The route runs one transaction per id. An admin revokes the key after id #1 has been processed. Ids #2..#100 are still deleted, along with their version rows, and the revoked key still gets audit rows. Expected: 403 'Ключ відкликано' for every remaining id. Every other write route calls requireLiveKey(db, principal) first (catalog-admin DELETE, categories, ownership, versions, and applyTransition for bulk approve/unpublish). The 'delete' and 'set-category' actions do not, and key-revocation-race.test.js never covers bulk.

- **P1-vl-backend-r1-1** · medium · `backend/routes/catalog-admin.js:162` — PUT /api/catalog/:id changes a scenario's category but leaves scenarios.category_label stale (always for authors)
  An author owns scenario X in category 'physics' (label 'Фізика') and PUTs {category:'biology'}. categoryLabel is forced to undefined for authors, and addField skips undefined, so category_label stays 'Фізика'. The row is now category='biology', category_label='Фізика'. GET /api/admin/scenarios, the moderation queue and the admin scenario list read the scenario's own category_label column. They show 'Фізика' for a biology scenario, and the filter chips label the biology slug 'Фізика'. A moderator PUT with only {category:'<known slug>'} and no categoryLabel does the same. The public catalog is unaffected because it uses COALESCE(c.label, s.category_label). POST /api/catalog and bulk 'set-category' both set the label correctly. Expected: category_label follows the target category's label.

- **P1-vl-backend-r1-2** · low · `nginx/editor.conf:14` — nginx /editor redirect uses $scheme, so behind a TLS-terminating proxy it downgrades the browser to http
  The stack runs behind the admin's own TLS proxy, which is the arrangement P5d targets. Every request reaches nginx on :80 with X-Forwarded-Proto: https. A user opens https://lab.example/editor without the trailing slash. editor.conf answers 301 to $scheme://$http_host/editor/, and $scheme is 'http' there, so the Location header is http://lab.example/editor/. The browser leaves HTTPS. If HSTS is not yet cached, the editor and its publish-bearer token load over cleartext or hit mixed content. REQUIRE_HTTPS refuses credentials only on the API side, so the editor's /api calls can fail with https_required. Expected: https://lab.example/editor/.

- **P1-vl-backend-r1-3** · low · `backend/scripts/import-release-assets.mjs:238` — import-release-assets publishes and registers a manifest even when some asset objects are missing, and exits 0
  A release manifest lists an object that is not on disk. The loop pushes 'missing object …' to problems and `continue`s, leaving holder.url unrewritten (for example '../objects/aa/x.js'). The manifest is still written to staging at line 256, counted as imported, copied into /srv/assets, and registered as manifest_url on the catalog row via PUT. The script ends with exit code 0 because process.exit(1) only fires when imported.length === 0. The viewer's ?stream=1 path then loads a manifest whose asset URLs 404 or contain a '../' that resolves outside /a/objects. A CI or ops run reports success, and the previous good manifest at /a/<id>.json is overwritten by the broken one. Expected: refuse the scenario, leave the existing manifest untouched, and exit non-zero.

- **P1-vl-backend-r1-4** · low · `backend/routes/catalog-admin.js:83` — POST /api/catalog accepts any string as scenario id, but LTI launch and the player URL need a slug
  A moderator creates a scenario with id 'Моя лаба 1' or 'Lab 1' through POST /api/catalog, which only checks that it is a string of at most 100 characters. The row is approved and published. A teacher picks it through LTI Deep Linking. The deep-link response puts custom.scenario_id='Lab 1' in the content item, because requirePublishedScenario only checks that the row exists. Every student launch then fails: scenarioIdFrom rejects the id against /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, returns null, and parseLaunchClaims throws 400 'Для цього завдання не вибрано лабораторну'. The same id also yields an unencoded or odd /play/:id URL. from-archive enforces SCENARIO_ID_PATTERN, but POST /api/catalog does not, even though init.sql documents ids with a space as an earlier source of broken /play URLs.

- **P1-vl-backend-r1-5** · low · `backend/auth.js:240` — The documented .env.example placeholder ADMIN_TOKEN is accepted as a live moderator credential
  An operator on Linux or macOS runs `cp .env.example .env && docker compose up -d`, which is the obvious path because install.ps1 only helps on Windows. ADMIN_TOKEN is the public literal 'change-me-before-deploying'. DB_PASSWORD has the same placeholder. The backend starts normally and logs only a length warning (26 < 32). resolvePrincipal treats `Authorization: Bearer change-me-before-deploying` as a moderator, so anyone who can reach the port can create keys, publish and delete scenarios, and run storage GC. Expected: refuse to enable the bootstrap token while it equals the shipped placeholder, as install.ps1:239 already treats it as unset.

- **P2-vl-frontend-r1-3** · low · `frontend/src/app/pages/viewer/viewer.component.ts:413` — Admin draft previews are counted as student launches in telemetry
  A ?draft= preview of a scenario that is already published (a pending new version) still calls telemetry.startSession and inserts a scenario_sessions row. Previews of never-published draft, in-review or rejected scenarios are rejected by the backend's PUBLIC_ROW check, so the claim does not hold for them.
