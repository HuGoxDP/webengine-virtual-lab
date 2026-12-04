// path: src/engine/core/rendering/LayerCulling.ts

import * as THREE from "three";
import type { GameObject } from "../GameObject.ts";

/**
 * @internal engine-only
 * An owner of a three.js object that a camera's `cullingMask` can hide: the
 * object itself, plus the {@link GameObject} whose `layer` decides.
 *
 * Implemented by {@link Renderer} and `ParticleSystem`. Not exported from
 * `src/engine/index.ts`.
 */
export interface LayerCullable {
    readonly gameObject: GameObject;
    /** The three object this owner draws with, or null. */
    _layerCullObject(): THREE.Object3D | null;
}

/**
 * @internal engine-only
 * The registry of every render object's owner, and the per-render hide/restore
 * pair that applies a camera's `cullingMask`.
 *
 * @remarks
 * The mask reaches three.js as per-render visibility of the renderers' own
 * leaf objects, never as three `Layers` (research D1): three tests **lights**
 * against the camera's layers, so a mask on `threeCamera.layers` would cull
 * lights at `cullingMask = 0`, which AC-4 forbids. Only objects that are
 * `visible === true` are hidden, and only those are restored (D5), so enable
 * state, `setActive` and LOD choices are preserved bit-for-bit. The default
 * mask (`-1` as an int32) is a fast path that touches nothing (U-13).
 *
 * Nested use is mark-based (stack discipline) over one reused array — no
 * per-render allocation.
 */
export abstract class LayerCulling {

    /** Every registered owner; a `Set`, so `_track` is idempotent. */
    private static readonly _owners: Set<LayerCullable> = new Set();

    /**
     * Reused scratch holding the objects hidden since the outermost
     * `_hideOutside`. A mark is a length into this array.
     */
    private static readonly _hidden: THREE.Object3D[] = [];

    /**
     * @internal Registers an owner. Idempotent.
     */
    static _track(owner: LayerCullable): void {
        LayerCulling._owners.add(owner);
    }

    /**
     * @internal Unregisters an owner; its object is never visited again.
     */
    static _untrack(owner: LayerCullable): void {
        LayerCulling._owners.delete(owner);
    }

    /**
     * @internal
     * Hides every tracked, currently visible object whose owner's layer bit
     * (`1 << gameObject.layer`) is not in `mask`, and returns a mark for
     * `_restore`. `(mask | 0) === -1` (the default) returns the current mark
     * and touches nothing. A non-finite mask becomes `0` and culls everything.
     */
    static _hideOutside(mask: number): number {
        // The mark is the length *before* this hide, so `_restore(mark)` pops
        // exactly what this call pushed — including when nothing was.
        const mark = LayerCulling._hidden.length;
        const m = mask | 0;
        if (m === -1) return mark;
        for (const owner of LayerCulling._owners) {
            const obj = owner._layerCullObject();
            // A null object (not yet awake, or a destroyed subclass that
            // skipped super.onDestroy) and an already-invisible object are
            // skipped: the latter must not be "restored" to visible.
            if (obj === null || !obj.visible) continue;
            if ((m & (1 << owner.gameObject.layer)) !== 0) continue;
            obj.visible = false;
            LayerCulling._hidden.push(obj);
        }
        return mark;
    }

    /**
     * @internal
     * Sets `visible = true` on every object hidden since `mark`, newest first,
     * and drops them from the hidden list.
     */
    static _restore(mark: number): void {
        const hidden = LayerCulling._hidden;
        while (hidden.length > mark) {
            hidden.pop()!.visible = true;
        }
    }
}
