import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import * as THREE from "three";
import { GameObject } from "../src/engine/core/GameObject";
import { SceneManager } from "../src/engine/core/SceneManager";
import { Camera } from "../src/engine/core/components/Camera";
import { MeshRenderer } from "../src/engine/core/rendering/MeshRenderer";
import { ParticleSystem } from "../src/engine/core/particles/ParticleSystem";
import { DirectionalLight } from "../src/engine/core/components/DirectionalLight";
import { PointLight } from "../src/engine/core/components/PointLight";
import { RenderTexture } from "../src/engine/core/graphics/RenderTexture";
import { WebGLRenderBackend } from "../src/engine/core/rendering/WebGLRenderBackend";

/**
 * C6r2 phase 2 (DW-2.1..DW-2.6): `WebGLRenderBackend.renderScene` applies the
 * camera's `cullingMask` on the screen path and on the render-target path.
 *
 * The real `THREE.WebGLRenderer` cannot exist in a unit test, so the backend is
 * built without its constructor and handed a fake that records — **at call
 * time**, while the render is in flight — three.js' own draw rule for each
 * object of interest: every ancestor `visible`, and
 * `object.layers.test(camera.layers)`. Since the engine writes no three
 * `Layers` anywhere (all objects and cameras sit on three layer 0, mask 1), the
 * layer half is always true here; the visibility half is what the mask changes.
 *
 * No `Application` and no DOM: cameras awake through `addComponent`, so
 * `_internalThreeCamera` exists, and `PostProcessing.enabled` stays false.
 */

// ==================== WHAT THE FAKE RECORDS ====================

/** Object name → would three.js draw it in this `render(scene, camera)` call. */
interface Snapshot { [name: string]: boolean }

interface RenderCall {
    /** three's rule, evaluated during the call. */
    readonly drawn: Snapshot;
    /** Each watched object's `visible` at call time — the U-13 "no write" check. */
    readonly visible: Snapshot;
    /** The three camera's layer mask, so a `Layers` write would be caught. */
    readonly cameraMask: number;
    /** Each watched object's layer mask, for the same reason. */
    readonly objectMasks: { readonly [name: string]: number };
}

/** Object → the name the recording uses. Cleared between tests. */
const watched = new Map<THREE.Object3D, string>();

const activeScene = () => SceneManager.activeScene;

function watch(obj: THREE.Object3D, name: string): THREE.Object3D {
    watched.set(obj, name);
    return obj;
}

/** three r182 `projectObject`: a false `visible` anywhere up the chain skips the subtree. */
function drawsThisFrame(obj: THREE.Object3D, threeCamera: THREE.Camera): boolean {
    let node: THREE.Object3D | null = obj;
    while (node !== null) {
        if (!node.visible) return false;
        node = node.parent;
    }
    return obj.layers.test(threeCamera.layers);
}

function observe(threeCamera: THREE.Camera): RenderCall {
    const drawn: Snapshot = {};
    const visible: Snapshot = {};
    const objectMasks: { [name: string]: number } = {};
    for (const [obj, name] of watched) {
        drawn[name] = drawsThisFrame(obj, threeCamera);
        visible[name] = obj.visible;
        objectMasks[name] = obj.layers.mask;
    }
    return { drawn, visible, cameraMask: threeCamera.layers.mask, objectMasks };
}

/** Every watched object's `visible`, outside any render. */
function snapshot(): Snapshot {
    const out: Snapshot = {};
    for (const [obj, name] of watched) out[name] = obj.visible;
    return out;
}

// ==================== TEST FIXTURES ====================

let targets: RenderTexture[] = [];

function targetOf(width = 64, height = 64): RenderTexture {
    const target = new RenderTexture(width, height);
    target.create();
    targets.push(target);
    return target;
}

/** A `MeshRenderer` on `layer`, whose three object is watched under `name`. */
function meshOn(layer: number, name: string): { go: GameObject; r: MeshRenderer; obj: THREE.Object3D } {
    const go = new GameObject(name);
    go.layer = layer;
    const r = go.addComponent(MeshRenderer);
    const obj = r._layerCullObject();
    if (obj === null) throw new Error("renderer did not awake");
    watch(obj, name);
    return { go, r, obj };
}

function cameraOn(name: string): { go: GameObject; cam: Camera } {
    const go = new GameObject(name);
    return { go, cam: go.addComponent(Camera) };
}

/**
 * A backend built without its WebGL constructor, drawing through a fake
 * `_renderer` — the same approach as C6r9's `WebGLReadPixelsRows.test.ts`.
 */
function makeBackend(options: { failOnRender?: boolean } = {}): { backend: WebGLRenderBackend; calls: RenderCall[] } {
    const calls: RenderCall[] = [];
    const renderer = {
        autoClear: true,
        getSize(target: THREE.Vector2): THREE.Vector2 { return target.set(64, 64); },
        setViewport(): void {},
        setScissor(): void {},
        setScissorTest(): void {},
        setClearColor(): void {},
        clear(): void {},
        setRenderTarget(): void {},
        render(scene: THREE.Scene, threeCamera: THREE.Camera): void {
            if (options.failOnRender) throw new Error("boom");
            calls.push(observe(threeCamera));
        },
    };
    const backend = Object.create(WebGLRenderBackend.prototype) as WebGLRenderBackend;
    Object.defineProperty(backend, "_renderer", { value: renderer, configurable: true });
    return { backend, calls };
}

beforeEach(() => { watched.clear(); targets = []; });
afterEach(() => {
    for (const root of [...SceneManager.activeScene.getRootGameObjects()]) root.destroyImmediate();
    for (const target of targets) target.destroyImmediate();
    targets = [];
    watched.clear();
});

describe("WebGLRenderBackend.renderScene applies the camera's cullingMask (D4)", () => {

    test("DW-2.1 a renderer outside the mask is not drawn and one inside is — on the screen path and into a targetTexture", () => {
        const inside = meshOn(3, "inside");
        const outside = meshOn(5, "outside");
        const { go: camGo, cam } = cameraOn("Cam");
        cam.cullingMask = 1 << 3;

        const { backend, calls } = makeBackend();

        backend.renderScene(activeScene(), cam, null);
        expect(calls).toHaveLength(1);
        expect(calls[0].drawn["inside"]).toBe(true);
        expect(calls[0].drawn["outside"]).toBe(false);

        const target = targetOf();
        backend.renderScene(activeScene(), cam, target);
        expect(calls).toHaveLength(2);
        expect(calls[1].drawn["inside"]).toBe(true);
        expect(calls[1].drawn["outside"]).toBe(false);

        // Outside the render both are exactly as they were.
        expect(inside.obj.visible).toBe(true);
        expect(outside.obj.visible).toBe(true);
        camGo.destroyImmediate();
    });

    test("DW-2.2 two cameras with two masks in one frame each see their own set", () => {
        const a = meshOn(1, "a");
        const b = meshOn(2, "b");
        const { cam: narrow } = cameraOn("Narrow");
        narrow.cullingMask = 1 << 1;
        const { cam: wide } = cameraOn("Wide");
        wide.cullingMask = (1 << 1) | (1 << 2);

        const { backend, calls } = makeBackend();
        backend.renderScene(activeScene(), narrow, null);
        backend.renderScene(activeScene(), wide, null);

        expect(calls[0].drawn["a"]).toBe(true);
        expect(calls[0].drawn["b"]).toBe(false);
        expect(calls[1].drawn["a"]).toBe(true);
        expect(calls[1].drawn["b"]).toBe(true);

        // Neither render left a mark on the objects.
        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);
    });

    test("DW-2.3 mask 0 draws no renderer, layer 31 behaves like layer 5, and a layer or mask change between renders shows in the second", () => {
        const low = meshOn(5, "low");
        const high = meshOn(31, "high");
        const { cam } = cameraOn("Cam");

        const { backend, calls } = makeBackend();

        cam.cullingMask = 0;
        backend.renderScene(activeScene(), cam, null);
        expect(calls[0].drawn["low"]).toBe(false);
        expect(calls[0].drawn["high"]).toBe(false);

        cam.cullingMask = 1 << 31;
        backend.renderScene(activeScene(), cam, null);
        expect(calls[1].drawn["low"]).toBe(false);
        expect(calls[1].drawn["high"]).toBe(true);

        // No setter on `GameObject.layer`: a plain field, read at render time.
        low.go.layer = 31;
        backend.renderScene(activeScene(), cam, null);
        expect(calls[2].drawn["low"]).toBe(true);
        expect(high.obj.visible).toBe(true);
        expect(low.obj.visible).toBe(true);
    });

    test("DW-2.4 lights pass three's rule in every render, whatever the mask, including on a GameObject that also carries a culled renderer", () => {
        const sunGo = new GameObject("Sun");
        sunGo.layer = 5;
        const dir = sunGo.addComponent(DirectionalLight);
        const dirObj = dir._internalThreeLight;
        if (dirObj === null) throw new Error("directional light did not awake");
        watch(dirObj, "sun");
        const sunMesh = sunGo.addComponent(MeshRenderer);
        const sunMeshObj = sunMesh._layerCullObject();
        if (sunMeshObj === null) throw new Error("renderer on the light's GameObject did not awake");
        watch(sunMeshObj, "sun-mesh");

        const lampGo = new GameObject("Lamp");
        lampGo.layer = 5;
        const point = lampGo.addComponent(PointLight);
        const pointObj = point._internalThreeLight;
        if (pointObj === null) throw new Error("point light did not awake");
        watch(pointObj, "lamp");

        const { go: camGo, cam } = cameraOn("Cam");

        const { backend, calls } = makeBackend();
        for (const mask of [0, 1 << 7, 0xFFFFFFFF]) {
            cam.cullingMask = mask;
            backend.renderScene(activeScene(), cam, null);
        }
        const target = targetOf();
        cam.cullingMask = 0;
        backend.renderScene(activeScene(), cam, target);

        for (const call of calls) {
            expect(call.drawn["sun"]).toBe(true);
            expect(call.drawn["lamp"]).toBe(true);
        }
        // Only the full mask lets the renderer that shares the light's
        // GameObject through; the light is unaffected either way.
        expect(calls[0].drawn["sun-mesh"]).toBe(false); // mask 0
        expect(calls[1].drawn["sun-mesh"]).toBe(false); // mask 1 << 7
        expect(calls[2].drawn["sun-mesh"]).toBe(true);  // full
        expect(calls[3].drawn["sun-mesh"]).toBe(false); // mask 0, target path
        camGo.destroyImmediate();
    });

    test("DW-2.5 (U-13) the default mask draws every renderer on layers 0..31 on both paths, writes no visible, and touches no three layers", () => {
        const meshes = [];
        for (let layer = 0; layer < 32; layer++) meshes.push(meshOn(layer, `l${layer}`));
        const { go: camGo, cam } = cameraOn("Cam");
        expect(cam.cullingMask).toBe(0xFFFFFFFF);

        const { backend, calls } = makeBackend();
        const before = snapshot();
        backend.renderScene(activeScene(), cam, null);
        const target = targetOf();
        backend.renderScene(activeScene(), cam, target);
        const after = snapshot();

        expect(calls).toHaveLength(2);
        expect(before).toEqual(after);
        for (const call of calls) {
            expect(call.visible).toEqual(before);
            for (const { go } of meshes) expect(call.drawn[`l${go.layer}`]).toBe(true);
            expect(call.cameraMask).toBe(1);
            for (const { go } of meshes) expect(call.objectMasks[`l${go.layer}`]).toBe(1);
        }
        camGo.destroyImmediate();
    });

    test("DW-2.6 (dirty) a render that throws leaves every object's visible as before, and a destroyed target returns with visibility unchanged", () => {
        const m = meshOn(5, "m");
        const ps = new GameObject("FX");
        ps.layer = 5;
        const system = ps.addComponent(ParticleSystem);
        const points = system._layerCullObject();
        if (points === null) throw new Error("particle system did not awake");
        watch(points, "fx");
        const { go: camGo, cam } = cameraOn("Cam");
        cam.cullingMask = 1 << 3;

        const { backend } = makeBackend({ failOnRender: true });
        const before = snapshot();
        expect(() => backend.renderScene(activeScene(), cam, null)).toThrow("boom");
        expect(snapshot()).toEqual(before);
        expect(m.obj.visible).toBe(true);
        expect(points.visible).toBe(true);

        // A destroyed target returns from `_renderToTarget`; the wrap still restores.
        const dead = targetOf();
        dead.destroyImmediate();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        backend.renderScene(activeScene(), cam, dead);
        warn.mockRestore();
        expect(snapshot()).toEqual(before);
        camGo.destroyImmediate();
    });
});