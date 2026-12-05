# Writing a scenario

A scenario is TypeScript that the engine runs inside a host page or player. It imports only from
`"WebEngineTS"`. This guide is the shortest path to one that runs; the API is in `llms-full.txt`,
Unity equivalents in `unity-map.md`.

## Folder layout

The ScenarioCreator repo compiles every folder under `Scenarios/` (production) or `TestScenarios/`
(never published) that contains a `scripts/` folder.

```
Scenarios/<Name>/
  scripts/                  TypeScript; exactly ONE class extends ScenarioBehaviour
    Scenario.ts             the entry point (default export)
    helpers/*.ts            optional, imported with relative paths
  assets/                   optional; copied verbatim into the archive, read with Resources
  scenario.meta.json        optional: id, name, description, version, category
```

`docs/ai/example-scenario/` in this package is exactly this layout and is the scenario below.

## Rules the build enforces

- Exactly one `class X extends ScenarioBehaviour` in `scripts/`; zero or two is a build error. It must be the module's **default export**.
- Compiled with `strict`, `noImplicitOverride`, target ES2020, ES modules. Override lifecycle methods with `override`.
- Relative imports only between your own files. `"WebEngineTS"` stays a bare specifier; the host resolves it.
- The build writes `manifest.json` (`manifestVersion`, `id`, `name`, `version`, `entryPoint: "Scenario.js"`) into the ZIP; do not hand-write it.
- `scenario.meta.json` `id` is the catalogue slug. Without the file it is the folder name, slugified.

## Minimal runnable scenario

`scripts/Scenario.ts`:

```ts
import {
    ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer,
    Mesh, StandardMaterial, Color, Vector3, Quaternion, Time, Debug,
} from "WebEngineTS";

export default class SpinningCube extends ScenarioBehaviour {
    private _cube!: GameObject;

    override async awake(): Promise<void> {
        const cameraObject = new GameObject("Main Camera");
        cameraObject.tag = "MainCamera";
        cameraObject.addComponent(Camera);
        cameraObject.transform.position = new Vector3(0, 1.5, -4);
        cameraObject.transform.lookAt(Vector3.zero);

        const sun = new GameObject("Sun");
        sun.addComponent(DirectionalLight);
        sun.transform.rotation = Quaternion.euler(50, -30, 0);

        this._cube = new GameObject("Cube");
        this._cube.addComponent(MeshFilter).sharedMesh = Mesh.createCube();
        const material = new StandardMaterial();
        material.color = new Color(0.9, 0.3, 0.2, 1);
        this._cube.addComponent(MeshRenderer).sharedMaterial = material;

        Debug.log("SpinningCube ready");
    }

    override update(): void {
        this._cube.transform.rotate(new Vector3(0, 90 * Time.deltaTime, 0));
    }
}
```

`scenario.meta.json`:

```json
{
  "id": "example-spinning-cube",
  "name": "Spinning Cube",
  "description": "Minimal runnable scenario: a camera, a light and a rotating cube.",
  "version": "1.0.0",
  "category": "demo"
}
```

Lifecycle: `awake` (may be async) once, `start` once, then each frame `fixedUpdate` (0 to N times),
`update`, `lateUpdate`; `onDestroy` at unload. The scenario builds its own scene in `awake`: create a
`Camera` tagged `MainCamera`, otherwise nothing renders.

## Build and run

```
cd ScenarioCreator
npm run build -- --scenario <Name>      # ReleaseScenarios/<Name>.zip
```

A host loads the ZIP: `await app.loadScenarioFromBuffer(zipArrayBuffer)` (also
`loadScenarioFromUrl`, `loadScenarioFromManifest`). Scripts run as `blob:` modules, so the page
needs `script-src blob:`.

## Seeing what ran (hosts and tools)

Two host-side facilities exist so an assistant can observe a scenario instead of guessing. Both are
closed unless the host opens them before scenario scripts run, and a scenario cannot open them.

```ts
import { Debug, RuntimeBridge } from "WebEngineTS";

Debug.capture.allowHost();   // host only: opens the lock; false once scenario code already runs
Debug.capture.start(1000);   // ring of the last 1000 console lines and uncaught errors
// ... load and run the scenario ...
const { entries, nextSeq, dropped } = Debug.capture.read(0);   // entries newer than seq 0

RuntimeBridge.enable();      // opens the lock itself, publishes globalThis.__webengine_bridge__
RuntimeBridge.lockHost();    // player/host: freeze the lock so no later code can open it
```

`__webengine_bridge__` (version 1) is read-only; every method answers `{ ok: true, value }` or
`{ ok: false, code, message }` and never throws: `tree({ depth, limit })`, `get(id)` (id is a
hierarchy path such as `Root/Child[2]`), `logs(sinceSeq)`, `capture("png" | "jpeg")` (a data
string), `memory()`, `types()`, `build()`. A closed bridge answers `code: "locked"`.

Scenario code uses plain `Debug.log` / `warn` / `error`; never opens, starts or reads capture.

## Do and do not

- Do read `llms-full.txt` before using a method you remember from Unity.
- Do not import `three`, touch `window`/`document` for rendering, or embed benchmark harnesses.
- Do not assume a missing Unity API exists: check `unity-map.md`, and report real gaps instead of working around them silently.
