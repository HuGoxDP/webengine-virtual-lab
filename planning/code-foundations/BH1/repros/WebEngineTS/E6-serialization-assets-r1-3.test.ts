import { describe, it, expect } from "vitest";
import { ValueSerializer } from "../../src/engine/core/serialization/ValueSerializer";
import { SceneSerializer } from "../../src/engine/core/serialization/SceneSerializer";
import { AssetDatabase } from "../../src/engine/core/assets/AssetDatabase";

describe("array of asset refs", () => {
    it("fills slot, keeps array", () => {
        const comp: any = { mats: null };
        class M { constructor(public name: string) {} } const a = new M("A"), b = new M("B");
        AssetDatabase.clear();
        AssetDatabase._bindGuid("ga", a as any);
        const ctx: any = {
            pendingAssetRefs: [], pendingGORefs: [], pendingComponentRefs: [],
            currentComponent: comp, currentField: "mats", currentArrayIndex: null,
        };
        const out = ValueSerializer.deserialize(
            [{ $type: "AssetRef", guid: "ga" }, { $type: "AssetRef", guid: "gb" }] as any,
            "Asset" as any, ctx) as any[];
        console.log("deserialized", out, ctx.pendingAssetRefs.map((r: any) => Object.keys(r)));
        comp.mats = out;
        (SceneSerializer as any)._pending = ctx.pendingAssetRefs.slice();
        AssetDatabase._bindGuid("gb", b as any);
        SceneSerializer.resolvePendingAssets();
        console.log("after", comp.mats);
        expect(Array.isArray(comp.mats)).toBe(true);
        expect(comp.mats[0]).toBe(a);
        expect(comp.mats[1]).toBe(b);
    });
});
