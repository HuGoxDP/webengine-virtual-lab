import { describe, test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Mesh } from "../../src/engine/core/graphics/Mesh";
import { StandardMaterial } from "../../src/engine/core/graphics/StandardMaterial";
import { MeshRenderer } from "../../src/engine/core/rendering/MeshRenderer";
import { MeshFilter } from "../../src/engine/core/rendering/MeshFilter";

function setup() {
    const go = new GameObject("m");
    const mesh = Mesh.createCube();
    mesh.subMeshCount = 2;
    const n = mesh.getSubMesh(0).indexCount;
    const f = go.addComponent(MeshFilter) as any;
    f.mesh = mesh;
    const r = go.addComponent(MeshRenderer);
    r.sharedMaterials = [new StandardMaterial(), new StandardMaterial()];
    return { go, r, mesh };
}
describe("multi material", () => {
    test("geometry groups exist", () => {
        const { mesh } = setup();
        const g = mesh._internalGeometry;
        console.log("groups", g.groups.length);
        expect(g.groups.length).toBe(2);
    });
    test("reading material keeps array / toggle ok", () => {
        const { r } = setup();
        void r.material;
        expect(() => { r.enabled = false; r.enabled = true; }).not.toThrow();
    });
});
