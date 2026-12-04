import { test, expect } from "vitest";
import { StandardMaterial, MaterialRenderMode } from "../../src/engine/core/graphics/StandardMaterial";
const t = (m: StandardMaterial) => m._internalThreeMaterial as any;
test("fresh opaque has alphaTest 0", () => {
    const m = new StandardMaterial();
    expect(m.renderMode).toBe(MaterialRenderMode.Opaque);
    expect(t(m).alphaTest).toBe(0);
});
test("fade then alphaCutoff keeps alphaTest 0", () => {
    const m = new StandardMaterial();
    m.renderMode = MaterialRenderMode.Fade;
    m.alphaCutoff = 0.5;
    expect(t(m).alphaTest).toBe(0);
});
