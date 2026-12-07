// path: src/engine/core/Application.ts

import type * as THREE from "three";
import { SceneManager } from "./SceneManager.ts";
import { Time } from "./Time.ts";
import { _resetCapture } from "./diagnostics/Debug.ts";
import { EngineObject } from "./EngineObject.ts";
import { TextureRelease } from "./graphics/TextureRelease.ts";
import { EngineSettings } from "./EngineSettings.ts";
import { Camera } from "./components/Camera.ts";
import { RenderTexture } from "./graphics/RenderTexture.ts";
import { Input } from "./Input.ts";
import { Scenario } from "./scenario";
import type { IScenarioLoadProgress } from "./scenario";
import type { StreamingAssetSourceOptions } from "./assets/StreamingAssetSource.ts";
import { TextureStreaming } from "./assets/TextureStreaming.ts";
import { BuildInfo } from "./BuildInfo.ts";
import type { IEngineBuildInfo } from "./BuildInfo.ts";
import { Transform } from "./Transform.ts";
import { Physics } from "../physics/Physics.ts";
import { Animation } from "./animation/Animation.ts";
import { Animator } from "./animation/Animator.ts";
import { AudioListener } from "./audio/AudioListener.ts";
import { AudioSource } from "./audio/AudioSource.ts";
import { AudioManager } from "./audio/AudioManager.ts";
import { Canvas } from "./ui/Canvas.ts";
import { EventSystem } from "./ui/EventSystem.ts";
import { LayoutGroup } from "./ui/LayoutGroup.ts";
import { ContentSizeFitter } from "./ui/ContentSizeFitter.ts";
import { AspectRatioFitter } from "./ui/AspectRatioFitter.ts";
import { UITween } from "./ui/UITween.ts";
import { ScrollRect } from "./ui/ScrollRect.ts";
import { Selectable } from "./ui/Selectable.ts";
import { ParticleSystem } from "./particles/ParticleSystem.ts";
import { LODGroup } from "./components/LODGroup.ts";
import { LineRenderer } from "./components/LineRenderer.ts";
import { MeshRenderer } from "./rendering/MeshRenderer.ts";
import { Gamepad } from "./input/Gamepad.ts";
import { Touch } from "./input/Touch.ts";
import { PluginManager } from "./plugins/PluginManager.ts";
import { Profiler } from "./diagnostics/Profiler.ts";
import { Color } from "./math/Color.ts";
import { GraphicsPowerPreference } from "./rendering/RenderBackend.ts";
import { WebGLRenderBackend } from "./rendering/WebGLRenderBackend.ts";
import type { RenderBackend, RenderBackendOptions } from "./rendering/RenderBackend.ts";
import { _isEditMode, _setEditMode } from "./_PlayMode.ts";

export { GraphicsPowerPreference } from "./rendering/RenderBackend.ts";

/** Cleared to this when the scene has no camera, so a blank screen is legible. */
const _noCameraColor = new Color(0, 0, 0.13, 1);

/** Options of {@link Application.captureFrame}. */
export interface CaptureFrameOptions {
    /** Widest the image may be, in pixels; a larger frame is scaled down with its aspect kept, never up. Default 1920. */
    maxWidth?: number;
    /** Tallest the image may be, in pixels; same rule as `maxWidth`. Default unlimited. */
    maxHeight?: number;
    /** Copies only this region (canvas-relative CSS pixels, clipped to the canvas) instead of the whole frame. */
    crop?: { x: number; y: number; w: number; h: number };
    /** Encoding. Default `"image/png"`. */
    type?: "image/png" | "image/jpeg";
    /** JPEG quality 0..1; ignored for PNG. Default 0.92. */
    quality?: number;
}

/**
 * The main engine entry point and game loop.
 *
 * Application owns a {@link RenderBackend}, drives the update/render cycle,
 * and manages the canvas. It is a singleton - only one instance may exist at
 * a time.
 *
 * @remarks
 * Equivalent to Unity's `Application` + the internal PlayerLoop.
 *
 * **Update order per frame (Unity-compatible):**
 * 1. `FixedUpdate` - components then scenario (may run 0â€“N times)
 * 2. `Update` - components then scenario
 * 3. `LateUpdate` - components then scenario
 * 4. Render (find camera â†’ render scene)
 * 5. Input reset
 *
 * **Three.js isolation:**
 * Application names no Three.js type in its own logic. Everything
 * API-specific lives behind {@link RenderBackend};
 * {@link Application.backendFactory} chooses the implementation.
 *
 * **Scenario integration:**
 * Application provides convenience methods for loading and running
 * scenarios. The game loop automatically calls the scenario's
 * `_onFixedUpdate()`, `_onUpdate()`, and `_onLateUpdate()` each frame
 * while a scenario is active, matching ScenarioBehaviour's lifecycle.
 *
 * @example
 * ```ts
 * const app = new Application(document.getElementById("canvas") as HTMLCanvasElement);
 * app.run();
 *
 * // Load a scenario from a downloaded ZIP buffer
 * await app.loadScenarioFromBuffer(zipArrayBuffer);
 * // Scenario is now running...
 *
 * // Later, to stop:
 * app.unloadScenario();
 * ```
 */
export class Application {

    // ==================== STATIC ====================

    /** Singleton instance. */
    private static _instance: Application | null = null;

    /** Returns the current Application instance, or `null`. */
    public static get current(): Application | null {
        return Application._instance;
    }

    /**
     * Engine version string.
     *
     * @remarks
     * Stamped from `package.json` at build time rather than written here, so it
     * cannot drift from the package a consumer installed. It identifies a
     * *release*, not a build — see {@link BuildInfo} for `builtAt`, which is
     * what tells two bundles of the same version apart.
     */
    public static readonly version: string = BuildInfo.version;

    /** Identity of the engine build this Application belongs to. */
    public static readonly buildInfo: IEngineBuildInfo = BuildInfo;

    /**
     * GPU power-preference hint for the WebGL context. Set this **before**
     * constructing the {@link Application} — the renderer reads it once, at
     * construction, and it cannot change afterwards.
     *
     * Useful for benchmarking the integrated vs. discrete GPU on dual-GPU
     * laptops. The browser/OS may still override the hint (see the OS graphics
     * settings for the browser).
     *
     * @default GraphicsPowerPreference.HighPerformance
     *
     * @example
     * ```ts
     * Application.powerPreference = GraphicsPowerPreference.LowPower; // integrated GPU
     * const app = new Application(canvas);
     * ```
     */
    public static powerPreference: GraphicsPowerPreference = GraphicsPowerPreference.HighPerformance;

    /**
     * Builds the {@link RenderBackend} the Application draws through. Set it
     * **before** constructing the Application; null uses the WebGL 2 backend.
     *
     * @remarks
     * The seam a second graphics API is added through — a WebGPU backend is an
     * implementation of {@link RenderBackend}, not a change to the loop. It is
     * a static rather than a constructor argument so that hosts which only ever
     * see `new Application(canvas)` (every scenario, the platform viewer) do
     * not have to thread it through.
     *
     * @example
     * ```ts
     * Application.backendFactory = options => new MyWebGPUBackend(options);
     * const app = new Application(canvas);
     * ```
     */
    public static backendFactory: ((options: RenderBackendOptions) => RenderBackend) | null = null;

    /**
     * Whether the engine is currently running.
     *
     * @remarks Equivalent to Unity's `Application.isPlaying`: true in play
     * mode, false in the editor's edit mode ({@link Application.enterEditMode}).
     * A script branches on it to behave like Unity's `Application.isPlaying`;
     * the *loop running* flag an `Application` instance owns is its own
     * {@link Application.isPlaying}.
     */
    public static get isPlaying(): boolean {
        return !_isEditMode();
    }

    /**
     * Enters the editor's edit mode: user scripts do not wake, `fixedUpdate`
     * never runs, and no script the gate kept asleep runs any callback. Only a
     * class decorated `@ExecuteAlways` / `@ExecuteInEditMode` runs its
     * lifecycle; a script that already woke in play keeps its normal
     * transitions, so a later destroy still pairs every `onEnable` with its
     * `onDisable` (C2 research D4).
     *
     * Calling it while already in edit mode does nothing — in particular, the
     * clock is not reset.
     *
     * @remarks Equivalent to Unity's entering edit mode. The editor calls it
     * on load and on Stop; the scenario player never does (a scenario runs in
     * play mode by definition).
     *
     * It flips the flag and resets the clock — nothing else. A host that flips
     * the mode while a player is still running must stop its own loop first:
     * entering edit mode does not stop a running loop, a running scenario or a
     * physics step, and the engine has no other way to reach them.
     */
    public static enterEditMode(): void {
        if (_isEditMode()) return;
        _setEditMode(true);
        Time._reset();
    }

    /**
     * Enters play mode: the world wakes, in the load order a fresh pass would
     * produce, and every per-frame callback resumes.
     *
     * Calling it while already in play mode does nothing — in particular, the
     * clock is not reset.
     *
     * @remarks Equivalent to Unity's entering play mode. The editor calls it
     * on Play; a scenario player never has to, because play mode is the
     * default.
     */
    public static enterPlayMode(): void {
        if (!_isEditMode()) return;
        _setEditMode(false);
        Time._reset();

        // The wake pass: every script edit mode kept asleep wakes now, in the
        // order a load of the same world would give it — one scene after
        // another, each tree depth first. `_systemAwake` is idempotent, so an
        // opted-in script that already woke in edit mode is not woken twice,
        // and an inactive subtree stays asleep until it is activated.
        for (let i = 0, count = SceneManager.sceneCount; i < count; i++) {
            SceneManager.getSceneAt(i)?._wakeForPlay();
        }

        // An `awake` that switched the mode back is not an error — the host's
        // own code decided so — but it stopped the pass half way, and a host
        // that believes it is playing must be told. What woke stays woken and
        // paired; what did not wakes on the next switch, or on activation.
        if (_isEditMode()) {
            console.warn(
                "[Application] enterPlayMode: a callback re-entered edit mode during the wake " +
                "pass, so the pass stopped early. The engine is in edit mode with a partly " +
                "woken world.",
            );
        }
    }

    /** Target frame rate (informational - actual rate depends on browser). */
    public static get targetFrameRate(): number {
        return 60; // TODO: make configurable
    }

    /**
     * Runs one frame of the editor's edit mode: the clock advances, the
     * opted-in scripts update, and the edit-safe drivers relayout and refresh
     * the LODs — nothing else.
     *
     * A host calls it after a change (an inspector edit, a gizmo drag, a
     * hierarchy change, a script reload), which is Unity's "on change" model:
     * the editor decides *when* a frame happens, and continuous ticking — a
     * preview of a playing animation, say — is its choice. No `Application`
     * instance is needed, so the editor can drive this while nothing is
     * rendering.
     *
     * @param deltaTime - the frame's delta, in seconds, clamped to
     *   `[0, EngineSettings.Time.MAX_DELTA_TIME]`; a non-finite value is `0`.
     *
     * @remarks
     * What runs: `Time._update`, then the active scene's `Update` and
     * `LateUpdate` walks (the gate inside each script decides who runs), then
     * the pending destroys — counted with `Time.deltaTime`, so a scaled-down
     * game counts them down at its own rate — the layout passes
     * (`LayoutGroup`, `ContentSizeFitter`, `AspectRatioFitter`,
     * `Canvas._updateTransforms`), `LODGroup` and `LineRenderer`. A callback
     * that enters play mode stops the frame right there, with a warning: the
     * rest belongs to the play loop.
     *
     * What does **not** run, because Unity's edit mode does not run it either:
     * rendering (the editor renders), input, physics and `fixedUpdate`,
     * animation and the `Animator`, particles, audio, tweens, the event system
     * and the `Selectable`/`ScrollRect` widgets, texture streaming.
     *
     * @throws if the engine is in play mode — a play-mode frame is the
     *   `Application` loop's.
     */
    public static updateEditMode(deltaTime: number): void {
        if (!_isEditMode()) {
            throw new Error("[Application] updateEditMode() is only valid in edit mode.");
        }

        const dt = Number.isFinite(deltaTime)
            ? Math.min(Math.max(deltaTime, 0), EngineSettings.Time.MAX_DELTA_TIME)
            : 0;
        Time._update(dt);

        // The scene is captured once, exactly as the play-mode loop does: a
        // callback that loads a scene must not have this frame's late update
        // land in the new one, which never got this frame's update.
        const scene = SceneManager.activeScene;
        scene._update();
        scene._lateUpdate();

        // A callback that entered play mode took the world out from under this
        // frame: the rest of the drivers belong to the play loop, and running
        // them here would run them in play mode with a clock that callback already
        // reset. The wake pass that `enterPlayMode` ran has already woken what
        // the switch owed a wake.
        if (!_isEditMode()) {
            console.warn(
                "[Application] updateEditMode: a callback entered play mode during this frame. " +
                "The rest of the edit frame was skipped — drive the play loop instead.",
            );
            return;
        }

        EngineObject._updatePendingDestroys(Time.deltaTime);
        LayoutGroup._updateAll();
        ContentSizeFitter._updateAll();
        AspectRatioFitter._updateAll();
        Canvas._updateTransforms();
        LODGroup._updateAll();
        LineRenderer._updateAll();
    }

    /**
     * Main-thread (CPU) time in milliseconds spent processing the last frame —
     * updates, rendering, UI, and input. This is the *busy* portion of the
     * frame and excludes the idle wait until the next display refresh, so it
     * distinguishes CPU-bound work from a frame rate capped by VSync.
     *
     * @remarks
     * Browsers do not expose OS-level CPU usage; this measured frame time is the
     * meaningful main-thread load metric. `0` until the loop has run once.
     */
    public get cpuFrameTime(): number {
        return Profiler.frameCpuMs;
    }

    /**
     * Main-thread (CPU) time in ms of the very first rendered frame after the
     * loop started. With shader warmup this is a clean frame; without it, this
     * is where the shader-compilation stall appears. `0` until the first frame.
     */
    public get firstFrameCpuTime(): number {
        return Profiler.firstFrameCpuMs;
    }

    /** Main-thread (CPU) ms spent in the FixedUpdate phase last frame. */
    public get fixedUpdateTime(): number {
        return Profiler.phases.fixedUpdate;
    }

    /** Main-thread (CPU) ms spent in the Update phase last frame (incl. animation, particles). */
    public get updateTime(): number {
        return Profiler.phases.update;
    }

    /** Main-thread (CPU) ms spent in the LateUpdate phase last frame (incl. audio, events, LOD). */
    public get lateUpdateTime(): number {
        return Profiler.phases.lateUpdate;
    }

    /** Main-thread (CPU) ms spent rendering last frame (3D scene + UI canvas). */
    public get renderTime(): number {
        return Profiler.phases.render;
    }

    // ==================== INSTANCE FIELDS ====================

    /** The HTML canvas we render into. */
    public readonly canvas: HTMLCanvasElement;

    /** Whether the game loop is active. */
    public isPlaying: boolean = false;

    private _hostPaused = false;
    private _rafPending = false;

    /**
     * When `true`, {@link loadScenarioFromBuffer} / {@link loadScenarioFromUrl}
     * pre-compile all shaders (via {@link warmupShaders}) during loading, before
     * the loop's first render — so the shader-compilation stall is paid in the
     * (tolerated) load phase instead of on the first interactive frame. Set it
     * before loading a scenario. Default `false`.
     */
    public warmupShadersOnLoad: boolean = false;

    /** The graphics backend this Application draws through. */
    private readonly _backend: RenderBackend;

    /** Accumulator for fixed-timestep updates. */
    private _fixedUpdateAccumulator: number = 0;

    /** Timestamp of the last frame (in ms). */
    private _lastFrameTime: number = 0;

    /** First-render flag for one-time diagnostics. */
    private _firstRender: boolean = true;

    /** Bound resize handler (stored so we can remove it on dispose). */
    private readonly _resizeHandler: () => void;

    // ==================== CONSTRUCTOR ====================

    /**
     * Creates a new Application bound to the given canvas.
     *
     * @param canvas - the HTML canvas element to render into.
     */
    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;

        const options: RenderBackendOptions = {
            canvas: this.canvas,
            antialias: true,
            powerPreference: Application.powerPreference,
            pixelRatio: window.devicePixelRatio,
        };
        this._backend = Application.backendFactory
            ? Application.backendFactory(options)
            : new WebGLRenderBackend(options);

        // Init input
        Input._init(this.canvas);
        Touch._init(this.canvas);

        // Resize to fill window
        this._resizeHandler = () => this._resize();
        this._resize();
        window.addEventListener("resize", this._resizeHandler);

        // C6: the on-demand render hook. A callback rather than an import,
        // because `Camera` cannot import `Application` (which imports `Camera`).
        Camera._renderHook = camera => this._renderOne(camera);

        // C6: the pixel-readback seam, installed beside the camera hook because
        // the graphics modules cannot import `Application` (which imports them).
        RenderTexture._readHook = (target, x, y, width, height, out) =>
            this._backend.readPixels(target, x, y, width, height, out);

        // Register as singleton
        Application._instance = this;

        // Expose to diagnostics (MemoryProfiler) without circular imports
        (globalThis as any).__webengine_application__ = this;
    }

    // ==================== PUBLIC: FRAME CAPTURE ====================

    /**
     * Takes a still image of what the scenario currently shows: the 3D view with the UI canvases composited on top.
     *
     * @remarks
     * Renders the scene once, right now, and copies the result in the same task. A WebGL drawing buffer is cleared
     * once the browser has shown it, so reading the canvas at an arbitrary moment (while the scenario is paused, say)
     * would give a blank image; rendering on demand needs no `preserveDrawingBuffer`, which would tax every frame of
     * every session. Costs nothing between captures.
     *
     * @returns a PNG (or JPEG) {@link Blob}.
     * @throws (as a rejection) when there is no DOM, the canvas has no size, or the graphics context is lost.
     */
    public captureFrame(options: CaptureFrameOptions = {}): Promise<Blob> {
        return this._captureSized(options).then(r => r.blob);
    }

    /** @internal {@link captureFrame} that also reports the size of the image it produced. */
    public _captureSized(options: CaptureFrameOptions = {}): Promise<{ blob: Blob; width: number; height: number }> {
        try {
            return this._capture(options);
        } catch (error) {
            return Promise.reject(error instanceof Error ? error : new Error(String(error)));
        }
    }

    private _capture(options: CaptureFrameOptions): Promise<{ blob: Blob; width: number; height: number }> {
        if (typeof document === "undefined") throw new Error("[Application] captureFrame() needs a DOM.");
        const source = this.canvas;
        if (!(source.width > 0 && source.height > 0)) throw new Error("[Application] captureFrame(): the canvas has no size.");
        if (this._internalThreeRenderer?.getContext().isContextLost()) throw new Error("[Application] captureFrame(): the graphics context is lost.");

        const type = options.type === "image/jpeg" ? "image/jpeg" : "image/png";
        const limit = (v: number | undefined, dflt: number): number => (Number.isFinite(v) && v! >= 1 ? v! : dflt);

        // The crop is in CSS pixels; the canvas may be backed by more or fewer.
        const css = source.getBoundingClientRect();
        const kx = css.width > 0 ? source.width / css.width : 1;
        const ky = css.height > 0 ? source.height / css.height : 1;
        let sx = 0, sy = 0, sw = source.width, sh = source.height;
        if (options.crop) {
            const c = options.crop;
            const x0 = Math.max(0, Math.floor(c.x * kx)), y0 = Math.max(0, Math.floor(c.y * ky));
            const x1 = Math.min(source.width, Math.ceil((c.x + c.w) * kx)), y1 = Math.min(source.height, Math.ceil((c.y + c.h) * ky));
            if (!(x1 > x0 && y1 > y0)) throw new Error("[Application] captureFrame(): the crop is outside the canvas.");
            sx = x0; sy = y0; sw = x1 - x0; sh = y1 - y0;
        }

        const scale = Math.min(1, limit(options.maxWidth, 1920) / sw, limit(options.maxHeight, Infinity) / sh);
        const width = Math.max(1, Math.round(sw * scale));
        const height = Math.max(1, Math.round(sh * scale));

        const out = document.createElement("canvas");
        out.width = width;
        out.height = height;
        const ctx = out.getContext("2d");
        if (!ctx) throw new Error("[Application] captureFrame(): no 2D context to compose the image.");

        this._render();
        Canvas._renderAll();
        if (type === "image/jpeg") {
            ctx.fillStyle = "#000";
            ctx.fillRect(0, 0, width, height);
        }
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);
        for (const surface of Canvas._overlaySurfaces()) {
            const fx = surface.width / source.width, fy = surface.height / source.height;
            ctx.drawImage(surface, sx * fx, sy * fy, sw * fx, sh * fy, 0, 0, width, height);
        }

        const quality = Number.isFinite(options.quality) ? Math.min(1, Math.max(0, options.quality!)) : 0.92;
        return new Promise((resolve, reject) => {
            out.toBlob(blob => (blob ? resolve({ blob, width, height }) : reject(new Error("[Application] captureFrame(): the browser could not encode the image."))), type, quality);
        });
    }

    // ==================== PUBLIC: GAME LOOP ====================

    /**
     * Starts the game loop.
     *
     * The loop runs at the browser's refresh rate (typically 60 fps)
     * via `requestAnimationFrame`.
     */
    public run(): void {
        if (this.isPlaying) return;
        this.isPlaying = true;
        this._hostPaused = false;
        this._firstRender = true;
        Profiler._reset();
        this._lastFrameTime = performance.now();
        console.log("[Application] Engine started.");
        this._loop();
    }

    /**
     * Stops the game loop after the current frame completes.
     */
    public stop(): void {
        this.isPlaying = false;
    }

    /**
     * Shared tail of the scenario loaders: optionally warm up shaders (so the
     * compile stall is paid during loading, before the first render), then start
     * the loop if it is not already running.
     */
    private _autoStartAfterLoad(): void {
        if (this.warmupShadersOnLoad) this.warmupShaders();
        if (!this.isPlaying) this.run();
    }

    // ==================== PUBLIC: SCENARIO ====================

    /**
     * Loads and runs a scenario from a raw ArrayBuffer (ZIP contents).
     *
     * This is the primary integration point for Angular hosts:
     * 1. If a scenario is already running, it is unloaded first.
     * 2. The ZIP is parsed in memory, manifest validated.
     * 3. A Scene is created and the entry point is executed.
     * 4. If the game loop isn't running yet, it is started automatically.
     *
     * **Content Security Policy.** Scenario scripts are executed as ES modules
     * from `blob:` URLs — the archive's scripts are rewritten and handed to the
     * browser that way, on every delivery path. A host serving a CSP therefore
     * needs `script-src blob:`, and without it **no scenario runs at all**: the
     * failure is total rather than degraded, and the console message names the
     * blob URL rather than the policy. Bare specifiers such as `"WebEngineTS"`
     * are left for the host's import map, which is the other half of the same
     * integration.
     *
     * @param data - the ZIP file as an ArrayBuffer.
     * @param onProgress - optional callback for loading progress updates.
     * @returns the loaded and running Scenario instance.
     *
     * @example
     * ```ts
     * // Angular component
     * const data = await this.http.get(url, { responseType: 'arraybuffer' }).toPromise();
     * const scenario = await this.app.loadScenarioFromBuffer(data);
     * ```
     */
    public async loadScenarioFromBuffer(
        data: ArrayBuffer,
        onProgress?: (progress: IScenarioLoadProgress) => void
    ): Promise<Scenario> {
        // Unload any existing scenario
        this.unloadScenario();

        const scenario = new Scenario();

        if (onProgress) {
            scenario.onProgress(onProgress);
        }

        await scenario.loadFromData(data);
        await scenario.run();

        // Warm up shaders during load (if requested), then start the loop.
        this._autoStartAfterLoad();

        return scenario;
    }

    /**
     * Downloads and runs a scenario from a URL.
     *
     * Convenience wrapper: fetches the ZIP, then delegates to
     * {@link loadScenarioFromBuffer} — including its Content Security Policy
     * requirement, `script-src blob:`.
     *
     * @param url - URL to the ZIP archive.
     * @param onProgress - optional callback for loading progress updates.
     * @returns the loaded and running Scenario instance.
     */
    public async loadScenarioFromUrl(
        url: string,
        onProgress?: (progress: IScenarioLoadProgress) => void
    ): Promise<Scenario> {
        // Unload any existing scenario
        this.unloadScenario();

        const scenario = new Scenario();

        if (onProgress) {
            scenario.onProgress(onProgress);
        }

        await scenario.loadFromUrl(url);
        await scenario.run();

        // Warm up shaders during load (if requested), then start the loop.
        this._autoStartAfterLoad();

        return scenario;
    }

    /**
     * Downloads and runs a scenario from a streaming manifest.
     *
     * @remarks
     * The manifest-driven alternative to {@link loadScenarioFromUrl}: scripts
     * and assets are fetched individually from the URLs a `scenario.json`
     * lists, rather than unpacked from one archive. Scenario code is unaffected
     * — the same `Resources` calls resolve against the manifest instead of the
     * ZIP — so a scenario can be published either way without being rebuilt.
     *
     * Scripts still run from `blob:` URLs, so this path needs the same
     * `script-src blob:` as {@link loadScenarioFromBuffer}.
     *
     * Asset URLs in the manifest are resolved against it the way a browser
     * resolves a link, so both `objects/ab/cd.bin` and `/store/objects/ab/cd.bin`
     * work; `options.baseUrl` replaces the base the URLs resolve against.
     *
     * @param url - URL of the manifest document (`scenario.json`).
     * @param onProgress - optional callback for loading progress updates.
     * @param options - base URL override and fetch implementation.
     * @returns the loaded and running Scenario instance.
     *
     * @example
     * ```ts
     * const scenario = await app.loadScenarioFromManifest(
     *     "https://cdn.example.org/scenarios/solar/scenario.json",
     * );
     * ```
     */
    public async loadScenarioFromManifest(
        url: string,
        onProgress?: (progress: IScenarioLoadProgress) => void,
        options?: StreamingAssetSourceOptions,
    ): Promise<Scenario> {
        // Unload any existing scenario
        this.unloadScenario();

        const scenario = new Scenario();

        if (onProgress) {
            scenario.onProgress(onProgress);
        }

        await scenario.loadFromManifestUrl(url, options);
        await scenario.run();

        // Warm up shaders during load (if requested), then start the loop.
        this._autoStartAfterLoad();

        return scenario;
    }

    /**
     * Unloads the currently running scenario (if any).
     *
     * Calls `Scenario.unload()` which handles the full cleanup chain:
     * entry point teardown â†’ Scene destruction â†’ asset disposal.
     *
     * The game loop continues running after unload - the canvas will
     * show a dark screen until a new scenario is loaded.
     */
    public unloadScenario(): void {
        const current = Scenario.current;
        if (current) {
            current.unload();
        }
    }

    // ==================== PUBLIC: CLEANUP ====================

    /**
     * Fully disposes the Application instance.
     *
     * Unloads any active scenario, stops the game loop, disposes the
     * Three.js renderer, and removes event listeners.
     *
     * Call this when the Angular component hosting the canvas is destroyed.
     */
    /**
     * Reads whether Three.js has uploaded a texture, or `null` when it cannot
     * be read.
     *
     * @remarks
     * Duck-typed on the backend rather than declared on `RenderBackend`: only
     * the WebGL backend has a `WebGLRenderer` to ask, and a backend that cannot
     * answer should make {@link TextureRelease} fall back rather than force
     * every backend to pretend it can. `properties.get(texture).__webglTexture`
     * exists exactly once the upload has happened, which is the signal the
     * frame countdown in `CLAUDE.md` was approximating.
     */
    private _uploadProbe(): ((texture: THREE.Texture) => boolean) | null {
        const backend = this._backend as unknown as {
            _internalThreeRenderer?: {
                properties?: { get(o: object): Record<string, unknown> };
            };
        };
        const properties = backend._internalThreeRenderer?.properties;
        if (!properties) return null;

        return (texture: THREE.Texture) =>
            properties.get(texture).__webglTexture !== undefined;
    }

    public dispose(): void {
        // Unload scenario first
        this.unloadScenario();

        // Stop the game loop
        this.stop();

        // Remove event listeners — this Application's own, and the ones the
        // input modules attached to its canvas when it was constructed. Both
        // `Input._dispose` and `Touch._teardown` document themselves as being
        // called on engine shutdown, and nothing was calling them: a host that
        // opens a scenario, disposes, and opens another — which is what the
        // platform does every time a student leaves a page — accumulated a full
        // set of keyboard, mouse and touch listeners per visit, all writing
        // into the same static state on behalf of a canvas that is gone.
        window.removeEventListener("resize", this._resizeHandler);
        Input._dispose();
        Touch._teardown();

        // The AudioContext is a browser resource with a hard per-page limit —
        // Chrome allows a handful — so a host that opens and closes viewers
        // eventually cannot create another. `AudioManager._reset` closes it and
        // documents itself as being called on engine reset; like the two above,
        // nothing was calling it.
        AudioManager._reset();

        // A timed Destroy counts down from the loop; with the loop gone its
        // entries would sit here and fire into whichever Application runs next.
        EngineObject._clearPendingDestroys();

        // Time is static state too: a scenario that was paused (`timeScale = 0`)
        // or slowed left that scale behind, and the next scenario in the same
        // page — a host that reuses one realm — started with the old one. The
        // reset restores the scale, the deltas and the frame count, and marks
        // Time uninitialized so the next `_update` re-initializes cleanly.
        Time._reset();

        // Log capture belongs to the host session that ends here.
        _resetCapture();

        // Physics is static state as well: the collider registrations, the
        // active collision pairs and the cannon world itself (gravity, default
        // friction/bounciness, registered bodies and materials). Nothing was
        // resetting them, so a scenario that changed gravity or left colliders
        // behind leaked all of it into the next scenario in the same realm.
        // The reset drops the world; the next `Physics` access recreates it
        // with the defaults. It runs after the scenario unload (components
        // unregister from physics in `onDisable`) and after the loop stopped,
        // and nothing below reads physics state.
        Physics._reset();

        // Queued texture releases belong to the loop that would have run them.
        TextureRelease._clear();

        // Pending mesh rebuilds are static state too: a write made after the
        // last flush holds its renderer and its mesh alive until the next
        // draw, and the next Application in this realm is not the one that
        // would make it. The hook that installed them is gone with the loop.
        MeshRenderer._resetDirty();

        // Release the graphics context
        this._backend.dispose();

        // C6: the on-demand render hook is gone with the GPU. A later
        // `Camera.render()` warns once instead of drawing into a dead context.
        Camera._renderHook = null;
        RenderTexture._readHook = null;

        // Clear singleton
        if (Application._instance === this) {
            Application._instance = null;
            (globalThis as any).__webengine_application__ = null;
        }

        console.log("[Application] Disposed.");
    }

    // ==================== RENDERING QUALITY ====================

    /**
     * Global exposure multiplier for tone mapping.
     *
     * Higher values brighten the entire scene; lower values darken it.
     * Only effective when tone mapping is enabled (default: ACES Filmic).
     *
     * @remarks
     * Equivalent to Unity's post-processing Exposure override.
     *
     * @default 1.0
     */
    public get exposure(): number {
        return this._backend.exposure;
    }

    public set exposure(value: number) {
        this._backend.exposure = Math.max(0, value);
    }

    /**
     * Whether shadow mapping is enabled globally.
     *
     * @remarks Equivalent to Unity's `QualitySettings.shadows`.
     *
     * @default true
     */
    public get shadowsEnabled(): boolean {
        return this._backend.shadowsEnabled;
    }

    public set shadowsEnabled(value: boolean) {
        this._backend.shadowsEnabled = value;
    }

    /**
     * The device pixel ratio used for rendering.
     *
     * Set to `1` for performance, or `window.devicePixelRatio` for
     * crisp rendering on high-DPI screens.
     *
     * @remarks Equivalent to Unity's `QualitySettings.resolutionScalingFixedDPIFactor`.
     */
    public get pixelRatio(): number {
        return this._backend.pixelRatio;
    }

    public set pixelRatio(value: number) {
        this._backend.pixelRatio = Math.max(0.5, Math.min(3, value));
        this._resize();
    }

    // ==================== INTERNAL ACCESSOR ====================

    /**
     * The graphics backend this Application draws through.
     *
     * @remarks
     * Engine-typed: it reports the API in use and the GPU counters without
     * naming the library underneath. Hosts read it for diagnostics; to *choose*
     * one, set {@link Application.backendFactory} before construction.
     */
    public get graphics(): RenderBackend {
        return this._backend;
    }

    /**
     * @internal
     * The underlying Three.js renderer, or null when the active backend is not
     * the WebGL one. For the two subsystems that still assume WebGL: the KTX2
     * transcoder's capability detection and the memory profiler's GL queries.
     */
    public get _internalThreeRenderer(): THREE.WebGLRenderer | null {
        return this._backend instanceof WebGLRenderBackend
            ? this._backend._internalThreeRenderer
            : null;
    }

    // ==================== GAME LOOP (PRIVATE) ====================

    /**
     * @internal
     * The main game loop - called once per animation frame.
     *
     * **Update order (Unity-compatible):**
     * 1. FixedUpdate - components, then scenario (0â€“N times)
     * 2. Update - components, then scenario
     * 3. LateUpdate - components, then scenario
     * 4. Render
     * 5. Input reset
     *
     * **Exception safety.** Scenario and component callbacks are user code and
     * can throw. The next frame is already scheduled by then, so the loop keeps
     * running — which is why the state a frame *brackets* is closed in `finally`
     * rather than in sequence. Without that, one throw inside the fixed phase
     * left `Time.deltaTime` reporting the fixed step for the rest of the run,
     * and one anywhere in the frame left `Input` never reset, so every
     * `getKeyDown` stayed true. The error itself is not swallowed: it still
     * reaches the host, and the frame it broke stays broken.
     */
    private _loop = (): void => {
        this._rafPending = false;
        if (!this.isPlaying || this._hostPaused) return;
        this._rafPending = true;
        requestAnimationFrame(this._loop);

        const now = performance.now();
        let frameDelta = (now - this._lastFrameTime) / 1000;
        this._lastFrameTime = now;

        // Clamp to prevent spiral-of-death after tab-away
        if (frameDelta > EngineSettings.Time.MAX_DELTA_TIME) {
            frameDelta = EngineSettings.Time.MAX_DELTA_TIME;
        }

        this._runFrame(frameDelta, now);
    };

    /**
     * @internal
     * Stops the wall-clock loop: no frame runs until {@link _hostResume} or
     * {@link _hostStep}. Returns false when the loop is not running.
     */
    public _hostPause(): boolean {
        if (!this.isPlaying) return false;
        this._hostPaused = true;
        return true;
    }

    /** @internal Restarts the wall-clock loop; its first delta is measured from now, not from the pause. */
    public _hostResume(): void {
        if (!this._hostPaused) return;
        this._hostPaused = false;
        this._lastFrameTime = performance.now();
        if (this.isPlaying && !this._rafPending) {
            this._rafPending = true;
            requestAnimationFrame(this._loop);
        }
    }

    /** @internal True while {@link _hostPause} holds the loop. */
    public get _isHostPaused(): boolean {
        return this._hostPaused;
    }

    /**
     * @internal
     * Runs `count` whole frames of `dt` seconds each, synchronously, rendering
     * every one. Only while paused. A callback that throws ends the batch; the
     * error comes back with the `Time.frameCount` of the frame it broke.
     */
    public _hostStep(count: number, dt: number): { ran: number; error?: { frame: number; message: string; stack?: string } } {
        if (!this._hostPaused) throw new Error("[Application] _hostStep() needs the loop paused.");
        let ran = 0;
        for (; ran < count; ran++) {
            try {
                this._runFrame(dt, performance.now());
            } catch (e) {
                const err = e instanceof Error ? e : new Error(String(e));
                return { ran: ran + 1, error: { frame: Time.frameCount, message: `${err.name}: ${err.message}`, stack: err.stack } };
            }
        }
        return { ran };
    }

    /** One frame of the given delta; the body shared by the wall-clock loop and {@link _hostStep}. */
    private _runFrame(frameDelta: number, now: number): void {
        // Roll the marker profiler to a new frame (no-op unless Profiler.enabled).
        Profiler._beginFrame();

        // Host-injected input lands before anything reads it, so this frame sees it.
        Input._applyInjected();

        // 2. Update engine time
        Time._update(frameDelta);
        Input._updateAxes(Time.unscaledDeltaTime);

        // 2a. Poll gamepads (once per frame, before any Update sees input)
        Gamepad._update();

        // 3. Get active scene and scenario
        const scene = SceneManager.activeScene;
        const scenario = Scenario.current;
        const scenarioRunning = scenario?.isRunning ?? false;

        // Phase costs, declared here so the profiler is still told about a frame
        // that a callback cut short.
        let fixedUpdateMs = 0;
        let updateMs = 0;
        let lateUpdateMs = 0;
        let renderMs = 0;

        try {
            // 4. Fixed updates (physics timestep) - components then scenario then physics
            const tFixedStart = performance.now();
            this._fixedUpdateAccumulator += frameDelta;
            // Time.deltaTime reports the fixed step for the whole phase, as Unity
            // does — the loop runs 0..N times per frame, so the frame's delta is
            // the wrong figure to integrate with here.
            Time._beginFixedUpdate();
            try {
                while (this._fixedUpdateAccumulator >= EngineSettings.Time.FIXED_TIMESTEP) {
                    PluginManager._onFixedUpdate(EngineSettings.Time.FIXED_TIMESTEP);
                    scene._fixedUpdate();
                    if (scenarioRunning) {
                        scenario!._onFixedUpdate();
                    }
                    Physics._step(EngineSettings.Time.FIXED_TIMESTEP);
                    this._fixedUpdateAccumulator -= EngineSettings.Time.FIXED_TIMESTEP;
                }
            } finally {
                Time._endFixedUpdate();
            }

            const tUpdateStart = performance.now();
            fixedUpdateMs = tUpdateStart - tFixedStart;

            // 5. Per-frame updates - plugins, components, then scenario
            PluginManager._onUpdate(frameDelta);
            scene._update();
            if (scenarioRunning) {
                scenario!._onUpdate();
            }

            // 6. Animation mixer updates (after Update, before LateUpdate)
            // State machines first: a transition decided this frame is the one
            // the mixer then plays, rather than landing a frame late.
            Animator._updateAll();
            Animation._updateAll();

            // 6a. Particle system simulation (after Update, before LateUpdate)
            ParticleSystem._updateAll();

            const tLateStart = performance.now();
            updateMs = tLateStart - tUpdateStart;

            // 7. Late updates - components, scenario, then plugins
            scene._lateUpdate();
            if (scenarioRunning) {
                scenario!._onLateUpdate();
            }
            PluginManager._onLateUpdate(frameDelta);

            // 7a-. Timed destroys, counted in game time. Here rather than later
            // so an object asked to die never gets audio-synced, laid out or
            // LOD-selected on the frame it dies — Unity destroys at this point
            // in the frame for the same reason.
            EngineObject._updatePendingDestroys(Time.deltaTime);

            // 7a. Audio spatial sync (after LateUpdate — uses final world positions)
            AudioListener._updateAll();
            AudioSource._updateAll();

            // 7b. UI layout — groups arrange their children, then fitters resize to
            // the result. Ahead of input so a click hit-tests the positions that
            // will actually be drawn this frame.
            // Tweens first: a tweened size or position must be laid out and drawn on
            // the same frame it changed, not one behind.
            UITween._updateAll();

            LayoutGroup._updateAll();
            ContentSizeFitter._updateAll();

            // Aspect ratios are resolved last of the three: they constrain one axis
            // against the other, so they need both to have settled first.
            AspectRatioFitter._updateAll();

            // Scroll views move content once its size is settled, so inertia and
            // spring-back cannot fight a layout pass that has not run yet.
            ScrollRect._updateAll();

            // Where each canvas sits on the render surface — for a world-space one,
            // this frame's projection. Ahead of the event pass so a click hit-tests
            // the position the paint pass is about to use.
            Canvas._updateTransforms();

            // 7c. UI event processing (before UI render so button states are up-to-date)
            EventSystem._update();

            // 7c-bis. Control transitions, after the states they read have settled.
            Selectable._updateAll();

            // 7d. Level-of-detail selection (uses final world transforms + Camera.main)
            LODGroup._updateAll();

            // Lines flush their own dirty state: GameObject's LateUpdate walk
            // only visits ScriptableBehaviours, and a LineRenderer is a Renderer.
            LineRenderer._updateAll();

            // 7e. Streamed texture quality against the VRAM budget. Rate-limited
            // and fire-and-forget — it issues a fetch, so the loop never waits on
            // it. No-op unless a budget and a streaming source are both in place.
            TextureStreaming._update();

            const tRenderStart = performance.now();
            lateUpdateMs = tRenderStart - tLateStart;

            // 7. Render
            this._render();

            // 8. UI Canvas render (overlay, after 3D scene)
            Canvas._renderAll();

            // 8a. Tell the scenario a frame reached the screen. It uses the first
            //     one to start loading whatever was deferred past first paint —
            //     the decision lives there, so the loop needs no scenario state.
            if (scenarioRunning) {
                scenario!._onFrameRendered();
            }

            // 8b. Free the CPU pixels of any texture the GPU has now taken.
            //     After the render, because that is when Three.js uploads.
            TextureRelease._tick(this._uploadProbe());

            renderMs = performance.now() - tRenderStart;

        } finally {
            // 9. Reset per-frame input state. In `finally` because a callback
            // that threw would otherwise leave every "pressed this frame" flag
            // set, and the loop runs on regardless — the next frame is already
            // scheduled.
            Input._resetFrame();
            Touch._postUpdate();

            // 10. Report this frame's main-thread cost and phase split to the
            // profiler — the single source of timing data for diagnostics. A
            // frame cut short is still a frame that cost time.
            Profiler._recordFrame(
                performance.now() - now,
                fixedUpdateMs, updateMs, lateUpdateMs, renderMs,
            );
        }
    }

    // ==================== RENDERING (PRIVATE) ====================

    /**
     * @internal
     * Renders the active scene: every camera that renders into a target, then
     * the screen camera.
     *
     * @remarks
     * Frame order (C6, decision D5): (1) each camera from
     * {@link Camera.allCameras} — active, enabled, ascending `depth` — that has a
     * live `targetTexture`, into that target; (2) the screen camera, which is
     * {@link Camera.main} when nothing renders into a target and the first
     * untargeted camera when something does; (3) the canvas UI, as before.
     *
     * With no target anywhere this is exactly the previous sequence — the same
     * camera, the same single `renderScene(scene, camera)` — so no existing
     * content sees a different frame.
     *
     * LOD selection follows the same order (C6r3): each target camera selected
     * its own level and restored it, and the screen camera's selection is what
     * the frame leaves behind.
     */
    private _render(): void {
        const scene = SceneManager.activeScene;

        // Flush any dirty transforms before matrix recomputation
        Transform._syncAllDirty();
        MeshRenderer._flushDirty();

        // Ensure all world matrices are up-to-date
        scene._internalThreeScene.updateMatrixWorld(true);

        // 1. Targets first, ascending depth: a target may be sampled by what the
        // screen camera draws next, so it has to hold this frame's image by then.
        // Each target camera drew its own LOD selection and restored it.
        let drewTarget = false;
        for (const cam of Camera.allCameras) {
            if (cam.targetTexture !== null) {
                this._renderOne(cam);
                drewTarget = true;
            }
        }

        // 2. The screen camera: Camera.main's rule over cameras without a target.
        const screenCamera = Camera._screenCamera();

        if (screenCamera !== null) {
            // The target pass restored `Camera.main`'s selection, so without this
            // the screen draw would show main's level and leave it behind. When
            // the screen camera is another camera, select for it and leave it:
            // its draw and the state after the frame are then its own (D2a).
            // With no target anywhere this is not reached, and the frame's
            // selection — already main's — stands.
            if (drewTarget && screenCamera !== Camera.main) LODGroup._selectFor(screenCamera);
            this._backend.renderScene(scene, screenCamera);
        } else {
            // No camera for the surface - render dark blue so the user knows the engine is alive
            if (this._firstRender) {
                console.warn(
                    "[Application] No camera found. Add a Camera component to a GameObject."
                );
            }
            this._backend.setClearColor(_noCameraColor);
            this._backend.clear();
        }

        if (this._firstRender) {
            this._firstRender = false;
        }
    }

    /**
     * @internal
     * Draws one camera into its target, or on the surface when it has none.
     *
     * @remarks
     * The single target/screen dispatch, used by the loop's target pass and by
     * {@link Camera.render} — so an on-demand render and the loop's render of the
     * same camera do exactly the same thing. `render()` flushes transforms itself
     * before calling in (decision D12).
     */
    public _renderOne(camera: Camera): void {
        // A mesh write is only marked dirty, so a draw that skips the flush
        // would hand the backend the geometry of the last frame. `_render`
        // flushes before its own pass; this covers the on-demand path.
        MeshRenderer._flushDirty();
        const target = camera.targetTexture;
        if (target === null) {
            this._backend.renderScene(SceneManager.activeScene, camera, null);
            return;
        }
        // A target whose size changed since the last render (resized while
        // released, or swapped) drives the aspect again, so the projection agrees
        // with the image produced.
        const size = { width: target.width, height: target.height };
        if (camera._targetPixelSize === null
            || camera._targetPixelSize.width !== size.width
            || camera._targetPixelSize.height !== size.height) {
            camera._targetPixelSize = size;
            camera._updateAspectFromViewport();
        }
        // A target camera draws its own level, measured against itself, and the
        // previous selection is put back afterwards so the frame still ends on
        // the screen camera's (AC-6, C6r3 D1).
        const token = LODGroup._selectFor(camera);
        try {
            this._backend.renderScene(SceneManager.activeScene, camera, target);
        } finally {
            LODGroup._restoreSelection(token);
        }
    }

    // ==================== SHADER WARMUP ====================

    /**
     * Pre-compiles all shaders for the active scene.
     *
     * Call after scene construction (`awake`) but before the first frame
     * renders. Moves GPU shader compilation cost into a controlled phase,
     * eliminating first-frame stalls.
     *
     * @remarks
     * Equivalent to Unity's `ShaderVariantCollection.WarmUp()`.
     */
    public warmupShaders(): void {
        const scene = SceneManager.activeScene;
        const mainCamera = Camera.main;
        if (!mainCamera) return;

        Transform._syncAllDirty();
        MeshRenderer._flushDirty();
        scene._internalThreeScene.updateMatrixWorld(true);
        this._backend.warmup(scene, mainCamera);
    }

    // ==================== RESIZE (PRIVATE) ====================

    /**
     * @internal
     * Handles canvas resize - updates renderer size and camera aspect ratios.
     */
    private _resize(): void {
        const width = window.innerWidth;
        const height = window.innerHeight;

        this._backend.setSize(width, height);

        // Update aspect ratio and render-surface size on all active cameras, so
        // coordinate conversions use the true surface rather than the window.
        const aspect = width / height;
        for (const cam of Camera.allCameras) {
            cam._setPixelSize(width, height);
            // A camera rendering into a target measures its surface in the
            // target's pixels (C6, D5), so a window resize must not overwrite the
            // aspect it derived from them.
            if (cam.targetTexture !== null) continue;
            // Aspect follows the camera's pixel rect (surface × viewport), so a
            // non-full viewport does not stretch the image.
            const pw = cam.pixelWidth;
            const ph = cam.pixelHeight;
            cam.aspect = ph > 0 ? pw / ph : aspect;
        }
    }
}