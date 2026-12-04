import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { Vector3 } from "../../src/engine/core/math/Vector3";
import { Quaternion } from "../../src/engine/core/math/Quaternion";

test("setPositionAndRotation with parent position", () => {
    const p = new GameObject("p");
    p.transform.position = new Vector3(0, 0, 10);
    const c = new GameObject("c");
    c.transform.setParent(p.transform, false);
    c.transform.setPositionAndRotation(new Vector3(0, 0, 12), Quaternion.identity);
    console.log("local", c.transform.localPosition.z, "world", c.transform.position.z);
    expect(c.transform.position.z).toBeCloseTo(12);
    expect(c.transform.localPosition.z).toBeCloseTo(2);
});
test("rotated parent", () => {
    const p = new GameObject("p");
    p.transform.rotation = Quaternion.euler(0, 90, 0);
    const c = new GameObject("c");
    c.transform.setParent(p.transform, false);
    c.transform.setPositionAndRotation(new Vector3(0, 0, 0), Quaternion.identity);
    const r = c.transform.rotation;
    console.log("rot", r.x, r.y, r.z, r.w);
    expect(Math.abs(r.w)).toBeCloseTo(1);
});
