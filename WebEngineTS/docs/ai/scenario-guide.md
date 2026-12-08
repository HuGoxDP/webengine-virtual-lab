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
    Mesh, StandardMaterial, Color, Vector2, Vector3, Quaternion, Time, Debug,
    Canvas, RectTransform, UIText,
} from "WebEngineTS";

export default class SpinningCube extends ScenarioBehaviour {
    private _cube!: GameObject;
    private _fps!: UIText;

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

        const hud = new GameObject("HUD");
        hud.addComponent(Canvas);
        const labelObject = new GameObject("FPS Label");
        labelObject.transform.setParent(hud.transform, false);
        const rect = labelObject.addComponent(RectTransform);
        rect.anchorMin = new Vector2(0, 0);   // UI is Y-down: (0, 0) is the top-left corner
        rect.anchorMax = new Vector2(0, 0);
        rect.pivot = new Vector2(0, 0);
        rect.anchoredPosition = new Vector2(12, 12);
        rect.sizeDelta = new Vector2(160, 32);
        this._fps = labelObject.addComponent(UIText);
        this._fps.fontSize = 22;
        this._fps.color = Color.white;

        Debug.log("SpinningCube ready");
    }

    override update(): void {
        this._cube.transform.rotate(new Vector3(0, 90 * Time.deltaTime, 0));
        this._fps.text = `FPS ${Math.round(1 / Math.max(Time.unscaledDeltaTime, 1e-6))}`;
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

## Things a first scenario gets wrong

- **Lighting.** A lit material renders black without light. Add a `DirectionalLight` (as above) and, to keep
  shadow sides from going pitch black, an `AmbientLight`: `go.addComponent(AmbientLight).intensity = 0.3`.
  No `Camera` tagged `MainCamera` means nothing renders at all.
- **Parenting.** `child.transform.setParent(parent.transform, worldPositionStays = true)`. The default keeps the
  world pose; pass `false` to keep the local values, which is what a UI child under a `Canvas` wants.
- **Loading assets.** The type comes first: `await Resources.load(Texture2D, "earth.png")` (path is relative to
  `assets/`). It throws if the asset is missing.
- **UI uses Y-down.** `anchorMin`/`anchorMax` `(0, 0)` is the top-left corner and a larger `anchoredPosition.y`
  moves an element down. The FPS label in the scenario above is the pattern: a `Canvas` object, a child with a
  `RectTransform`, then `UIText`. Rule: the element's `pivot` point sits `anchoredPosition` away from the anchor
  point, so use the same value for anchor and pivot to pin an edge: bottom-centre is anchor and pivot `(0.5, 1)`
  with `anchoredPosition (0, -20)` (the element's bottom edge 20 above the bottom); top-right is `(1, 0)` with `(-20, 20)`.
- **Colours are copies.** `material.color` returns a clone and the setter copies, so `material.color.r = 1` or
  `Color.Lerp(a, b, t, material.color)` changes nothing. Assign: `material.color = Color.Lerp(a, b, t)`.
- **Defaults.** `Mesh.createSphere()` has radius 0.5 (diameter 1), `createCube()` edge 1, `createPlane()` is 1 x 1 (width, height) in the XZ plane facing +Y, so scale it or pass the size for a floor. `UIText` is left/top aligned.
- **Hiding.** `go.setActive(false)` hides the object and its children and stops their updates; `activeSelf` is the object's own flag, `activeInHierarchy` is also false when a parent is inactive.

## Button, text alignment, keys

```ts
const buttonObject = new GameObject("Grow Button");
buttonObject.transform.setParent(hud.transform, false);        // hud: the Canvas object
const r = buttonObject.addComponent(RectTransform);
r.anchorMin = new Vector2(0.5, 1); r.anchorMax = new Vector2(0.5, 1);   // bottom-centre
r.pivot = new Vector2(0.5, 1); r.anchoredPosition = new Vector2(0, -20);
r.sizeDelta = new Vector2(160, 44);
const button = buttonObject.addComponent(Button);   // paints its own rounded rect and centred caption
button.text = "Grow";
button.normalColor = new Color(0.2, 0.5, 0.9, 1);   // also highlightedColor, pressedColor, textColor
button.onClick.addListener(() => this.grow());      // UIEvent<void>; removeListener(fn) undoes it

label.alignment = TextAlignment.Center;             // horizontal: Left | Center | Right
label.verticalAlignment = VerticalAlignment.Middle; // vertical: Top | Middle | Bottom (Unity TextAnchor.MiddleCenter)

// in update():
if (Input.getKeyDown(KeyCode.Space)) this.grow();   // true on the frame the key went down
```

- `KeyCode` members are DOM `KeyboardEvent.code` names: letters are `KeyCode.KeyN` (not `KeyCode.N`), digits
  `KeyCode.Digit1`, plus `KeyCode.Space`, `KeyCode.Enter`, `KeyCode.ArrowLeft`.
- A `Button` needs no `UIImage` or child `UIText`. Its `normalColor` (default dark grey) is drawn over a
  `UIImage` added before it on the same object, so that tint is hidden, and `transition` defaults to `SelectableTransition.None`, so `targetGraphic`
  does nothing. To build a button from a `UIImage` plus a child `UIText` instead, set
  `transition = SelectableTransition.ColorTint` and `targetGraphic = image`; `colors` then overwrite `image.color`
  per state.
- Enter and Space also activate the focused control (a clicked button keeps focus), firing `onClick` too. Bind
  a different key, or set `EventSystem.keyboardNavigation = false`, when keys do what the button does.
- `Input.getAxis("Horizontal" | "Vertical")` is smoothed WASD/arrow input; `getAxisRaw` is the instant -1/0/1.

## Slider and Toggle

```ts
import { GameObject, RectTransform, Slider, Toggle, Vector2 } from "WebEngineTS";

/** A speed slider and a pause toggle under `hud` (the Canvas object). */
export function addControls(hud: GameObject, onSpeed: (value: number) => void): { slider: Slider; toggle: Toggle } {
    const sliderObject = new GameObject("Speed Slider");
    sliderObject.transform.setParent(hud.transform, false);
    const sliderRect = sliderObject.addComponent(RectTransform);
    sliderRect.anchorMin = new Vector2(0, 0); sliderRect.anchorMax = new Vector2(0, 0);   // top-left, Y-down
    sliderRect.pivot = new Vector2(0, 0); sliderRect.anchoredPosition = new Vector2(12, 60);
    sliderRect.sizeDelta = new Vector2(200, 24);
    const slider = sliderObject.addComponent(Slider);
    slider.minValue = 0;
    slider.maxValue = 10;
    slider.onValueChanged.addListener(onSpeed);
    slider.setValueWithoutNotify(5);                 // initial state: the listener does not run

    const toggleObject = new GameObject("Pause Toggle");
    toggleObject.transform.setParent(hud.transform, false);
    const toggleRect = toggleObject.addComponent(RectTransform);
    toggleRect.anchorMin = new Vector2(0, 0); toggleRect.anchorMax = new Vector2(0, 0);
    toggleRect.pivot = new Vector2(0, 0); toggleRect.anchoredPosition = new Vector2(12, 100);
    toggleRect.sizeDelta = new Vector2(24, 24);
    const toggle = toggleObject.addComponent(Toggle);
    toggle.onValueChanged.addListener(paused => sliderObject.setActive(!paused));   // hides the slider while ticked
    return { slider, toggle };
}
```

`slider.value = v` fires `onValueChanged` only when the clamped value actually changes; `setValueWithoutNotify(v)` never
fires it (use it to reflect state, so a listener that writes the value cannot loop). `Toggle` has the same pair:
`isOn` and `setIsOnWithoutNotify`. This file is `docs/ai/example-scenario/scripts/Controls.ts`; it is a helper, not a second scenario.

## Build and run

```
cd ScenarioCreator
npm run build -- --scenario <Name>      # ReleaseScenarios/<Name>.zip
```

An AI assistant builds and runs any scenario folder (also one outside `Scenarios/`) with the
WebEngineTS-Agent tools, as the MCP server `webengine` or the `wetools` CLI: `scenario_build` (does it
compile?), `scenario_run` (`frames`, `shots`), then `scene_tree` / `query` / `inspect` / `logs` in an open
session. Errors come back as `diagnostics` with `scripts/<File>.ts:<line>`. The engine does not
depend on that repo; this is only a pointer.

### Driving a scenario (AI tools)

Start the server with `--caps control,test,profile,mutate` (each optional) to get more tools:

- `control`: `pause`, then `step {n}` runs whole frames deterministically; `input {events}` sends key presses and
  `click {id}` clicks a UI object (path or ref) while paused; `resume` continues. Check the effect with `inspect` / `logs`.
- `test`: `scenario_test {src}` packs `tests/*.ts` (see "Tests for a scenario") and returns pass / fail per test with
  `tests/File.ts:line`; `name` runs one.
- `profile {frames}`: a compact timing summary. `mutate` (off unless asked for): change a field or call a script method
  in the live scene to try a fix before editing the code; the result carries the `before` value that undoes it.


### Check UI at runtime

`inspect` on a UI object's path (e.g. `HUD/FPS Label`) shows its `text`; `query {with:["UIText"]}`
finds every label.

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

## Tests for a scenario (ScenarioTest)

A scenario can carry tests that a host runs against the live scene. Put them in `tests/*.ts` next to
`scripts/`; they are compiled and packed with the scenario, and they are loaded only when the host opened
the runtime bridge, so a student's run never sees them.

```ts
import { ScenarioTest, UIText } from "WebEngineTS";

ScenarioTest.define("start button spawns an enemy", async t => {
    await t.frames(5);                       // whole frames, deterministic (the loop is held paused)
    await t.click("UI/StartButton");         // path or n<id> ref; a refused click fails the test
    await t.press("Space");                  // KeyCode value; held one frame, released one frame
    t.expect(t.find("HUD/Label").getComponent(UIText)!.text).toBe("Score: 10");   // read a component
    t.expect(t.find("Enemy").activeSelf).toBeTruthy();
    t.expect(t.find("Player").transform.position.y).toBeCloseTo(1, 2);
    t.expect(score).toBe(10);
});
```

What `t` offers:

- `await t.frames(n: number)`: runs `n` whole frames.
- `await t.waitFor(pred: () => boolean, { maxFrames = 600, label }?)`: runs one frame at a time until `pred()` is
  true and returns the frames waited (0 when it is already true). Not true after `maxFrames` frames: the test
  fails with `waitFor "<label>" not true after N frames`. Frames come out of the run's budget, so the run's cap
  (`maxFrames` of `runTest`) ends it as `timeout` first when smaller. A throwing `pred` ends the test as `error`.
- `await t.press(key: string, hold = 1)`: a `KeyCode` value such as `"Space"` or `"KeyN"`, held `hold` frames.
- `await t.click(path: string)`: clicks the UI element at a hierarchy path or `n<id>` ref.
- `t.find(path: string): GameObject`: a hierarchy path like `"HUD/Label"`; fails the test when nothing is there.
  Read a component from the result with `getComponent(UIText)!.text`.
- `t.expect(actual: unknown)`: an expectation, below.

`t.expect(v)` has `toBe` (Object.is), `toBeCloseTo(n, digits = 2)` and `toBeTruthy`. A test ends as `pass`,
`fail` (an expectation missed: message, expected, actual, stack), `error` (the body threw) or `timeout`
(more than 3600 frames, or 30 s; `runTest(name, { maxFrames })` changes the frame cap). Test files import
scripts by relative path (`../scripts/Player.js`). The host lists them with the bridge's `tests()` and runs
one with `runTest(name)`; `profile(frames)` returns a compact timing summary.

With `RuntimeBridge.enable({ write: true }) ` the host may also change the scene: `set("Lamp/PointLight.intensity", 2)`,
`call(ref, "Game.Hero", "bump", [1])` (public methods of your own scripts only), `addComponent`, `removeComponent`.
Each returns a diff whose `before` side undoes it; without the write flag all of them answer `locked`.

## Do and do not

- Do read `llms-full.txt` before using a method you remember from Unity.
- Do not import `three`, touch `window`/`document` for rendering, or embed benchmark harnesses.
- Do not assume a missing Unity API exists: check `unity-map.md`, and report real gaps instead of working around them silently.
