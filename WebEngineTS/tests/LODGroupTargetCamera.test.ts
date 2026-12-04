import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { GameObject } from "../src/engine/core/GameObject";
import { SceneManager } from "../src/engine/core/SceneManager";
import { Camera } from "../src/engine/core/components/Camera";
import { LODGroup } from "../src/engine/core/components/LODGroup";
import { MeshRenderer } from "../src/engine/core/rendering/MeshRenderer";
import { RenderTexture } from "../src/engine/core/graphics/RenderTexture";
import { Vector3 } from "../src/engine/core/math/Vector3";
import type { Scene } from "../src/engine/core/Scene";

/**
 * C6r3, phase 2 (AC-6, U-5): a camera that renders into a target selects its
 * own LOD level for its own draw, and the state after the frame is the screen
 * camera's.
 *
 * Everything runs against a backend that records what it was asked to draw —
 * no WebGL, no canvas context — so what is pinned here is *which level each
 * camera sees*, read at `renderScene` call time, and what is left behind when
 * the frame is over. Groups are driven the way the loop drives them:
 * `LODGroup._updateAll()`, then `Application._render()`.
 */

/**
 * Level thresholds, with the distances that select them (size 1, fov 60:
 * relative height is `0.866 / distance`): 1 → LOD 0, 2 → LOD 1, 4 → LOD 2,
 * 20 → LOD 3, 100 → culled.
 */
const HEIGHTS = [0.6, 0.3, 0.1, 0.02];
const L = { near: 1, mid: 2, far: 4, farthest: 20, beyond: 100 };

/** What one `renderScene` call saw, recorded at call time. */
interface Seen {
    currentLOD: number;
    enabled: boolean[];
}

/** A backend that records what it was asked to draw, and can fail mid-draw. */
class RecordingBackend {
    public frames: { camera: Camera; target: RenderTexture | null; seen: Seen }[] = [];
    public probe: (() => Seen) | null = null;
    public onRenderScene: ((camera: Camera, target: RenderTexture | null) => void) | null = null;
    public failFor: Camera | null = null;

    public renderScene(scene: Scene, camera: Camera, target: RenderTexture | null = null): void {
        this.frames.push({
            camera,
            target,
            seen: this.probe !== null ? this.probe() : { currentLOD: -99, enabled: [] },
        });
        this.onRenderScene?.(camera, target);
        if (camera === this.failFor) throw new Error("backend down");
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

function frame(app: InstanceType<typeof Application>): void {
    (app as unknown as { _render(): void })._render();
}

const made: GameObject[] = [];
const targets: RenderTexture[] = [];

/** A four-level group on the object at the origin, size 1, fov 60. */
function makeGroup(): { go: GameObject; group: LODGroup; renderers: MeshRenderer[] } {
    const go = new GameObject("LOD");
    made.push(go);
    const group = go.addComponent(LODGroup);
    group.size = 1;
    const renderers = HEIGHTS.map((_, i) => {
        const r = new GameObject(`lod${i}`).addComponent(MeshRenderer);
        made.push(r.gameObject);
        return r;
    });
    group.setLODs(HEIGHTS.map((height, i) => ({ screenRelativeTransitionHeight: height, renderers: [renderers[i]] })));
    return { go, group, renderers };
}

/** A camera `distance` world units from the group, on the z axis. */
function cameraAt(name: string, distance: number): Camera {
    const cam = new GameObject(name).addComponent(Camera);
    made.push(cam.gameObject);
    cam.fieldOfView = 60;
    cam.transform.position = new Vector3(0, 0, distance);
    return cam;
}

/** A created render target, destroyed with the rest of the scene. */
function target(): RenderTexture {
    const t = new RenderTexture(64, 64);
    t.create();
    targets.push(t);
    return t;
}

const names = (frames: { camera: Camera }[]) => frames.map(f => f.camera.gameObject.name);

describe("a target camera selects its own LOD (AC-6, D2a)", () => {
    let restoreDom: () => void;

    beforeEach(async () => { restoreDom = installDomStubs(); await clearScene(); });
    afterEach(async () => {
        Application.current?.dispose();
        (Application as unknown as { backendFactory: unknown }).backendFactory = null;
        Camera._renderHook = null;
        for (const go of made) if (go.exists()) go.destroyImmediate();
        made.length = 0;
        for (const t of targets) if (t.exists()) t.destroyImmediate();
        targets.length = 0;
        vi.restoreAllMocks();
        restoreDom();
    });

    test("DW-2.1 the target camera draws its own level, the screen camera its own", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        const t = cameraAt("Target", L.near);      // LOD 0
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);  // LOD 3
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();   // the loop's step 7d: selects for Camera.main (S)
        expect(group.currentLOD).toBe(3);

        frame(app);

        expect(names(backend.frames)).toEqual(["Target", "Screen"]);
        expect(backend.frames[0].target).not.toBe(null);
        expect(backend.frames[0].seen.currentLOD).toBe(0);
        expect(backend.frames[0].seen.enabled).toEqual([true, false, false, false]);
        expect(backend.frames[1].seen.currentLOD).toBe(3);
        expect(backend.frames[1].seen.enabled).toEqual([false, false, false, true]);

        // The frame left the screen camera's selection behind.
        expect(group.currentLOD).toBe(3);
        expect(renderers.map(r => r.enabled)).toEqual([false, false, false, true]);
    });

    test("DW-2.1a the screen camera is not main (nothing tagged): its selection stands", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        // T comes first, so it is Camera.main — and it renders into a target.
        const t = cameraAt("Target", L.near);
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);

        expect(Camera.main).toBe(t);
        LODGroup._updateAll();       // selects for main, which is the target camera
        expect(group.currentLOD).toBe(0);

        frame(app);

        expect(backend.frames[0].seen.currentLOD).toBe(0);
        expect(backend.frames[1].seen.currentLOD).toBe(3);
        expect(group.currentLOD).toBe(3);
    });

    test("DW-2.1a the screen camera tagged MainCamera: its selection stands (D2a)", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        const t = cameraAt("Target", L.near);
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);
        s.gameObject.tag = "MainCamera";

        expect(Camera.main).toBe(s);
        LODGroup._updateAll();
        expect(group.currentLOD).toBe(3);

        frame(app);

        expect(backend.frames[0].seen.currentLOD).toBe(0);
        expect(backend.frames[1].seen.currentLOD).toBe(3);
        expect(group.currentLOD).toBe(3);
    });

    test("DW-2.2 two target cameras at different distances, one culled, the screen camera unaffected", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        const near = cameraAt("Near", L.mid);        // LOD 1
        near.targetTexture = target();
        const far = cameraAt("Far", L.far);          // LOD 2
        far.targetTexture = target();
        const beyond = cameraAt("Beyond", L.beyond); // culled
        beyond.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);    // LOD 3
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();
        frame(app);

        expect(backend.frames.map(f => [f.camera.gameObject.name, f.seen.currentLOD])).toEqual([
            ["Near", 1], ["Far", 2], ["Beyond", -1], ["Screen", 3],
        ]);
        // The culled camera drew none of the group.
        expect(backend.frames[2].seen.enabled).toEqual([false, false, false, false]);
        // …and the screen camera drew its own level, which is what is left.
        expect(backend.frames[3].seen.enabled).toEqual([false, false, false, true]);
        expect(group.currentLOD).toBe(3);
        expect(renderers.map(r => r.enabled)).toEqual([false, false, false, true]);
    });

    test("DW-2.3 no target camera: nothing selects per camera, and render() changes nothing (U-5)", async () => {
        const { app } = await makeApp();
        const { group, renderers } = makeGroup();
        const select = vi.spyOn(LODGroup, "_selectFor");
        const restore = vi.spyOn(LODGroup, "_restoreSelection");

        const s = cameraAt("Screen", L.near);
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();
        frame(app);

        expect(select).not.toHaveBeenCalled();
        expect(restore).not.toHaveBeenCalled();
        expect(group.currentLOD).toBe(0);
        expect(renderers.map(r => r.enabled)).toEqual([true, false, false, false]);

        // The on-demand surface path goes through the same routine's
        // null-target branch, so it does not select either.
        s.render();
        expect(select).not.toHaveBeenCalled();
        expect(restore).not.toHaveBeenCalled();
        expect(group.currentLOD).toBe(0);
        expect(renderers.map(r => r.enabled)).toEqual([true, false, false, false]);
    });

    test("DW-2.4 an on-demand render of a disabled target camera selects for it and restores", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        const s = cameraAt("Screen", L.farthest);   // LOD 3
        s.gameObject.tag = "MainCamera";
        const t = cameraAt("Preview", L.near);       // LOD 0
        t.targetTexture = target();
        t.enabled = false;                          // the loop skips it

        LODGroup._updateAll();
        frame(app);
        expect(names(backend.frames)).toEqual(["Screen"]);
        expect(group.currentLOD).toBe(3);
        backend.frames.length = 0;

        // The screen camera goes away, so Camera.main is null.
        s.gameObject.destroyImmediate();
        expect(Camera.main).toBe(null);

        t.render();

        expect(names(backend.frames)).toEqual(["Preview"]);
        expect(backend.frames[0].seen.currentLOD).toBe(0);
        expect(backend.frames[0].seen.enabled).toEqual([true, false, false, false]);
        // The state from before the draw is back.
        expect(group.currentLOD).toBe(3);
        expect(renderers.map(r => r.enabled)).toEqual([false, false, false, true]);
    });

    test("DW-2.5a renderScene throwing restores the selection and propagates", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();

        const t = cameraAt("Target", L.near);
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();
        expect(group.currentLOD).toBe(3);

        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });
        backend.failFor = t;

        expect(() => frame(app)).toThrow("backend down");
        expect(group.currentLOD).toBe(3);
        expect(renderers.map(r => r.enabled)).toEqual([false, false, false, true]);
    });

    test("DW-2.5b a renderer destroyed inside renderScene does not break the restore", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        const t = cameraAt("Target", L.near);
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();

        // The level-0 renderer goes away while the target camera is drawing it.
        backend.onRenderScene = cam => { if (cam === t) renderers[0].destroyImmediate(); };
        expect(() => frame(app)).not.toThrow();

        expect(backend.frames[0].seen.currentLOD).toBe(0);
        expect(backend.frames[0].seen.enabled).toEqual([true, false, false, false]);
        expect(renderers[0].exists()).toBe(false);
        expect(group.currentLOD).toBe(3);
        expect(renderers.slice(1).map(r => r.enabled)).toEqual([false, false, true]);
    });

    test("DW-2.5c a renderer enabled by hand in an inactive level comes back enabled", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        const t = cameraAt("Target", L.near);
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();
        frame(app);
        expect(group.currentLOD).toBe(3);

        // A renderer of a level that is not active, switched on by hand. The
        // frame does not re-evaluate (index unchanged), so it stays.
        renderers[1].enabled = true;
        backend.frames.length = 0;

        LODGroup._updateAll();
        frame(app);

        // The target camera's draw disabled it — the level it belongs to is not
        // active for that camera — and the frame put the hand enable back.
        expect(backend.frames[0].seen.enabled).toEqual([true, false, false, false]);
        expect(renderers[1].enabled).toBe(true);
        expect(group.currentLOD).toBe(3);
    });

    test("DW-2.5d a renderer shared by two levels is restored to its own value (D4)", async () => {
        const { app, backend } = await makeApp();
        const { group, renderers } = makeGroup();
        const shared = renderers[1];
        backend.probe = () => ({ currentLOD: group.currentLOD, enabled: renderers.map(r => r.enabled) });

        // The same renderer is listed in the highest and the lowest level.
        group.setLODs([
            { screenRelativeTransitionHeight: HEIGHTS[0], renderers: [renderers[0], shared] },
            { screenRelativeTransitionHeight: HEIGHTS[1], renderers: [renderers[2]] },
            { screenRelativeTransitionHeight: HEIGHTS[2], renderers: [renderers[3]] },
            { screenRelativeTransitionHeight: HEIGHTS[3], renderers: [shared] },
        ]);

        const t = cameraAt("Target", L.near);      // LOD 0, which lists the shared renderer
        t.targetTexture = target();
        const s = cameraAt("Screen", L.farthest);  // LOD 3, which lists it too
        s.gameObject.tag = "MainCamera";

        LODGroup._updateAll();
        expect(group.currentLOD).toBe(3);
        expect(shared.enabled).toBe(true);

        frame(app);

        // Level 0 is drawn, and the lowest level's write left the shared
        // renderer off — the level that owns it last wins while it draws.
        expect(backend.frames[0].seen.currentLOD).toBe(0);
        expect(backend.frames[0].seen.enabled).toEqual([true, false, false, false]);
        // Restore put back the value the first selection recorded (D4).
        expect(shared.enabled).toBe(true);
        expect(group.currentLOD).toBe(3);
    });
});