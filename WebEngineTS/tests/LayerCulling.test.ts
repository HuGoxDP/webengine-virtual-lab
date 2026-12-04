import { describe, test, expect, afterEach } from "vitest";
import * as THREE from "three";
import { GameObject } from "../src/engine/core/GameObject";
import { SceneManager } from "../src/engine/core/SceneManager";
import { MeshRenderer } from "../src/engine/core/rendering/MeshRenderer";
import { ParticleSystem } from "../src/engine/core/particles/ParticleSystem";
import { DirectionalLight } from "../src/engine/core/components/DirectionalLight";
import { LayerCulling, type LayerCullable } from "../src/engine/core/rendering/LayerCulling";

/**
 * C6r2 phase 1 (DW-1.1..DW-1.5): the engine-internal `LayerCulling` registry —
 * `_hideOutside(mask)` hides exactly the tracked, currently visible render
 * objects whose owner's layer bit is not in the mask and returns a mark;
 * `_restore(mark)` brings back exactly those. No DOM, no GL: a `MeshRenderer`
 * awakened by `addComponent` registers itself through
 * `Renderer._setInternalRenderObject`.
 */

function meshOnLayer(layer: number, name: string): { go: GameObject; r: MeshRenderer; obj: THREE.Object3D } {
    const go = new GameObject(name);
    go.layer = layer;
    const r = go.addComponent(MeshRenderer);
    const obj = r._layerCullObject();
    if (obj === null) throw new Error("renderer did not awake");
    return { go, r, obj };
}

afterEach(() => {
    for (const root of [...SceneManager.activeScene.getRootGameObjects()]) root.destroyImmediate();
});

describe("LayerCulling", () => {
    test("DW-1.1 hideOutside(1 << 3) hides a layer-5 renderer, keeps a layer-3 one, light and Transform untouched; restore brings back exactly the hidden one", () => {
        const a = meshOnLayer(5, "A");
        const b = meshOnLayer(3, "B");
        const lightGo = new GameObject("Sun");
        const light = lightGo.addComponent(DirectionalLight);
        const lightObj = light._internalThreeLight;
        if (lightObj === null) throw new Error("light did not awake");

        const mark = LayerCulling._hideOutside(1 << 3);

        expect(a.obj.visible).toBe(false);
        expect(b.obj.visible).toBe(true);
        expect(lightObj.visible).toBe(true);
        expect(a.go.transform._internalObject3D.visible).toBe(true);
        expect(b.go.transform._internalObject3D.visible).toBe(true);

        LayerCulling._restore(mark);

        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);
    });

    test("DW-1.2 full mask (0xFFFFFFFF and -1) hides nothing and leaves the hidden list unchanged", () => {
        const a = meshOnLayer(5, "A");
        const b = meshOnLayer(31, "B");

        // Drain the list first: hide everything, then restore, so it is empty.
        LayerCulling._restore(LayerCulling._hideOutside(0));
        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);

        const markFull = LayerCulling._hideOutside(0xFFFFFFFF);
        const markNeg = LayerCulling._hideOutside(-1);

        expect(markFull).toBe(0); // the list was empty and stayed empty
        expect(markNeg).toBe(markFull);
        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);

        LayerCulling._restore(markFull);
        LayerCulling._restore(markNeg);
        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);
    });

    test("DW-1.3 mask 0 hides every visible tracked object; layer 31 is hidden without bit 31 and kept by 0x80000000", () => {
        const a = meshOnLayer(0, "A");
        const b = meshOnLayer(31, "B");

        let mark = LayerCulling._hideOutside(0);
        expect(a.obj.visible).toBe(false);
        expect(b.obj.visible).toBe(false);
        LayerCulling._restore(mark);
        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);

        mark = LayerCulling._hideOutside(1); // bit 31 not set
        expect(b.obj.visible).toBe(false);
        expect(a.obj.visible).toBe(true);
        LayerCulling._restore(mark);

        mark = LayerCulling._hideOutside(0x80000000); // only bit 31
        expect(b.obj.visible).toBe(true);
        expect(a.obj.visible).toBe(false);
        LayerCulling._restore(mark);
        expect(a.obj.visible).toBe(true);
    });

    test("DW-1.4 dirty: pre-hidden stays hidden after restore, destroyed renderer is never touched, null object skipped, NaN mask culls all", () => {
        const disabled = meshOnLayer(5, "Disabled");
        disabled.r.enabled = false; // onDisable -> _syncVisibility -> visible = false
        expect(disabled.obj.visible).toBe(false);

        const destroyed = meshOnLayer(5, "Destroyed");
        const deadObj = destroyed.obj;
        destroyed.go.destroyImmediate();
        deadObj.visible = true; // prove the registry no longer reaches it

        const nullOwner: LayerCullable = {
            gameObject: new GameObject("NullOwner"),
            _layerCullObject: () => null,
        };
        LayerCulling._track(nullOwner);

        const nan = meshOnLayer(3, "NaN");

        const mark = LayerCulling._hideOutside(NaN | 0); // NaN|0 === 0 -> culls all visible
        expect(nan.obj.visible).toBe(false);
        expect(deadObj.visible).toBe(true); // untracked: untouched
        expect(disabled.obj.visible).toBe(false); // was already invisible: not hidden again

        LayerCulling._restore(mark);
        expect(nan.obj.visible).toBe(true);
        expect(disabled.obj.visible).toBe(false); // not "restored" to visible
        expect(disabled.r.enabled).toBe(false);

        LayerCulling._untrack(nullOwner);
        nullOwner.gameObject.destroyImmediate();
    });

    test("DW-1.5 a ParticleSystem on a culled layer is hidden and restored like a renderer", () => {
        const go = new GameObject("FX");
        go.layer = 7;
        const ps = go.addComponent(ParticleSystem);
        const points = ps._layerCullObject();
        if (points === null) throw new Error("particle system did not awake");
        expect(points.visible).toBe(true);

        const mark = LayerCulling._hideOutside(1 << 3);
        expect(points.visible).toBe(false);
        LayerCulling._restore(mark);
        expect(points.visible).toBe(true);
    });

    test("edge: an owner that swaps its object (InstancedMeshRenderer-style) is culled on the current object, read at hide time", () => {
        const { r, obj: first } = meshOnLayer(5, "Swap");
        const swapped = new THREE.Mesh();
        (r as unknown as { _setInternalRenderObject(o: THREE.Object3D | null): void })
            ._setInternalRenderObject(swapped);

        expect(r._layerCullObject()).toBe(swapped);

        const mark = LayerCulling._hideOutside(1 << 3);
        expect(swapped.visible).toBe(false);
        expect(first.visible).toBe(true); // detached and untracked: never touched
        LayerCulling._restore(mark);
        expect(swapped.visible).toBe(true);
    });

    test("edge: nested hide/restore is mark-based and restores in stack order without per-call state leaking", () => {
        const a = meshOnLayer(5, "A");
        const b = meshOnLayer(6, "B");

        const outer = LayerCulling._hideOutside(0); // hides both
        expect(a.obj.visible).toBe(false);
        expect(b.obj.visible).toBe(false);

        const inner = LayerCulling._hideOutside(1 << 5); // a already hidden: not re-pushed
        expect(a.obj.visible).toBe(false);
        expect(b.obj.visible).toBe(false);

        LayerCulling._restore(inner); // nothing new was hidden since `outer`
        expect(a.obj.visible).toBe(false);
        expect(b.obj.visible).toBe(false);

        LayerCulling._restore(outer);
        expect(a.obj.visible).toBe(true);
        expect(b.obj.visible).toBe(true);
    });
});
