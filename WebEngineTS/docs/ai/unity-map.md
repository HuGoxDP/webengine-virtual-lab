# Unity to WebEngineTS

Verified against the `src/engine/index.ts` exports and `llms-full.txt` for engine 0.3.0.
"missing" means the engine exports nothing equivalent: do not invent it, work around it or ask.
Import everything from `"WebEngineTS"`. Never import `three`.

## Naming rules that differ from Unity

- Instance methods and properties are camelCase: `go.getComponent(Camera)`, `go.setActive(true)`, `transform.position`.
- Static `EngineObject` and `GameObject` helpers keep Unity's PascalCase: `EngineObject.Instantiate`, `EngineObject.Destroy`, `GameObject.Find`.
- A component class is passed as the constructor: `addComponent(Camera)`, not `addComponent<Camera>()`.
- `Transform.rotate` and `translate` take a `Vector3`, not three numbers. `Vector3.distanceTo(other)` replaces `Vector3.Distance(a, b)`.
- `Input.getKey` takes a `KeyCode` value (a string).
- Screen, viewport and UI (`RectTransform`) coordinates are Y-down, unlike Unity's UI.
- The world is left-handed with +Z forward, like Unity.
- Subclasses that override a lifecycle method need the `override` keyword (`noImplicitOverride` is on).

## Map

| Unity | WebEngineTS | Notes |
|---|---|---|
| `GameObject` | `GameObject` | `new GameObject("Name")`; `tag`, `layer`, `transform`, `activeSelf`, `setActive`, `addComponent`, `getComponent`, `getComponentInChildren`, `getComponentsInChildren`, `GameObject.Find`, `GameObject.FindGameObjectsWithTag`, `sendMessage`. missing: `FindWithTag` (single): use `FindGameObjectsWithTag(tag)[0]`. |
| `Transform` | `Transform` | `position`, `rotation`, `localPosition`, `localRotation`, `localScale`, `eulerAngles`, `parent`, `setParent`, `getChild`, `childCount`, `lookAt`, `rotate(Vector3)`, `translate(Vector3)`, `forward`/`right`/`up`, `transformPoint`, `find`. |
| `Component` | `Component` | `gameObject`, `transform`, `getComponent*`, `compareTag`. |
| `Behaviour` | `Behaviour` | `enabled`, `isActiveAndEnabled`. |
| `MonoBehaviour` | `ScriptableBehaviour` | Lifecycle is lower-case: `awake`, `start`, `update`, `fixedUpdate`, `lateUpdate`, `onDestroy`; `onEnable`/`onDisable` are protected hooks. Coroutines: `startCoroutine(function* () { yield new WaitForSeconds(1); })`, `stopCoroutine`. |
| scenario entry class | `ScenarioBehaviour` | Not a component: no Transform. One per scenario, default export; `awake` may be async. `reportResult({ score })` reports to the host. |
| `ScriptableObject` | `ScriptableObject` | |
| `UnityEngine.Object` | `EngineObject` | `EngineObject.Instantiate(obj)`, `EngineObject.Destroy(obj, delay?)`, `EngineObject.DontDestroyOnLoad`, `EngineObject.FindObjectOfType(Type)`, `FindObjectsOfType`. missing: a global Instantiate or Destroy function (use the statics above). |
| `Time` | `Time` | `deltaTime`, `fixedDeltaTime`, `time`, `timeScale`, `unscaledDeltaTime`, `unscaledTime`, `frameCount`, `smoothDeltaTime`, `realtimeSinceStartup`. |
| `1f / Time.unscaledDeltaTime` (FPS) | `1 / Time.unscaledDeltaTime` | No `fps` property; guard against 0 on the first frame. |
| `Input` | `Input` | `getKey`, `getKeyDown`, `getKeyUp`, `getMouseButton*`, `mousePosition`, `mouseDelta`, `mouseScrollDelta`, `anyKey`, `lockCursor`/`unlockCursor`. `getAxis`/`getAxisRaw` for Horizontal and Vertical (WASD and arrows). Also `Gamepad` and `Touch`. |
| `KeyCode` | `KeyCode` | Enum of DOM `KeyboardEvent.code` values: `KeyCode.KeyN` (not `N`), `KeyCode.Digit1`, `KeyCode.Space`, `KeyCode.ArrowLeft`. |
| `Resources` | `Resources` | `load`, `loadAsync`, `tryLoad`, `loadAll`, `exists`, `getUrl`, `release`. Reads the scenario archive (`assets/`). |
| `Debug` | `Debug` | `Debug.log`, `warn`, `error`, `assert`. Host-only log capture: `Debug.capture` (see AGENTS.md). missing: `DrawLine`, `LogFormat`, `LogException`. |
| `SceneManager` | `SceneManager` | `loadScene(name, LoadSceneMode?)`, `createScene`, `activeScene`, `getSceneByName`, `unloadScene`, events `onSceneLoaded`, `onSceneUnloaded`, `onActiveSceneChanged`. missing: loading by build index. |
| `Scene` | `Scene` | `name`, `getRootGameObjects`, `findGameObject`, `findObjectOfType`. |
| `Physics` | `Physics` | `Physics.raycast(ray, hitInfo?, maxDistance?)` returns a boolean and fills the `RaycastHit` you pass in (no `out`). `gravity`, `overlapSphere`, `checkSphere`. missing: `RaycastAll`, `BoxCast`, `SphereCast`, `OverlapBox`, a layer-mask argument. |
| `Rigidbody` | `Rigidbody` | `mass`, `drag`, `useGravity`, `isKinematic`, `velocity`, `addForce(.., ForceMode)`, `addTorque`. |
| `Collider` | `Collider`, `BoxCollider`, `SphereCollider`, `CapsuleCollider` | `isTrigger`, `sharedMaterial` (`PhysicMaterial`). missing: `MeshCollider`, `CharacterController`, 2D physics. |
| `OnCollisionEnter/Stay/Exit(Collision)` | `onCollisionEnter(collision: Collision)`, `onCollisionStay(collision: Collision)`, `onCollisionExit(collision: Collision)` | Public methods on a `ScriptableBehaviour` subclass; not exports, so they are not in `llms-full.txt`. `Collision` has `collider`, `gameObject`, `relativeVelocity`, `contacts`; on exit the velocity is zero and `contacts` empty. Delivered only to enabled scripts on active GameObjects, when neither collider is a trigger. |
| `OnTriggerEnter/Stay/Exit(Collider)` | `onTriggerEnter(other: Collider)`, `onTriggerStay(other: Collider)`, `onTriggerExit(other: Collider)` | Same delivery rules; used when either collider has `isTrigger`. |
| `Material` | `Material`, `StandardMaterial` | `color`, `mainTexture`, `setColor`, `setFloat`, `setTexture`, `shader`. `sharedMaterial` shares, `material` clones on first write. |
| `Shader` | `Shader` | `Shader.Find`, `Shader.create` for custom GLSL; built-ins `Shader.Standard`, `Unlit`, `Diffuse`. |
| `Camera` | `Camera` | `Camera.main` (tag `MainCamera`), `fieldOfView`, `orthographic`, `orthographicSize`, `nearClipPlane`, `farClipPlane`, `backgroundColor`, `clearFlags`, `cullingMask`, `viewport`, `worldToScreenPoint`, `screenPointToRay`, `targetTexture`. |
| `Light` | `Light`, `DirectionalLight`, `PointLight`, `SpotLight`, `AmbientLight` | `color`, `intensity`, `shadows`. One subclass per kind, not a `type` field. |
| `MeshFilter`, `MeshRenderer` | same names | `sharedMesh`, `sharedMaterial`. |
| `Mesh` | `Mesh` | `Mesh.createCube/Sphere/Plane/Quad/Cylinder/Capsule/Torus`. `createPlane` lies in XZ facing +Y. |
| `SpriteRenderer`, `LineRenderer` | same names | |
| `Texture2D` | `Texture2D` | `Cubemap` and `RenderTexture` also exist. |
| `Animator`, `Animation` | same names | `Animator` is a state machine over `AnimationClip`s with `setFloat`/`setBool`/`setTrigger`. |
| `AudioSource`, `AudioListener`, `AudioClip` | same names | `play`, `pause`, `stop`, `volume`, `loop`, `spatialBlend`. |
| `ParticleSystem` | `ParticleSystem` | |
| `Vector2/3/4`, `Quaternion`, `Matrix4x4`, `Color`, `Bounds`, `Rect`, `Ray` | same names | `Quaternion.euler(x, y, z)`, `Vector3.zero`. `Mathf` functions are lower-case: `clamp`, `lerp`, `smoothDamp`. |
| `Random` | `Random` | `Random.value` in [0, 1), `Random.range(a, b)` (float [a, b], integers [a, b)), `Random.seed(n)` for a repeatable sequence. |
| `Screen` | missing | Read `Camera.pixelWidth` / `pixelHeight`. |
| `Cursor` | missing | `Input.lockCursor()`, `unlockCursor()`, `Input.cursorLocked`. |
| `PlayerPrefs` | missing | Keep state in memory; report outcomes with `reportResult`. |
| `Gizmos` | missing | |
| `LayerMask` | missing | Layers are plain numbers (`go.layer`, `Camera.cullingMask`). |
| `Application` | `Application` | Host side: `loadScenarioFromBuffer`, `loadScenarioFromUrl`, `loadScenarioFromManifest`, `isPlaying`, `version`. Scenario code does not create it. |
| `Canvas`, `Text`, `Image`, `Button`, `Slider`, `Toggle` | `Canvas`, `UIText`, `UIImage`, `Button`, `Slider`, `Toggle` | `RectTransform` is Y-down. Also `ScrollRect`, `Dropdown`, layout groups. |
| `TextAnchor.MiddleCenter`, `TextAlignment` | `TextAlignment` + `VerticalAlignment` | Two separate `UIText` properties: `alignment = TextAlignment.Center` and `verticalAlignment = VerticalAlignment.Middle` (`Left/Center/Right`, `Top/Middle/Bottom`). No `MiddleCenter`. |
| `[SerializeField]`, `[Header]`, `[Range]` | `@SerializedField()`, `@Header()`, `@Range()` | Decorators; put `@Serializable()` on the class. |
| `[RequireComponent]` | missing | |
| Cinemachine | `CinemachineBrain`, `CinemachineVirtualCamera` and body/aim components | |
| `NavMesh`, `Terrain`, `VideoPlayer`, `TrailRenderer` | missing | |
| `Profiler` | `Profiler`, `MemoryProfiler`, `Benchmark` | Host tools; a scenario must not embed them. |
