import { Vector3, ScriptableBehaviour, Time, Color, GameObject, Camera, CameraClearFlags, DirectionalLight, Mesh, StandardMaterial, InstancedMeshRenderer, Quaternion, MeshFilter, MeshRenderer, PointLight, AmbientLight, Texture2D, GraphicsPowerPreference, Application, Resources, Transform, RenderSettings, Benchmark } from 'WebEngineTS';

// path: benchmarks/scenes/Rotator.ts
/**
 * Spins its Transform at a fixed angular velocity every frame.
 *
 * Exercises the per-frame transform-mutation path — the exact workload the
 * dirty-flag transform optimization targets (Scene 1 in the paper). Set
 * {@link degreesPerSecond} after `addComponent` and before the loop starts.
 */
class Rotator extends ScriptableBehaviour {
    constructor() {
        super(...arguments);
        /** Angular velocity in degrees/second around each local axis. */
        this.degreesPerSecond = new Vector3(0, 45, 0);
    }
    update() {
        const dt = Time.deltaTime;
        Rotator._tmp.set(this.degreesPerSecond.x * dt, this.degreesPerSecond.y * dt, this.degreesPerSecond.z * dt);
        this.transform.rotate(Rotator._tmp);
    }
}
Rotator._tmp = new Vector3();

// path: benchmarks/scenes/common.ts
//
// Shared helpers for the deterministic benchmark scenes.
/**
 * Deterministic 32-bit PRNG (mulberry32). Seeded so every run of a scene
 * produces byte-identical content — a precondition for reproducible numbers.
 */
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
/**
 * Creates the main camera at a fixed position looking at a target.
 * Tagged `"MainCamera"` so {@link Camera.main} selects it.
 */
function createMainCamera(position, lookAt, background = new Color(0.01, 0.01, 0.06, 1)) {
    const go = new GameObject("Main Camera");
    go.tag = "MainCamera";
    const cam = go.addComponent(Camera);
    cam.clearFlags = CameraClearFlags.SolidColor;
    cam.backgroundColor = background;
    cam.fieldOfView = 60;
    go.transform.position = position;
    go.transform.lookAt(lookAt);
    return cam;
}
/** Adds a single directional key light so meshes are shaded. */
function addKeyLight() {
    const go = new GameObject("Key Light");
    const light = go.addComponent(DirectionalLight);
    light.intensity = 1.2;
    light.color = new Color(1.0, 0.98, 0.95, 1);
    go.transform.rotate(new Vector3(50, -30, 0));
}

// path: benchmarks/scenes/scene1Grid.ts
/**
 * Scene 1 — a grid of `N` cubes sharing one mesh and one material, of which a
 * fixed fraction rotate every frame. Isolates per-frame transform overhead.
 *
 * The grid, the rotating subset (every k-th object), and the spin speeds are
 * fully deterministic given `count` and `seed`.
 */
function buildProceduralGrid(opts = {}) {
    const count = Math.max(1, Math.floor(opts.count ?? 1000));
    const rotateFraction = opts.rotateFraction ?? 0.05;
    const spacing = opts.spacing ?? 1.5;
    const rng = mulberry32(opts.seed ?? 1337);
    // Shared mesh + material — mutations/instancing are not what this scene tests.
    const mesh = Mesh.createCube(1);
    const material = new StandardMaterial();
    material.albedoColor = new Color(0.55, 0.58, 0.65, 1);
    material.metallic = 0.1;
    material.smoothness = 0.5;
    // Rotate exactly every k-th object so the fraction is deterministic.
    const stride = Math.max(1, Math.round(1 / rotateFraction));
    const side = Math.ceil(Math.sqrt(count));
    const half = ((side - 1) * spacing) / 2;
    const dist = Math.max(12, side * spacing);
    // Instanced path: the entire grid renders in a single draw call.
    if (opts.instanced) {
        const go = new GameObject("Instanced Grid");
        const inst = go.addComponent(InstancedMeshRenderer);
        inst.mesh = mesh;
        inst.sharedMaterial = material;
        inst.count = count;
        const pos = new Vector3();
        for (let i = 0; i < count; i++) {
            const gx = i % side;
            const gz = Math.floor(i / side);
            pos.set(gx * spacing - half, 0, gz * spacing - half);
            inst.setInstanceTransform(i, pos, Quaternion.identity, Vector3.one);
        }
        createMainCamera(new Vector3(0, dist * 0.8, -dist), new Vector3(0, 0, 0));
        addKeyLight();
        return {
            label: `Scene 1 — grid N=${count} (instanced)`,
            objects: 1,
            extra: "1 draw call, static instances",
        };
    }
    let rotators = 0;
    for (let i = 0; i < count; i++) {
        const gx = i % side;
        const gz = Math.floor(i / side);
        const go = new GameObject(`Cube_${i}`);
        go.transform.position = new Vector3(gx * spacing - half, 0, gz * spacing - half);
        go.addComponent(MeshFilter).sharedMesh = mesh;
        go.addComponent(MeshRenderer).sharedMaterial = material;
        if (i % stride === 0) {
            const rot = go.addComponent(Rotator);
            rot.degreesPerSecond = new Vector3(0, 30 + rng() * 60, 0);
            rotators++;
        }
    }
    createMainCamera(new Vector3(0, dist * 0.8, -dist), new Vector3(0, 0, 0));
    addKeyLight();
    return {
        label: `Scene 1 — grid N=${count}`,
        objects: count,
        extra: `${rotators} rotating (~${((rotators / count) * 100).toFixed(1)}%)`,
    };
}

// path: benchmarks/scenes/scene2HighPoly.ts
/**
 * Scene 2 — a single high-polygon model. The paper used an imported 218k-vertex
 * GLB (load the real one via `?scenario=`); this asset-free variant generates a
 * procedural high-subdivision sphere with a matching triangle budget, so the raw
 * geometry workload is reproducible without shipping a large binary.
 *
 * `Mesh.createSphere(r, S)` uses widthSegments = S, heightSegments = S/2, so it
 * yields ~S² triangles; segments are derived as `sqrt(target)` and the reported
 * count is read back from the built mesh (never estimated).
 */
function buildHighPolyModel(opts = {}) {
    const targetTriangles = Math.max(2, Math.floor(opts.targetTriangles ?? 434000));
    const segments = Math.max(3, Math.round(Math.sqrt(targetTriangles)));
    const mesh = Mesh.createSphere(1, segments);
    const material = new StandardMaterial();
    material.albedoColor = new Color(0.8, 0.5, 0.3, 1);
    material.metallic = 0.2;
    material.smoothness = 0.6;
    const go = new GameObject("High-Poly Model");
    go.addComponent(MeshFilter).sharedMesh = mesh;
    go.addComponent(MeshRenderer).sharedMaterial = material;
    go.addComponent(Rotator).degreesPerSecond = new Vector3(0, 15, 0);
    createMainCamera(new Vector3(0, 0, -3), new Vector3(0, 0, 0));
    addKeyLight();
    const triangles = Math.round(mesh.triangles.length / 3);
    return {
        label: `Scene 2 — high-poly (${triangles.toLocaleString()} tris)`,
        objects: 1,
        extra: `sphere segments=${segments}`,
    };
}

// path: benchmarks/scenes/scene3Solar.ts
// Deterministic planet table (relative sizes/distances, not to physical scale).
const PLANETS = [
    { name: "Mercury", radius: 0.30, orbitRadius: 4.0, orbitDegPerSec: 47, spinDegPerSec: 20, color: new Color(0.60, 0.55, 0.50, 1) },
    { name: "Venus", radius: 0.55, orbitRadius: 5.5, orbitDegPerSec: 35, spinDegPerSec: 12, color: new Color(0.85, 0.70, 0.45, 1) },
    { name: "Earth", radius: 0.58, orbitRadius: 7.2, orbitDegPerSec: 30, spinDegPerSec: 60, color: new Color(0.25, 0.45, 0.80, 1) },
    { name: "Mars", radius: 0.42, orbitRadius: 9.0, orbitDegPerSec: 24, spinDegPerSec: 55, color: new Color(0.75, 0.35, 0.22, 1) },
    { name: "Jupiter", radius: 1.20, orbitRadius: 12.0, orbitDegPerSec: 13, spinDegPerSec: 90, color: new Color(0.80, 0.68, 0.52, 1) },
    { name: "Saturn", radius: 1.05, orbitRadius: 15.0, orbitDegPerSec: 9, spinDegPerSec: 80, color: new Color(0.85, 0.78, 0.60, 1) },
];
/**
 * Scene 3 — a Solar System educational scenario: a sun with point lighting and
 * six orbiting, spinning planets. The paper's version used PBR-textured planets
 * and a skybox; this variant uses procedural solid-color materials so the scene
 * is fully self-contained and deterministic (no external texture assets).
 *
 * Each planet is a child of an orbit pivot spun by a {@link Rotator}; the planet
 * itself spins via a second Rotator.
 */
function buildSolarSystem() {
    // Sun — emissive sphere.
    const sun = new GameObject("Sun");
    sun.addComponent(MeshFilter).sharedMesh = Mesh.createSphere(2, 48);
    const sunMat = new StandardMaterial();
    sunMat.albedoColor = new Color(0, 0, 0, 1);
    sunMat.emissionColor = new Color(1.0, 0.8, 0.3, 1);
    sun.addComponent(MeshRenderer).sharedMaterial = sunMat;
    sun.addComponent(Rotator).degreesPerSecond = new Vector3(0, 8, 0);
    // Point light at the sun.
    const lightGo = new GameObject("Sun Light");
    const pl = lightGo.addComponent(PointLight);
    pl.color = new Color(1.0, 0.95, 0.85, 1);
    pl.intensity = 2.5;
    pl.range = 200;
    // Low ambient fill.
    new GameObject("Ambient").addComponent(AmbientLight).intensity = 0.15;
    for (const p of PLANETS) {
        const pivot = new GameObject(`${p.name} Orbit`);
        pivot.addComponent(Rotator).degreesPerSecond = new Vector3(0, p.orbitDegPerSec, 0);
        const planet = new GameObject(p.name);
        planet.transform.parent = pivot.transform;
        planet.transform.localPosition = new Vector3(p.orbitRadius, 0, 0);
        planet.addComponent(MeshFilter).sharedMesh = Mesh.createSphere(p.radius, 32);
        const mat = new StandardMaterial();
        mat.albedoColor = p.color;
        mat.metallic = 0.0;
        mat.smoothness = 0.3;
        planet.addComponent(MeshRenderer).sharedMaterial = mat;
        planet.addComponent(Rotator).degreesPerSecond = new Vector3(0, p.spinDegPerSec, 0);
    }
    createMainCamera(new Vector3(0, 9, -20), new Vector3(0, 0, 0));
    return {
        label: "Scene 3 — Solar System",
        objects: PLANETS.length * 2 + 3,
        extra: "procedural, no external assets",
    };
}

// path: benchmarks/scenes/sceneKtx2.ts
/**
 * KTX2 fallback-verification scene: loads a Basis-compressed `.ktx2` texture and
 * displays it on a slowly rotating cube. The transcoder targets the GPU's native
 * compressed format (BC7 on desktop, ASTC/ETC2 on integrated/mobile). If the
 * texture renders (not black/magenta), transcoding succeeded on that GPU; the
 * overlay's "Tex VRAM" and "GPU" lines confirm the compressed footprint and device.
 */
async function buildKtx2Test() {
    const res = await fetch("/benchmarks/assets/ktx2-test.ktx2");
    if (!res.ok)
        throw new Error(`KTX2 fetch failed: HTTP ${res.status}`);
    const tex = await Texture2D.fromKTX2ArrayBuffer(await res.arrayBuffer());
    const go = new GameObject("KTX2 Cube");
    go.addComponent(MeshFilter).sharedMesh = Mesh.createCube(2);
    const mat = new StandardMaterial();
    mat.albedoTexture = tex;
    mat.metallic = 0;
    mat.smoothness = 0.2;
    go.addComponent(MeshRenderer).sharedMaterial = mat;
    go.addComponent(Rotator).degreesPerSecond = new Vector3(15, 25, 0);
    createMainCamera(new Vector3(0, 0, -5), new Vector3(0, 0, 0));
    addKeyLight();
    const vramMB = (tex._estimateVramBytes() / 1048576).toFixed(3);
    return {
        label: "KTX2 fallback test",
        objects: 1,
        extra: `KTX2 albedo → est. ${vramMB} MB VRAM (compressed)`,
    };
}

// path: benchmarks/scenes/sceneScenario.ts
/**
 * Loads and runs a real scenario ZIP (built by ScenarioCreator) via
 * {@link Application.loadScenarioFromUrl}, then reports it for benchmarking.
 *
 * This is the faithful reproduction of the paper's scenes — it runs the actual
 * deployed content (real models, textures, skybox, KTX2), exercising the real
 * scenario runtime instead of a procedural stand-in. The ZIP is self-contained
 * (assets are inside it), so only the ZIP itself needs to be served.
 *
 * `loadScenarioFromUrl` starts the engine loop internally, so the caller does
 * not need to build a scene or call `run()` for this path.
 *
 * @param app - the running Application.
 * @param url - URL of the scenario `.zip` (e.g. `/benchmarks/scenarios/scene3.zip`).
 * @param opts - `releaseArchive`: free the ZIP from the heap after load (paper's Scene 3 opt).
 */
async function buildScenario(app, url, opts = {}) {
    const scenario = await app.loadScenarioFromUrl(url);
    if (opts.releaseArchive) {
        // Free the compressed ZIP from the JS heap now that all assets are loaded
        // (the paper's releaseArchive optimization). No further asset loading is
        // possible after this.
        scenario.assets?.releaseArchive();
    }
    const name = decodeURIComponent(url.split("/").pop() ?? url);
    return {
        label: `Scenario: ${name}`,
        objects: 0,
        extra: `real scenario ZIP (models + textures)${opts.releaseArchive ? ", archive released" : ""}`,
    };
}

// path: benchmarks/run.ts
//
// Browser entry point for the reproducible benchmark suite.
// Bundled by benchmarks/rollup.config.mjs into benchmarks/run.js and loaded
// by benchmarks/index.html over an import map that resolves "WebEngineTS" to
// the standalone build in dist/.
//
// Configuration is via URL query parameters, e.g.:
//   index.html?scene=1&count=5000&warmup=120&samples=600&dpr=1&shaderWarmup=1
//   index.html?scene=2&tris=434000
//   index.html?scene=3
// Read config from the query string, falling back to the URL hash. Some static
// servers (notably `serve` with clean URLs) 301-redirect `/index.html` and drop
// the query string; a hash fragment (`#scene=1&count=5000`) survives redirects
// and is never sent to the server, so it always works.
const rawParams = location.search.length > 1 ? location.search : location.hash.slice(1);
const params = new URLSearchParams(rawParams);
const out = document.getElementById("out");
function qp(name, fallback) {
    return params.get(name) ?? fallback;
}
function log(line) {
    out.textContent += line + "\n";
}
function vramTotal(r) {
    return (r.memory.estimatedTextureVramBytes ?? 0)
        + (r.memory.estimatedGeometryVramBytes ?? 0)
        + (r.memory.estimatedRenderTargetVramBytes ?? 0);
}
function formatResult(r) {
    const ft = r.frameTimeMs;
    const mb = (bytes) => (bytes == null ? "—" : `${(bytes / 1048576).toFixed(1)} MB`);
    return [
        ``,
        `── ${r.label} ──`,
        `GPU:         ${r.gpu ?? "—"}`,
        `Load:        ${r.loadTimeMs.toFixed(1)} ms`,
        `FPS (avg):   ${r.fps.toFixed(1)}`,
        `CPU main:    ${r.cpuFrameMsMean.toFixed(2)} ms/frame (mean)`,
        `CPU phases:  fix ${r.phaseMsMean.fixedUpdate.toFixed(2)}  upd ${r.phaseMsMean.update.toFixed(2)}  late ${r.phaseMsMean.lateUpdate.toFixed(2)}  render ${r.phaseMsMean.render.toFixed(2)}  (ms)`,
        `First render:${r.firstRenderCpuMs.toFixed(2)} ms CPU (shader-stall frame)   Max first 10: ${r.maxFirst10Ms.toFixed(2)} ms`,
        `Frame time:  mean ${ft.mean.toFixed(2)}  median ${ft.median.toFixed(2)}  p95 ${ft.p95.toFixed(2)}  p99 ${ft.p99.toFixed(2)}`,
        `             max ${ft.max.toFixed(2)}  min ${ft.min.toFixed(2)}  stdDev ${ft.stdDev.toFixed(2)}  (ms)`,
        `JS heap:     ${mb(r.memory.jsHeapUsedBytes)}`,
        `Tex VRAM:    ${mb(r.memory.estimatedTextureVramBytes)}  (est.)`,
        `Geo VRAM:    ${mb(r.memory.estimatedGeometryVramBytes)}  (est.)`,
        `RT VRAM:     ${mb(r.memory.estimatedRenderTargetVramBytes)}  (est. shadow/post)`,
        `VRAM total:  ${mb(vramTotal(r))}  (est.)`,
        `GPU:         ${r.memory.gpuTextures ?? "—"} tex / ${r.memory.gpuGeometries ?? "—"} geo`,
        `Draw calls:  ${r.memory.drawCalls ?? "—"}   Triangles: ${(r.memory.triangles ?? 0).toLocaleString()}`,
    ].join("\n");
}
/** Short vendor tag derived from the unmasked GPU renderer string. */
function gpuTag(gpu) {
    if (!gpu)
        return "unknown-gpu";
    const g = gpu.toLowerCase();
    if (/(nvidia|geforce|rtx|gtx)/.test(g))
        return "nvidia";
    if (g.includes("intel"))
        return "intel";
    if (/(amd|radeon)/.test(g))
        return "amd";
    if (g.includes("adreno"))
        return "adreno";
    if (g.includes("mali"))
        return "mali";
    if (g.includes("apple"))
        return "apple";
    return (g.match(/[a-z0-9]+/)?.[0]) ?? "gpu";
}
/**
 * Warns when the actual GPU doesn't match what `?gpu=` requested — the WebGL
 * powerPreference hint is advisory and often overridden by the OS.
 */
function gpuMismatchWarning(requested, gpu) {
    if (!gpu)
        return null;
    const isIntegrated = /intel|uhd|iris|adreno|mali|apple|vivante|videocore/i.test(gpu);
    if (requested === "high-performance" && isIntegrated) {
        return "WARNING: requested the discrete GPU but got an integrated one. "
            + "In Windows: Settings > System > Display > Graphics > (add the browser) > "
            + "'High performance', then FULLY quit and reopen the browser.";
    }
    if (requested === "low-power" && !isIntegrated) {
        return "WARNING: requested the integrated GPU but got a discrete one. "
            + "Set the browser to 'Power saving' in Windows Graphics settings and fully restart it.";
    }
    return null;
}
/** Filename stem encoding the scene, its settings, the GPU, and a UTC time tag. */
function downloadBaseName(result) {
    const scenarioUrl = qp("scenario", "");
    const parts = [];
    if (scenarioUrl) {
        const name = (scenarioUrl.split("/").pop() ?? "scenario")
            .replace(/\.zip$/i, "").replace(/[^A-Za-z0-9]+/g, "-");
        parts.push("scenario", name);
    }
    else {
        const scene = qp("scene", "1");
        parts.push(`scene${scene}`);
        if (scene === "1") {
            parts.push(`N${qp("count", "1000")}`);
            if (qp("instanced", "0") === "1")
                parts.push("instanced");
            parts.push(qp("dirty", "0") === "1" ? "dirtyOn" : "dirtyOff");
        }
        else if (scene === "2") {
            parts.push(`tris${qp("tris", "434000")}`);
        }
    }
    if (qp("maxSize", "0") !== "0")
        parts.push(`max${qp("maxSize", "0")}`);
    if (qp("relArc", "0") === "1")
        parts.push("relArc");
    if (qp("relSrc", "0") === "1")
        parts.push("relSrc");
    if (qp("ktx2", "0") === "1")
        parts.push("ktx2");
    // Scene 1 already encodes dirty above; scenario runs need it too, otherwise
    // e.g. the full-stack row is indistinguishable from the same config without it.
    if (scenarioUrl)
        parts.push(qp("dirty", "0") === "1" ? "dirtyOn" : "dirtyOff");
    parts.push(qp("shaderWarmup", "0") === "1" ? "warm" : "nowarm");
    if (qp("cold", "0") === "1")
        parts.push("cold");
    parts.push(gpuTag(result.gpu));
    // UTC HHMMSS so repeated runs of the same config don't collide.
    parts.push((result.timestamp.split("T")[1] ?? "").replace(/[:.]/g, "").slice(0, 6));
    return parts.join("_");
}
function wireDownloads(result) {
    const csvBtn = document.getElementById("csv");
    const jsonBtn = document.getElementById("json");
    const base = downloadBaseName(result);
    csvBtn.disabled = false;
    jsonBtn.disabled = false;
    csvBtn.onclick = () => Benchmark.downloadCSV(result, `${base}.csv`);
    jsonBtn.onclick = () => Benchmark.downloadJSON(result, `${base}.json`);
}
async function main() {
    const canvas = document.getElementById("game");
    // GPU selection for dual-GPU laptops. Set BEFORE constructing Application.
    //   ?gpu=high-performance → discrete GPU (default)
    //   ?gpu=low-power        → integrated GPU
    //   ?gpu=default          → let the browser/OS decide
    const gpuParam = qp("gpu", "high-performance");
    Application.powerPreference =
        gpuParam === "low-power" ? GraphicsPowerPreference.LowPower
            : gpuParam === "default" ? GraphicsPowerPreference.Default
                : GraphicsPowerPreference.HighPerformance;
    const app = new Application(canvas);
    // Fixed device-pixel-ratio for reproducibility (paper used dpr = 1.0).
    app.pixelRatio = parseFloat(qp("dpr", "1"));
    // KTX2 transcoder path (only used if a scene loads .ktx2 assets).
    // Root-relative — served from the repo root at /public/basis/.
    Texture2D.ktx2TranscoderPath = "/public/basis/";
    // Global texture downscale cap (paper's Scene 2/3 "textureMaxSize" optimization).
    // 0 = off (no downscaling); ?maxSize=2048 caps every loaded texture's largest
    // dimension. Global static, so set BEFORE the scene/scenario loads its textures.
    Texture2D.maxSize = parseInt(qp("maxSize", "0"), 10);
    // KTX2: prefer compressed .ktx2 texture variants when present in the archive
    // (paper's Scene 3 KTX2 row). ?ktx2=1 makes Resources resolve foo.ktx2 before
    // foo.jpg from a dual-format ZIP — set BEFORE the scene/scenario loads.
    Resources.preferExtension = qp("ktx2", "0") === "1" ? ".ktx2" : null;
    // Dirty-flag transform batching (paper's Scene 1 optimization). Global, so
    // set before building the scene. OFF by default for a clean baseline;
    // ?dirty=1 enables it.
    const dirty = qp("dirty", "0") === "1";
    Transform._setDirtyTransformsEnabled(dirty);
    const scenarioUrl = qp("scenario", "");
    const sceneId = qp("scene", "1");
    const warmupFrames = parseInt(qp("warmup", "120"), 10);
    const sampleFrames = parseInt(qp("samples", "600"), 10);
    const doShaderWarmup = qp("shaderWarmup", "0") === "1";
    // Cold-start: sample from frame 1 (no warmup) so the first frames' stutter is
    // captured in maxFirst10Ms. The shader-warmup metric (firstRenderCpuMs) comes
    // from the Application's first frame and does not require cold-start.
    const coldStart = qp("cold", "0") === "1";
    // Scene 3 archive / source-image release optimizations (scenario path only).
    const relArc = qp("relArc", "0") === "1";
    const relSrc = qp("relSrc", "0") === "1";
    // Warm up shaders during LOAD (before the first render) when requested. The
    // scenario loader renders its first frame synchronously as the loop starts,
    // so warming up after loading would be too late; the engine reads this flag
    // and compiles during the (tolerated) load phase instead.
    app.warmupShadersOnLoad = doShaderWarmup;
    const loadStart = performance.now();
    let info;
    if (scenarioUrl) {
        // Faithful path: load a real scenario ZIP (starts the engine internally).
        info = await buildScenario(app, scenarioUrl, { releaseArchive: relArc });
    }
    else {
        switch (sceneId) {
            case "ktx2":
                // Async: fetches and transcodes the KTX2 texture on the active GPU.
                info = await buildKtx2Test();
                break;
            case "2":
                info = buildHighPolyModel({ targetTriangles: parseInt(qp("tris", "434000"), 10) });
                break;
            case "3":
                info = buildSolarSystem();
                break;
            default:
                info = buildProceduralGrid({
                    count: parseInt(qp("count", "1000"), 10),
                    instanced: qp("instanced", "0") === "1",
                });
                break;
        }
        // Procedural scenes are built synchronously above. run() renders the
        // first frame synchronously, so warm up here — before run(), not after.
        if (doShaderWarmup)
            app.warmupShaders();
    }
    const loadMs = performance.now() - loadStart;
    if (relSrc) {
        // Free decoded source images after load (paper's releaseSourceImages opt).
        // Safe post-load: releaseSourceImage() defers the actual free via a
        // two-frame GPU-upload countdown.
        // The skybox Cubemap is created outside the Resources cache
        // (Cubemap.fromEquirectangular), so release its source image explicitly.
        const releasedImages = Resources.releaseAllSourceImages();
        RenderSettings.skybox?.releaseSourceImage();
        log(`relSrc: released source images on ${releasedImages} texture(s) + skybox`);
    }
    app.run(); // idempotent — a scenario has already started the loop
    log(`${info.label}`);
    log(`objects=${info.objects}${info.extra ? `  (${info.extra})` : ""}`);
    log(`load=${loadMs.toFixed(1)} ms  warmup=${coldStart ? 0 : warmupFrames}  samples=${sampleFrames}  dpr=${app.pixelRatio}  shaderWarmup=${doShaderWarmup}  dirty=${dirty ? "on" : "off"}  maxSize=${Texture2D.maxSize || "off"}  ktx2=${Resources.preferExtension ? "on" : "off"}  cold=${coldStart ? "on" : "off"}`);
    log(`measuring…`);
    const result = await Benchmark.run({
        label: info.label,
        warmupFrames,
        sampleFrames,
        coldStart,
        loadTimeMs: loadMs,
    });
    log(formatResult(result));
    const gpuWarn = gpuMismatchWarning(gpuParam, result.gpu);
    if (gpuWarn) {
        log(`\n${gpuWarn}`);
        if (out)
            out.style.color = "#e3b341";
    }
    wireDownloads(result);
    // Expose for manual/console-driven multi-config runs.
    window.__lastBenchmark = result;
}
main().catch((err) => {
    const detail = err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : String(err);
    log(`\n=== ERROR ===\n${detail}`);
    if (out)
        out.style.color = "#ff7b72";
    console.error(err);
});
//# sourceMappingURL=run.js.map
