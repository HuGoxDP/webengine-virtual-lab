import { describe, test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { MeshFilter } from "../../src/engine/core/rendering/MeshFilter";
import { MeshRenderer } from "../../src/engine/core/rendering/MeshRenderer";
import { Mesh } from "../../src/engine/core/graphics/Mesh";
import { StandardMaterial } from "../../src/engine/core/graphics/StandardMaterial";

describe("material clone type", () => {
  test("renderer.material keeps StandardMaterial type", () => {
    const go = new GameObject("g");
    go.addComponent(MeshFilter).sharedMesh = Mesh.createCube(1);
    const r = go.addComponent(MeshRenderer);
    r.sharedMaterial = new StandardMaterial();
    const m: any = r.material;
    console.log("ctor", m.constructor.name, typeof m.setEmission);
    expect(m).toBeInstanceOf(StandardMaterial);
    expect(typeof m.setEmission).toBe("function");
  });
});
