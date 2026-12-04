import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { GameObject } from "../src/engine/core/GameObject";
import { SceneManager } from "../src/engine/core/SceneManager";
import { Camera } from "../src/engine/core/components/Camera";
import { MeshRenderer } from "../src/engine/core/rendering/MeshRenderer";
import { MeshFilter } from "../src/engine/core/rendering/MeshFilter";
import { Mesh } from "../src/engine/core/graphics/Mesh";
import { StandardMaterial } from "../src/engine/core/graphics/StandardMaterial";
import { RenderTexture } from "../src/engine/core/graphics/RenderTexture";
import { Vector2 } from "../src/engine/core/math/Vector2";
import { Vector3 } from "../src/engine/core/math/Vector3";
import type { Scene } from "../src/engine/core/Scene";

/**
 * M0.2hr6 (AC-5, U-4 for on-demand renders): since M0.2hr3 a mesh data write
 * only marks its renderer dirty, and `Camera.render()` did not flush. An
 * on-demand draw in the same frame as the write therefore handed the backend
 * the geometry of the previous frame — a regression introduced inside MS-2,
 * because before M0.2hr3 the write was immediate.
 *
 * The flush is the first statement of `Application._renderOne`, so the loop's
 * target pass, `Camera.render()` into a target and `Camera.render()` on the
 * surface all draw the geometry as written, with exactly one rebuild.
 */

/**
 * What one `renderScene` call saw.
 *
 * Both facts are read from the renderer's Three.js geometry, which is the only
 * thing a deferred flush changes: `_renderOne` rebuilds it, and a mesh asset's
 * own `bounds` (what `localBounds` mirrors) are recomputed only by an explicit
 * `Mesh.recalculateBounds()`, never by a data write.
 */
interface Seen {
    positionCount: number;
    geometryMaxX: number;
}

/** A backend that records frames and the state of the mesh at call time. */
class RecordingBackend {
    public frames: { camera: Camera; target: RenderTexture | null; seen: Seen }[] = [];
    public probe: (() => Seen) | null = null;

    public renderScene(scene: Scene, camera: Camera, target: RenderTexture | null = null): void {
        this.frames.push({
            camera,
            target,
            seen: this.probe !== null
                ? this.probe()
                : { positionCount: -1, geometryMaxX: -1 },
        });
    }
    public setSize(): void {}
    public setClearColor(): void {}
    public clear(): void {}
    public warmup(): void {}
    public dispose(): void {}
    public readPixels(): boolean { return false; }
    public pixelRatio = 1;
    public exposure = 1;
    public shadowsEnabled = true;
    public readonly stats = null;
    public readonly api = "WebGL2" as unknown as { toString(): string };
}

function installDomStubs(width = 800, height = 600): () => void {
    const listeners = { addEventListener() {}, removeEventListener() {} };
    const g = globalThis as Record<string, unknown>;
    const saved = { window: g.window, document: g.document };
    g.window = { ...listeners, devicePixelRatio: 1, innerWidth: width, innerHeight: height };
    g.document = { ...listeners, pointerLockElement: null };
    return () => { g.window = saved.window; g.document = saved.document; };
}

let Application: typeof import("../src/engine/core/Application").Application;

async function makeApp(): Promise<{ app: InstanceType<typeof Application>; backend: RecordingBackend }> {
    Application = (await import("../src/engine/core/Application")).Application;
    let backend!: RecordingBackend;
    (Application as unknown as { backendFactory: unknown }).backendFactory = () => (backend = new RecordingBackend());
    const app = new Application({
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement);
    return { app, backend };
}

/** Empties the active scene immediately, so a test's frame list is its own. */
async function clearScene(): Promise<void> {
    for (const root of [...SceneManager.activeScene.getRootGameObjects()]) root.destroyImmediate();
}

/**
 * Raw reads. The public getters pull a pending rebuild forward (U-4), so the
 * state at `renderScene` call time is read from the private fields.
 */
const rawPositionCount = (r: MeshRenderer): number =>
    (r as unknown as { _threeMeshObject: { geometry: { getAttribute(n: string): { count: number } | undefined } } })
        ._threeMeshObject.geometry.getAttribute("position")?.count ?? -1;

const rawGeometryMaxX = (r: MeshRenderer): number => {
    const box = (r as unknown as {
        _threeMeshObject: { geometry: { boundingBox: { max: { x: number } } | null } };
    })._threeMeshObject.geometry.boundingBox;
    return box === null ? NaN : box.max.x;
};

/** The dirty set, for the dispose assertion. */
const dirtySize = (): number =>
    (MeshRenderer as unknown as { _dirtyRenderers: Set<MeshRenderer> })._dirtyRenderers.size;

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

const made: GameObject[] = [];
const meshes: Mesh[] = [];
let seedIndex = 0;

/** A triangle drawn by one renderer, ready before any spy is installed. */
function draw(): { go: GameObject; renderer: MeshRenderer; mesh: Mesh } {
    const m = new Mesh(`Flush-${seedIndex++}`);
    meshes.push(m);
    m.vertices = [v(0, 0, 0), v(1, 0, 0), v(0, 1, 0)];
    m.normals = [v(0, 0, 1), v(0, 0, 1), v(0, 0, 1)];
    m.uv = [new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1)];
    m.triangles = [0, 1, 2];
    m.recalculateBounds();

    const go = new GameObject("Drawn");
    made.push(go);
    const filter = go.addComponent(MeshFilter);
    filter.sharedMesh = m;
    const renderer = go.addComponent(MeshRenderer);
    renderer.sharedMaterial = new StandardMaterial();
    return { go, renderer, mesh: m };
}

/** A quad's data, replacing the seeded triangle through five separate writes. */
function fiveWrites(m: Mesh): void {
    m.vertices = [v(0, 0, 0), v(3, 0, 0), v(3, 2, 0), v(0, 2, 0)];
    m.normals = [v(0, 0, 1), v(0, 0, 1), v(0, 0, 1), v(0, 0, 1)];
    m.uv = [new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1)];
    m.triangles = [0, 1, 2, 0, 2, 3];
    m.recalculateNormals();
}

const cameraOf = (name: string): Camera => new GameObject(name).addComponent(Camera);

describe("on-demand renders flush dirty meshes (M0.2hr6)", () => {
    let restoreDom: () => void;

    beforeEach(async () => { restoreDom = installDomStubs(); await clearScene(); });
    afterEach(async () => {
        Application.current?.dispose();
        (Application as unknown as { backendFactory: unknown }).backendFactory = null;
        Camera._renderHook = null;
        for (const go of made) if (go.exists()) go.destroyImmediate();
        made.length = 0;
        for (const m of meshes) if (m.exists()) m.destroyImmediate();
        meshes.length = 0;
        vi.restoreAllMocks();
        restoreDom();
    });

    test("DW-1.1a a screen on-demand render draws the geometry as written", async () => {
        const { backend } = await makeApp();
        const { renderer, mesh } = draw();
        backend.probe = () => ({ positionCount: rawPositionCount(renderer), geometryMaxX: rawGeometryMaxX(renderer) });
        const cam = cameraOf("Screen");

        fiveWrites(mesh);
        // The write is still deferred: the Three.js geometry is the seeded triangle.
        expect(rawPositionCount(renderer)).toBe(3);

        cam.render();

        expect(backend.frames).toHaveLength(1);
        expect(backend.frames[0].target).toBe(null);
        expect(backend.frames[0].seen.positionCount).toBe(4);
        expect(backend.frames[0].seen.geometryMaxX).toBe(3);
    });

    test("DW-1.1b a target on-demand render draws the geometry as written", async () => {
        const { backend } = await makeApp();
        const { renderer, mesh } = draw();
        backend.probe = () => ({ positionCount: rawPositionCount(renderer), geometryMaxX: rawGeometryMaxX(renderer) });
        const cam = cameraOf("Monitor");
        const target = new RenderTexture(64, 64);
        target.create();
        cam.targetTexture = target;

        fiveWrites(mesh);

        cam.render();

        expect(backend.frames).toHaveLength(1);
        expect(backend.frames[0].target).toBe(target);
        expect(backend.frames[0].seen.positionCount).toBe(4);
        expect(backend.frames[0].seen.geometryMaxX).toBe(3);
        target.destroyImmediate();
    });

    test("DW-1.2 five writes rebuild once per on-demand render, and none without an edit", async () => {
        const { backend } = await makeApp();
        const { mesh } = draw();
        const sync = vi.spyOn(Mesh.prototype, "_syncToThree");
        const cam = cameraOf("Cam");

        fiveWrites(mesh);
        cam.render();
        expect(sync).toHaveBeenCalledTimes(1);
        expect(backend.frames).toHaveLength(1);

        // A second draw with no edit between flushes an empty set.
        cam.render();
        expect(sync).toHaveBeenCalledTimes(1);
        expect(backend.frames).toHaveLength(2);
    });

    test("DW-1.3a a renderer destroyed between the write and the render does not throw", async () => {
        const { backend } = await makeApp();
        const { go, mesh } = draw();
        const cam = cameraOf("Cam");

        // One data write, then the renderer is gone: the queued rebuild has
        // nothing left to rebuild into.
        mesh.vertices = [v(9, 9, 9)];
        go.destroyImmediate();

        expect(() => cam.render()).not.toThrow();
        expect(backend.frames).toHaveLength(1);
    });

    test("DW-1.3b dispose() clears the dirty set", async () => {
        const { app } = await makeApp();
        const { mesh } = draw();

        fiveWrites(mesh);
        expect(dirtySize()).toBe(1);

        app.dispose();
        expect(dirtySize()).toBe(0);
    });
});